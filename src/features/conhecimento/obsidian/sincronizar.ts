import "server-only";

// Sincronização Obsidian → PostgreSQL (edições do PROPRIETÁRIO no vault integrado). Nunca é ingênua:
// - só as seções "Dados" e "Anotações do proprietário" são lidas, linha a linha, comparadas com o
//   que o Jardis escreveu (dadosGerados), validadas por tipo e aplicadas como fatos com histórico;
// - edição simultânea no Jardis e no Obsidian → conflito (nada aplicado); valor inválido → pendência
//   (a nota do proprietário fica intacta até ele corrigir);
// - identidade pelo `jardis_id`: renomear o arquivo renomeia a entidade (o nome antigo vira apelido);
// - apagar a nota ARQUIVA a entidade (reversível, com histórico); nada é apagado do banco;
// - nota nova numa pasta de tipo (ex.: Empresas/Nooo/Fornecedores/) cria a entidade sem duplicar.
import { stat } from "node:fs/promises";

import { and, eq, isNull, sql } from "drizzle-orm";

import { comEscopo, type TransacaoJardis } from "@/db/connection";
import {
  contextos,
  entidades,
  fatos,
  notasProjetadas,
  relacoes,
} from "@/db/schema";

import {
  atributoDoRotulo,
  PASTA_DO_TIPO,
  type TipoEntidade,
} from "../constants/tipos";
import { reindexarEntidades, vizinhosDe } from "../lib/indexar";
import {
  adicionarApelido,
  encerrarFato,
  garantirEntidade,
  garantirRelacao,
  registrarAlteracao,
  registrarFato,
} from "../lib/registrar";
import { resolverEntidade } from "../lib/resolver";
import { contemCredencial } from "../lib/segredos";
import { chaveEntidade, nomeLimpo, normalizar } from "../lib/texto";
import { formatarValor } from "../lib/validar";
import { lerValorDigitado } from "../lib/valores";
import type { Proveniencia } from "../types/conhecimento";
import {
  hashTexto,
  lerNota,
  nomeDeArquivo,
  type NotaLida,
  separarRotulo,
} from "./formato";
import {
  definirPendenciasExtras,
  escopoDoProprietario,
  raizDoContexto,
} from "./projetar";
import { lerArquivo, listarNotas, resolverNoVault } from "./vault";

type Ctx = {
  id: string;
  slug: string;
  nome: string;
  tipo: "pessoal" | "empresa";
};
type Arquivo = {
  rel: string;
  conteudo: string;
  hash: string;
  lida: NotaLida;
  id: string | null;
};

export type RelatorioSincronizacao = {
  lidas: number;
  incorporadas: number;
  criadas: number;
  renomeadas: number;
  arquivadas: number;
  pendencias: string[];
};

// Cache por processo (mtime + tamanho): evita reler notas inalteradas no NTFS a cada ciclo.
const cache = new Map<
  string,
  { mtime: number; tamanho: number; arquivo: Arquivo }
>();

async function lerVault(vault: string): Promise<Arquivo[]> {
  const saida: Arquivo[] = [];
  const vistos = new Set<string>();
  for (const rel of await listarNotas(vault)) {
    if (rel.startsWith("_Jardis/") || !rel.includes("/")) continue; // navegação e raiz
    vistos.add(rel);
    const s = await stat(resolverNoVault(vault, rel)).catch(() => null);
    if (!s) continue;
    const c = cache.get(rel);
    if (c && c.mtime === s.mtimeMs && c.tamanho === s.size) {
      saida.push(c.arquivo);
      continue;
    }
    const conteudo = await lerArquivo(vault, rel);
    if (conteudo === null) continue;
    const lida = lerNota(conteudo);
    const arquivo = {
      rel,
      conteudo,
      hash: hashTexto(conteudo),
      lida,
      id: lida.propriedades.jardis_id || null,
    };
    cache.set(rel, { mtime: s.mtimeMs, tamanho: s.size, arquivo });
    saida.push(arquivo);
  }
  for (const k of cache.keys()) if (!vistos.has(k)) cache.delete(k);
  return saida;
}

/** Contexto e tipo pela pasta: Empresas/<Empresa>/<Pasta do tipo>/X.md ou Pessoal/<Pasta>/X.md. */
function localDaNota(
  rel: string,
  ctxs: Ctx[],
): { ctx: Ctx; tipo: TipoEntidade; nome: string } | null {
  const partes = rel.split("/");
  const nome = partes[partes.length - 1].replace(/\.md$/, "");
  const tipoPorPasta = (pasta: string) =>
    (Object.entries(PASTA_DO_TIPO).find(([, p]) => p === pasta)?.[0] as
      TipoEntidade | undefined) ?? null;
  if (partes.length === 4 && partes[0] === "Empresas") {
    const ctx = ctxs.find(
      (c) =>
        c.tipo === "empresa" && raizDoContexto(c) === `Empresas/${partes[1]}`,
    );
    const tipo = tipoPorPasta(partes[2]);
    return ctx && tipo ? { ctx, tipo, nome } : null;
  }
  if (partes.length === 3 && partes[0] === "Pessoal") {
    const ctx = ctxs.find((c) => c.tipo === "pessoal");
    const tipo = tipoPorPasta(partes[1]);
    return ctx && tipo ? { ctx, tipo, nome } : null;
  }
  return null;
}

const SIM = new Set(["sim", "true", "yes", "s"]);

type Operacao =
  | {
      tipo: "fato";
      atributo: string;
      objeto: string | null;
      valor: ReturnType<typeof lerValorDigitado> & object;
      rotulo: string;
      texto: string;
    }
  | {
      tipo: "remover";
      atributo: string;
      objeto: string | null;
      rotulo: string;
    };

/** Interpreta as linhas alteradas da seção Dados (sem gravar nada). */
function planejarDados(
  lidos: Record<string, string>,
  gerados: Record<string, string>,
): { ops: Operacao[]; erros: string[] } {
  const ops: Operacao[] = [];
  const erros: string[] = [];
  for (const [rotulo, texto] of Object.entries(lidos)) {
    if (gerados[rotulo] === texto) continue;
    const { objeto, atributo: rotuloAtributo } = separarRotulo(rotulo);
    const atributo =
      atributoDoRotulo(rotuloAtributo) ?? rotuloAtributo.slice(0, 60);
    if (!atributo || contemCredencial(rotulo)) {
      erros.push(`rótulo inválido "${rotulo}"`);
      continue;
    }
    const valor = lerValorDigitado(atributo, texto);
    if (!valor) {
      erros.push(`"${rotulo}: ${texto}" não é um valor válido`);
      continue;
    }
    ops.push({ tipo: "fato", atributo, objeto, valor, rotulo, texto });
  }
  for (const rotulo of Object.keys(gerados))
    if (!(rotulo in lidos)) {
      const { objeto, atributo: r } = separarRotulo(rotulo);
      ops.push({
        tipo: "remover",
        atributo: atributoDoRotulo(r) ?? r,
        objeto,
        rotulo,
      });
    }
  return { ops, erros };
}

async function produtoPorNome(
  tx: TransacaoJardis,
  fornecedor: { id: string; contextoId: string; tipo: string },
  nome: string,
  prov: Proveniencia,
) {
  const ligados = await tx
    .select({ id: entidades.id, nome: entidades.nome })
    .from(relacoes)
    .innerJoin(entidades, eq(entidades.id, relacoes.destinoId))
    .where(and(eq(relacoes.origemId, fornecedor.id), eq(relacoes.ativa, true)));
  const achado = ligados.find((l) => normalizar(l.nome) === normalizar(nome));
  if (achado) return achado;
  const r = await resolverEntidade(tx, { tipo: "produto", nome }, [
    fornecedor.contextoId,
  ]);
  if (r.tipo === "ambigua") return null;
  const produto =
    r.tipo === "existente"
      ? { id: r.entidade.id, nome: r.entidade.nome }
      : await garantirEntidade(tx, {
          contextoId: fornecedor.contextoId,
          tipo: "produto",
          nome,
          prov,
        });
  if (fornecedor.tipo === "fornecedor")
    await garantirRelacao(tx, {
      contextoId: fornecedor.contextoId,
      origemId: fornecedor.id,
      tipo: "fornece",
      destinoId: produto.id,
      prov,
    });
  return produto;
}

/** Fato atual de (entidade, atributo, objeto pelo nome). */
async function fatoAtual(
  tx: TransacaoJardis,
  entidadeId: string,
  atributo: string,
  objetoNome: string | null,
) {
  const linhas = await tx
    .select({
      id: fatos.id,
      valor: fatos.valor,
      objetoId: fatos.objetoId,
      objeto: entidades.nome,
    })
    .from(fatos)
    .leftJoin(entidades, eq(entidades.id, fatos.objetoId))
    .where(
      and(
        eq(fatos.entidadeId, entidadeId),
        eq(fatos.atributo, atributo),
        isNull(fatos.validoAte),
      ),
    );
  return (
    linhas.find((l) =>
      objetoNome
        ? l.objeto && normalizar(l.objeto) === normalizar(objetoNome)
        : !l.objetoId,
    ) ?? null
  );
}

/** Aplica o plano de uma nota. Devolve pendência (nada aplicado) ou se algo mudou. */
async function aplicarPlano(
  tx: TransacaoJardis,
  ent: typeof entidades.$inferSelect,
  ctx: Ctx,
  ops: Operacao[],
  geradosVersao: number | null,
  gerados: Record<string, string>,
  prov: Proveniencia,
): Promise<{ pendencia?: string; mudou: boolean }> {
  // Edição simultânea: o banco mudou desde a última projeção E o mesmo dado foi editado na nota.
  if (geradosVersao !== null && ent.versao !== geradosVersao) {
    for (const op of ops) {
      const atual = await fatoAtual(tx, ent.id, op.atributo, op.objeto);
      const noBanco = atual ? formatarValor(atual.valor) : undefined;
      if (noBanco !== gerados[op.rotulo])
        return {
          pendencia: `"${op.rotulo}" mudou no Jardis e no Obsidian ao mesmo tempo (Jardis: ${noBanco ?? "removido"}). Confira e salve de novo.`,
          mudou: false,
        };
    }
  }
  let mudou = false;
  for (const op of ops) {
    if (op.tipo === "remover") {
      const atual = await fatoAtual(tx, ent.id, op.atributo, op.objeto);
      if (atual) {
        await encerrarFato(
          tx,
          atual.id,
          "removido no Obsidian pelo proprietário",
          prov,
        );
        mudou = true;
      }
      continue;
    }
    const objeto = op.objeto
      ? await produtoPorNome(tx, ent, op.objeto, prov)
      : null;
    if (op.objeto && !objeto)
      return { pendencia: `produto "${op.objeto}" ambíguo`, mudou };
    const r = await registrarFato(tx, {
      contextoId: ent.contextoId,
      contextoNome: ctx.nome,
      entidade: { id: ent.id, nome: ent.nome },
      objeto: objeto ?? undefined,
      atributo: op.atributo,
      valor: op.valor,
      prov: {
        ...prov,
        evidencia: `Obsidian, nota "${ent.nome}": ${op.rotulo}: ${op.texto}`,
      },
    });
    if (r.acao !== "inalterado") mudou = true;
  }
  return { mudou };
}

async function arquivar(
  tx: TransacaoJardis,
  ent: { id: string; contextoId: string; nome: string },
  motivo: string,
  prov: Proveniencia,
) {
  await tx
    .update(entidades)
    .set({
      situacao: "arquivada",
      versao: sql`${entidades.versao} + 1`,
      atualizadoEm: new Date(),
    })
    .where(eq(entidades.id, ent.id));
  await registrarAlteracao(tx, {
    contextoId: ent.contextoId,
    entidadeId: ent.id,
    evento: "entidade_arquivada",
    detalhes: { motivo, nome: ent.nome },
    prov,
  });
}

const pendenciasDeArquivo = new Map<string, string>(); // rel → mensagem (notas sem identidade)

export async function sincronizarVault(
  vault: string,
): Promise<RelatorioSincronizacao> {
  const rel: RelatorioSincronizacao = {
    lidas: 0,
    incorporadas: 0,
    criadas: 0,
    renomeadas: 0,
    arquivadas: 0,
    pendencias: [],
  };
  const escopo = await escopoDoProprietario();
  if (!escopo) return rel;
  const arquivos = await lerVault(vault);
  rel.lidas = arquivos.length;
  const prov: Proveniencia = {
    origem: "obsidian",
    confirmacao: "fornecido_proprietario",
    usuarioId: escopo.usuarioId,
    evidencia: "",
    revisadoProprietario: true,
  };

  await comEscopo(escopo, async (tx) => {
    const ctxs = (await tx
      .select({
        id: contextos.id,
        slug: contextos.slug,
        nome: contextos.nome,
        tipo: contextos.tipo,
      })
      .from(contextos)) as Ctx[];
    const ctxPorId = new Map(ctxs.map((c) => [c.id, c]));
    const linhas = await tx.select().from(notasProjetadas);
    const porId = new Map<string, Arquivo[]>();
    for (const a of arquivos)
      if (a.id) porId.set(a.id, [...(porId.get(a.id) ?? []), a]);
    const tocadas = new Set<string>();

    for (const row of linhas) {
      const candidatos = porId.get(row.entidadeId) ?? [];
      porId.delete(row.entidadeId);
      const [ent] = await tx
        .select()
        .from(entidades)
        .where(eq(entidades.id, row.entidadeId));
      if (!ent) continue;
      const ctx = ctxPorId.get(ent.contextoId)!;
      // Nota apagada no Obsidian → arquivar (reversível; histórico preservado).
      if (!candidatos.length) {
        if (ent.situacao === "ativa") {
          await arquivar(
            tx,
            ent,
            "nota apagada no Obsidian pelo proprietário",
            prov,
          );
          rel.arquivadas++;
          tocadas.add(ent.id);
        }
        await tx
          .delete(notasProjetadas)
          .where(eq(notasProjetadas.entidadeId, ent.id));
        continue;
      }
      const arquivo =
        candidatos.find((c) => c.rel === row.caminho) ?? candidatos[0];
      for (const extra of candidatos.filter((c) => c !== arquivo))
        rel.pendencias.push(
          `Nota duplicada de "${ent.nome}" em ${extra.rel} (a oficial é ${arquivo.rel}).`,
        );
      if (arquivo.hash === row.hashArquivo && arquivo.rel === row.caminho)
        continue;

      const marcar = (pendencia: string | null) =>
        tx
          .update(notasProjetadas)
          .set({
            caminho: arquivo.rel,
            hashArquivo: arquivo.hash,
            pendencia,
            atualizadoEm: new Date(),
          })
          .where(eq(notasProjetadas.entidadeId, ent.id));

      if (SIM.has(normalizar(arquivo.lida.propriedades.excluir ?? ""))) {
        await arquivar(tx, ent, "exclusão pedida na nota (excluir: sim)", prov);
        await marcar(null);
        rel.arquivadas++;
        tocadas.add(ent.id);
        continue;
      }

      // Renomeação/movimentação.
      if (arquivo.rel !== row.caminho) {
        const local = localDaNota(arquivo.rel, ctxs);
        if (
          !local ||
          local.ctx.id !== ent.contextoId ||
          local.tipo !== ent.tipo
        ) {
          await marcar(
            "a nota foi movida para outra empresa ou pasta de tipo; isso não é aplicado automaticamente. Devolva-a à pasta original.",
          );
          rel.pendencias.push(`"${ent.nome}" movida para ${arquivo.rel}.`);
          continue;
        }
        if (local.nome !== nomeDeArquivo(ent.nome)) {
          const novoNome = nomeLimpo(local.nome);
          const chave = chaveEntidade(ent.tipo, novoNome);
          const [outra] = await tx
            .select({ id: entidades.id })
            .from(entidades)
            .where(
              and(
                eq(entidades.contextoId, ent.contextoId),
                eq(entidades.tipo, ent.tipo),
                eq(entidades.chave, chave),
                sql`${entidades.id} <> ${ent.id}`,
              ),
            );
          if (outra) {
            await marcar(`já existe outra entidade chamada "${novoNome}"`);
            continue;
          }
          await adicionarApelido(tx, ent, ent.nome);
          await adicionarApelido(tx, ent, novoNome);
          await tx
            .update(entidades)
            .set({
              nome: novoNome,
              chave,
              versao: sql`${entidades.versao} + 1`,
              atualizadoEm: new Date(),
            })
            .where(eq(entidades.id, ent.id));
          await registrarAlteracao(tx, {
            contextoId: ent.contextoId,
            entidadeId: ent.id,
            evento: "entidade_renomeada",
            detalhes: { de: ent.nome, para: novoNome },
            prov,
          });
          ent.nome = novoNome;
          rel.renomeadas++;
        }
      }

      // Dados e anotações.
      if (!arquivo.lida.dados) {
        await marcar(
          'a seção "## Dados" foi removida; restaure o título da seção para o Jardis ler a nota.',
        );
        continue;
      }
      const { ops, erros } = planejarDados(
        arquivo.lida.dados,
        row.dadosGerados,
      );
      if (erros.length) {
        await marcar(erros.join("; "));
        rel.pendencias.push(`"${ent.nome}": ${erros.join("; ")}`);
        continue;
      }
      const resultado = await aplicarPlano(
        tx,
        ent,
        ctx,
        ops,
        row.versaoEntidade,
        row.dadosGerados,
        prov,
      );
      if (resultado.pendencia) {
        await marcar(resultado.pendencia);
        rel.pendencias.push(`"${ent.nome}": ${resultado.pendencia}`);
        continue;
      }
      const anot = arquivo.lida.anotacoes?.trim() ?? "";
      if (anot !== row.anotacoesGeradas.trim()) {
        if (contemCredencial(anot)) {
          await marcar(
            "as anotações parecem conter senha, token ou chave: não guardo credenciais em notas.",
          );
          continue;
        }
        await tx
          .update(entidades)
          .set({
            anotacoes: anot.slice(0, 5000),
            versao: sql`${entidades.versao} + 1`,
            atualizadoEm: new Date(),
          })
          .where(eq(entidades.id, ent.id));
        await registrarAlteracao(tx, {
          contextoId: ent.contextoId,
          entidadeId: ent.id,
          evento: "anotacoes_atualizadas",
          detalhes: { caracteres: anot.length },
          prov,
        });
      }
      await marcar(null);
      await registrarAlteracao(tx, {
        contextoId: ent.contextoId,
        entidadeId: ent.id,
        evento: "correcao_obsidian",
        detalhes: { linhas: ops.length },
        prov,
      });
      rel.incorporadas++;
      tocadas.add(ent.id);
    }

    // Notas com jardis_id que não estão projetadas (cópias ou ids desconhecidos).
    for (const [id, lista] of porId) {
      const [ent] = await tx
        .select({ id: entidades.id, nome: entidades.nome })
        .from(entidades)
        .where(eq(entidades.id, id));
      for (const a of lista)
        rel.pendencias.push(
          ent
            ? `Cópia da nota "${ent.nome}" em ${a.rel}: apague a cópia.`
            : `Nota ${a.rel} com jardis_id desconhecido.`,
        );
    }

    // Notas novas do proprietário (sem jardis_id) em pastas de tipo → nova entidade, sem duplicar.
    for (const a of arquivos.filter((x) => !x.id)) {
      const local = localDaNota(a.rel, ctxs);
      if (!local) continue;
      const anterior = pendenciasDeArquivo.get(a.rel);
      if (anterior?.startsWith(a.hash)) {
        rel.pendencias.push(anterior.slice(a.hash.length + 1));
        continue;
      }
      const nome = nomeLimpo(local.nome);
      const existente = await resolverEntidade(tx, { tipo: local.tipo, nome }, [
        local.ctx.id,
      ]);
      if (existente.tipo !== "nova") {
        const msg = `A nota nova ${a.rel} repete "${existente.tipo === "existente" ? existente.entidade.nome : nome}", que já existe: acrescente os dados na nota existente e apague esta.`;
        pendenciasDeArquivo.set(a.rel, `${a.hash} ${msg}`);
        rel.pendencias.push(msg);
        continue;
      }
      const { ops, erros } = planejarDados(a.lida.dados ?? {}, {});
      if (erros.length) {
        const msg = `Nota nova ${a.rel}: ${erros.join("; ")}`;
        pendenciasDeArquivo.set(a.rel, `${a.hash} ${msg}`);
        rel.pendencias.push(msg);
        continue;
      }
      pendenciasDeArquivo.delete(a.rel);
      const criada = await garantirEntidade(tx, {
        contextoId: local.ctx.id,
        tipo: local.tipo,
        nome,
        prov: { ...prov, evidencia: `Obsidian: ${a.rel}` },
      });
      const [ent] = await tx
        .select()
        .from(entidades)
        .where(eq(entidades.id, criada.id));
      const anot = (a.lida.anotacoes ?? a.lida.livre).trim();
      if (anot && !contemCredencial(anot))
        await tx
          .update(entidades)
          .set({ anotacoes: anot.slice(0, 5000) })
          .where(eq(entidades.id, ent.id));
      await aplicarPlano(tx, ent, local.ctx, ops, null, {}, prov);
      // A nota passa a ser a projeção desta entidade (o projetor a reescreve no formato do Jardis).
      await tx
        .insert(notasProjetadas)
        .values({
          entidadeId: ent.id,
          contextoId: ent.contextoId,
          caminho: a.rel,
          hashArquivo: a.hash,
          versaoEntidade: 0,
          dadosGerados: {},
        })
        .onConflictDoNothing();
      rel.criadas++;
      tocadas.add(ent.id);
    }

    const alvo = [...tocadas];
    if (alvo.length)
      await reindexarEntidades(tx, [...alvo, ...(await vizinhosDe(tx, alvo))]);
  });
  definirPendenciasExtras(
    rel.pendencias.filter(
      (p) =>
        p.startsWith("A nota nova") ||
        p.startsWith("Nota nova") ||
        p.startsWith("Cópia") ||
        p.startsWith("Nota duplicada"),
    ),
  );
  return rel;
}
