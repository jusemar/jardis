// Manutenção do conhecimento (Etapa 11). Usa a conexão da aplicação (jardis_app, com RLS) no escopo do
// proprietário; o banco é o de desenvolvimento, salvo DATABASE_URL apontando para outro.
// Uso: npm run conhecimento -- <comando>
//   sincronizar            incorpora edições do Obsidian e projeta o que estiver pendente
//   reprojetar             reescreve todas as notas geradas (respeita edições não sincronizadas)
//   reindexar              recalcula documentos de busca, termos BM25 e embeddings (se ligados)
//   exportar <empresa> <pasta>   copia só a pasta da empresa (vault separado para quem não é o proprietário)
//   estado                 contagens e pendências
//   invalidar <id> <motivo>      invalida um registro errado (fatos encerrados, relações desativadas,
//                                entidade arquivada, auditoria); nada é apagado
import { cp, mkdir } from "node:fs/promises";
import path from "node:path";

import { config } from "dotenv";
import { sql } from "drizzle-orm";

config({ path: ".env.local", quiet: true });

async function main() {
  const [comando, ...args] = process.argv.slice(2);
  const { comEscopo } = await import("@/db/connection");
  const { reindexarEntidades } =
    await import("@/features/conhecimento/lib/indexar");
  const { cicloConhecimento } =
    await import("@/features/conhecimento/obsidian/laco");
  const { escopoDoProprietario, projetarPendentes, raizDoContexto } =
    await import("@/features/conhecimento/obsidian/projetar");
  const { caminhoVault, comTravaDoVault } =
    await import("@/features/conhecimento/obsidian/vault");
  const vault = caminhoVault();
  const escopo = await escopoDoProprietario();
  if (!escopo) throw new Error("Proprietário não encontrado no banco.");

  switch (comando) {
    case "sincronizar":
      console.log(JSON.stringify(await cicloConhecimento(), null, 2));
      break;
    case "reprojetar":
      if (!vault) throw new Error("Vault indisponível (JARDIS_OBSIDIAN?).");
      console.log(
        await comTravaDoVault(() => projetarPendentes(vault, { todas: true })),
      );
      break;
    case "invalidar": {
      const [id, ...motivo] = args;
      if (!id || !motivo.length)
        throw new Error("Uso: invalidar <entidade-id> <motivo>");
      const { invalidarEntidade } =
        await import("@/features/conhecimento/lib/registrar");
      const { vizinhosDe } =
        await import("@/features/conhecimento/lib/indexar");
      await comEscopo(escopo, async (tx) => {
        const r = await tx.execute<{
          id: string;
          contexto_id: string;
          nome: string;
          situacao: string;
        }>(
          sql`select id, contexto_id, nome, situacao from entidades where id = ${id}`,
        );
        const ent = r.rows[0];
        if (!ent) throw new Error("Entidade não encontrada.");
        if (ent.situacao !== "ativa")
          throw new Error(`Entidade já está ${ent.situacao}.`);
        await invalidarEntidade(
          tx,
          { id: ent.id, contextoId: ent.contexto_id, nome: ent.nome },
          motivo.join(" "),
          {
            origem: "sistema",
            confirmacao: "fornecido_proprietario",
            usuarioId: escopo.usuarioId,
            conversaId: null,
            evidencia: motivo.join(" "),
          },
        );
        await reindexarEntidades(tx, [
          ent.id,
          ...(await vizinhosDe(tx, [ent.id])),
        ]);
        console.log(`Invalidada: ${ent.nome} (${ent.id}).`);
      });
      break;
    }
    case "reindexar":
      await comEscopo(escopo, async (tx) => {
        const r = await tx.execute<{ id: string }>(
          sql`select id from entidades`,
        );
        await reindexarEntidades(
          tx,
          r.rows.map((l) => l.id),
        );
        console.log(`${r.rows.length} entidades reindexadas.`);
      });
      break;
    case "exportar": {
      const [slug, destino] = args;
      if (!vault || !slug || !destino)
        throw new Error("Uso: exportar <empresa> <pasta-destino>");
      const r = await comEscopo(escopo, (tx) =>
        tx.execute<{ nome: string; tipo: "pessoal" | "empresa" }>(
          sql`select nome, tipo from contextos where slug = ${slug}`,
        ),
      );
      const c = r.rows[0];
      if (!c) throw new Error(`Contexto "${slug}" não encontrado.`);
      const origem = path.join(vault, raizDoContexto(c));
      const alvo = path.join(path.resolve(destino), raizDoContexto(c));
      await mkdir(path.dirname(alvo), { recursive: true });
      await cp(origem, alvo, { recursive: true });
      console.log(
        `Exportado: ${origem} → ${alvo}\nAtenção: links para outras empresas ficam sem destino (de propósito).`,
      );
      break;
    }
    case "estado":
    default: {
      const r = await comEscopo(escopo, (tx) =>
        tx.execute(sql`
          select (select count(*) from entidades where situacao = 'ativa') as entidades_ativas,
                 (select count(*) from fatos where valido_ate is null) as fatos_atuais,
                 (select count(*) from fatos where valido_ate is not null) as fatos_historicos,
                 (select count(*) from relacoes where ativa) as relacoes,
                 (select count(*) from conflitos_conhecimento where situacao = 'aberto') as conflitos_abertos,
                 (select count(*) from alteracoes_conhecimento where projetado_em is null) as alteracoes_nao_projetadas,
                 (select count(*) from notas_projetadas where pendencia is not null) as notas_com_pendencia`),
      );
      console.log({ vault: vault ?? "(desligado)", ...r.rows[0] });
    }
  }
  const g = globalThis as unknown as {
    __jardisBanco?: { pool: { end(): Promise<void> } };
  };
  await g.__jardisBanco?.pool.end();
}

main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});
