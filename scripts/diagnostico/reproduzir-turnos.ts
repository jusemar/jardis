// Diagnóstico: repete mensagens pelo caminho REAL do núcleo (prepararConhecimento → motor local → filtros) num
// contexto de empresa fictício com um fornecedor, como colaborador (cenário do relatório do Codex), e grava as
// respostas. Banco jardis_testes, dados fictícios, tudo removido ao final.
// Uso: NODE_OPTIONS=--conditions=react-server npx tsx scripts/diagnostico/reproduzir-turnos.ts <repeticoes> "msg1" ["msg2"…]
import { randomUUID } from "node:crypto";

import { config } from "dotenv";
import { eq } from "drizzle-orm";

config({ path: ".env.local", quiet: true });
process.env.DATABASE_URL = process.env.DATABASE_URL_TESTES;
if (!process.env.DATABASE_URL?.includes("/jardis_testes"))
  throw new Error("Só no banco jardis_testes.");

async function main() {
  const [rep, ...textos] = process.argv.slice(2);
  const { comEscopo, criarBanco } = await import("@/db/connection");
  const {
    contextos,
    conversas,
    entidades,
    perfisPlataforma,
    user,
    vinculosContexto,
  } = await import("@/db/schema");
  const { permissoesEfetivas } =
    await import("@/features/autenticacao/lib/permissoes");
  const { prepararConhecimento } =
    await import("@/features/conversas/lib/conhecimento-turno");
  const higiene = await import("@/features/conversas/lib/higiene-resposta");
  const { obterMotorPadrao } =
    await import("@/features/motores/lib/registro-motores");
  const { limparResposta } =
    await import("@/features/motores/lib/motor-openjarvis");
  const { opcoesGeracao } =
    await import("@/features/motores/lib/prompt-sistema");
  const admin = criarBanco(process.env.DATABASE_URL_MIGRACOES_TESTES!);
  const suf = randomUUID().slice(0, 8);
  const [ctx] = await admin.db
    .insert(contextos)
    .values({ slug: `diag-${suf}`, nome: `Loja Diag ${suf}`, tipo: "empresa" })
    .returning();
  await admin.db.insert(entidades).values({
    contextoId: ctx!.id,
    tipo: "fornecedor",
    nome: `Fornecedor Diag ${suf}`,
    chave: suf,
    origem: "sistema",
    confirmacao: "verificado",
  });
  const uid = `diag-${suf}`;
  await admin.db
    .insert(user)
    .values({ id: uid, name: "Diag", email: `${uid}@exemplo.invalid` });
  await admin.db
    .insert(perfisPlataforma)
    .values({ usuarioId: uid, papel: "usuario_autorizado" });
  await admin.db
    .insert(vinculosContexto)
    .values({ usuarioId: uid, contextoId: ctx!.id, papel: "colaborador" });
  const c0 = {
    id: ctx!.id,
    slug: ctx!.slug,
    nome: ctx!.nome,
    tipo: "empresa" as const,
    ficticio: false,
    papel: "colaborador" as const,
  };
  const acesso = {
    modo: "contexto" as const,
    usuarioId: uid,
    papel: "usuario_autorizado" as const,
    contexto: c0,
    contextos: [c0],
    permissoes: permissoesEfetivas("usuario_autorizado", "colaborador"),
  };
  const escopo = {
    usuarioId: uid,
    contextoId: ctx!.id,
    modo: "contexto" as const,
  };
  const motor = obterMotorPadrao();
  try {
    for (const texto of textos)
      for (let i = 0; i < Number(rep ?? 1); i++) {
        const [conv] = await comEscopo(escopo, (tx) =>
          tx
            .insert(conversas)
            .values({ contextoId: ctx!.id, usuarioId: uid, titulo: "diag" })
            .returning(),
        );
        const p = await prepararConhecimento({
          acesso,
          escopo,
          conversaId: conv!.id,
          texto,
          modoVoz: false,
          historicoMensagens: [{ papel: "usuario", conteudo: texto }],
          entidadesAnteriores: [],
          anteriores: { registradas: [], fatos: [], consultadas: [] },
          opcoes: opcoesGeracao(false),
          origem: "texto",
          caracteres: texto.length,
          historico: 1,
          sinal: new AbortController().signal,
          liberar: () => undefined,
        } as never);
        let r = "";
        const emitir = (d: string) => (r += d);
        if (p.respostaDeterministica) emitir(p.respostaDeterministica);
        else {
          if (p.nota) emitir(`${p.nota}\n\n`);
          const f = higiene.filtroDoTurno(emitir, p);
          for await (const d of motor.conversarEmFluxo({
            mensagens: p.mensagens,
            sinal: new AbortController().signal,
            opcoes: opcoesGeracao(false),
          }))
            f.adicionar(d);
          f.concluir();
          if (p.complemento) emitir(` ${p.complemento}`);
        }
        const empresa = /Loja Diag/.test(
          p.mensagens.map((m) => m.conteudo).join("\n"),
        );
        console.log(
          `\n>>> [${i + 1}] ${texto} (det=${!!p.respostaDeterministica}, empresaNoPrompt=${empresa})\n${limparResposta(r)}`,
        );
      }
  } finally {
    await admin.db.delete(user).where(eq(user.id, uid));
    await admin.db.delete(contextos).where(eq(contextos.id, ctx!.id));
    await admin.pool.end();
    process.exit(0);
  }
}
main();
