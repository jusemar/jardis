// Reprodução OFFLINE de uma pesquisa real que falhou, com o agente atual (ficha vigente).
// Uso: NODE_OPTIONS=--conditions=react-server npx tsx scripts/avaliacao/reproduzir-tarefa-real.ts <id-da-tarefa> [--com-modelo]
// - Lê SOMENTE do banco de desenvolvimento (leitura): o pedido gravado e os resultados preservados no
//   cache da central de pesquisa para as consultas originais. Nenhum dado é copiado para o repositório.
// - NENHUMA consulta externa: consultas novas (reformulações) recebem "sem resultados" simulados, porque
//   não foram feitas; leituras de página falham simuladamente (os textos não foram preservados).
// - Mostra o que o agente atual faria com as MESMAS evidências — não é prova de qualidade em pesquisa real.
import { config } from "dotenv";
import { and, desc, eq, inArray, lte } from "drizzle-orm";

config({ path: ".env.local", quiet: true });
if (!process.argv.includes("--com-modelo"))
  process.env.JARDIS_AGENTES_MODELO = "desligado";

async function main() {
  const id = process.argv[2];
  if (!id || !/^[0-9a-f-]{36}$/.test(id))
    throw new Error("Informe o id da tarefa.");
  const { criarBanco } = await import("@/db/connection");
  const { cachePesquisas, mensagens, tarefaEventos, tarefas } =
    await import("@/db/schema");
  const { executarCenario } = await import("./pesquisador-cenarios");
  const banco = criarBanco(process.env.DATABASE_URL_MIGRACOES!);
  try {
    const [t] = await banco.db.select().from(tarefas).where(eq(tarefas.id, id));
    if (!t) throw new Error("Tarefa não encontrada.");
    const evs = await banco.db
      .select()
      .from(tarefaEventos)
      .where(eq(tarefaEventos.tarefaId, id));
    const consultas = evs
      .filter((e) => e.tipo === "busca")
      .map((e) => (e.dados as { consulta: string }).consulta);
    const cache = consultas.length
      ? await banco.db
          .select()
          .from(cachePesquisas)
          .where(inArray(cachePesquisas.consulta, consultas))
      : [];
    // Pedido ORIGINAL (texto digitado ou fala transcrita) da conversa de origem, quando disponível;
    // senão, reconstituído do objetivo gravado.
    const origem = (t.parametros as { origem?: { conversaId?: string } })
      .origem;
    const [original] = origem?.conversaId
      ? await banco.db
          .select()
          .from(mensagens)
          .where(
            and(
              eq(mensagens.conversaId, origem.conversaId),
              eq(mensagens.papel, "usuario"),
              lte(mensagens.criadoEm, t.criadaEm),
            ),
          )
          .orderBy(desc(mensagens.criadoEm))
          .limit(1)
      : [];
    const pedido =
      original?.conteudo ??
      (t.objetivo ?? "").replace(/^Pesquisar\s+/i, "pesquise ");
    console.log(
      `Origem do pedido: ${original ? `mensagem ${original.origem === "voz" ? "transcrita da voz" : "digitada"} (preservada)` : "objetivo da tarefa"}`,
    );
    const { agentePesquisaFornecedores } =
      await import("@/features/agentes/definicoes/pesquisa-fornecedores");
    const preparo = agentePesquisaFornecedores.prepararEntrada!(pedido);
    if ("falta" in preparo) {
      console.log(
        `Pedido: ${pedido}\nResultado: ESCLARECIMENTO antes de qualquer consulta (nada seria consumido):\n  ${preparo.falta}`,
      );
      return;
    }
    // Quando a nova interpretação muda a frase das consultas (ex.: “Cidades de Belo Horizonte” →
    // “Belo Horizonte MG”), os resultados preservados de cada consulta original são reaproveitados para a
    // MESMA cidade (aproximação declarada: nenhuma consulta nova sai do computador).
    const { normalizar } = await import("@/features/conhecimento/lib/texto");
    const porCidade = preparo.entrada.localizacoes.flatMap((l) =>
      cache
        .filter((c) => normalizar(c.consulta).includes(normalizar(l.nome)))
        .slice(0, 1)
        .map((c) => ({
          quando: l.nome,
          resultados: (
            c.resultados as { titulo: string; url: string; descricao: string }[]
          ).map((r) => ({
            titulo: r.titulo,
            url: r.url,
            resumo: r.descricao ?? "",
          })),
        })),
    );
    if (porCidade.length)
      console.log(
        `Resultados preservados reaproveitados por cidade: ${porCidade.map((b) => b.quando).join(", ")}`,
      );
    const buscas = cache.map((c) => ({
      quando: c.consulta,
      exata: true,
      resultados: (
        c.resultados as { titulo: string; url: string; descricao: string }[]
      ).map((r) => ({
        titulo: r.titulo,
        url: r.url,
        resumo: r.descricao ?? "",
      })),
    }));
    console.log(`Tarefa ${id}\nPedido reconstituído: ${pedido}`);
    console.log(
      `Consultas originais com resultados preservados: ${buscas.map((b) => `“${b.quando}” (${b.resultados.length})`).join(", ")}\n`,
    );
    const x = await executarCenario({
      id: "reproducao",
      segmento: "reprodução",
      casos: [],
      pedido,
      buscas: [...buscas, ...porCidade],
      paginas: {},
      compativeis: [],
      incompativeis: [],
    });
    const d = x.resultado.dados;
    for (const e of x.eventos.filter((e) =>
      ["plano", "avaliacao", "reformulacao", "encerramento"].includes(e.tipo),
    ))
      console.log(`[${e.tipo}] ${e.descricao}`);
    console.log("");
    for (const f of d.fornecedores)
      console.log(
        `+ ${f.situacao}${f.confirmacao ? `/${f.confirmacao}` : ""} ${f.nome} [${f.tipo}/${f.tipoOrigem}] ${f.cidade ?? "-"} tel=${f.contatos.telefones.map((t) => t.valor).join(",") || "-"} zap=${f.whatsapp?.map((t) => t.valor).join(",") || "-"} fonte=${f.tipoFonte}${f.pendencias?.length ? ` | falta: ${f.pendencias.join("; ")}` : ""}${f.divergencias.length ? ` | ressalvas: ${f.divergencias.join(" ")}` : ""}`,
      );
    for (const f of d.descartados ?? [])
      console.log(`- ${f.nome}: ${f.motivo}`);
    console.log(
      `\nConsultas: ${d.consultas.length} (${d.consultas.join(" | ")})`,
    );
  } finally {
    await banco.pool.end();
  }
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
