// AVALIAÇÃO COMPARATIVA DE INTELIGÊNCIA (1ª avaliação): Qwen × Luna × Muse Ember × Kimi K2.6 com
// EXATAMENTE as mesmas evidências (cenários do pesquisador, fictícios e rotulados como simulados).
// Por que simuladas: os registros reais preservam só os resumos do buscador (cache da central); os textos
// das páginas lidas não foram guardados, e é sobre eles que o modelo trabalha (classificar a página:
// oferece? tipo? nome comercial?). Nenhuma pesquisa externa é feita: buscas e páginas são simuladas.
//
// Uso (NODE_OPTIONS=--conditions=react-server npx tsx scripts/avaliacao/comparar-modelos.ts …):
//   --plano (padrão)           só ESTIMA chamadas, tokens e custo por modelo; nada sai do computador.
//   --executar --modelos qwen  roda o Qwen local (gratuito; exige o Ollama ligado).
//   --executar --modelos luna,muse-ember,kimi --usuario <id> --contexto nooo [--rota vercel|openai]
//                              chamadas REAIS e pagas: passam pelo MESMO portão do Jardis (autorização do
//                              provedor, credencial no cofre, preço registrado, chave de serviços pagos,
//                              limites por solicitação/diário/mensal e teto diário do agente
//                              "avaliacao-modelos" = --teto, padrão US$ 0,25). Sem tudo isso: bloqueio.
//   --json arquivo.json        grava o relatório.
// O resultado técnico NÃO é aprovação profissional: a decisão final usa também os critérios manuais
// (docs/INTELIGENCIA-HIBRIDA.md).
import { writeFileSync } from "node:fs";

const arg = (nome: string) => {
  const i = process.argv.indexOf(nome);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const executar = process.argv.includes("--executar");
const chaves = (arg("--modelos") ?? "qwen,luna,muse-ember,kimi").split(",");
const rota = (arg("--rota") ?? "vercel") as "vercel" | "openai";
const teto = Math.min(Number(arg("--teto") ?? 0.25) || 0.25, 1);
const SAIDA_MAX = 600;

type Linha = {
  modelo: string;
  id: string;
  rota: string;
  cenarios: number;
  chamadas: number;
  propostas: number;
  foraDoContrato: number;
  falhasModelo: number;
  /** Propostas de tipo iguais à classificação final do código (concordância, não verdade absoluta). */
  concordanciaTipo: number | null;
  /** "oferece=sim" proposto para empresa que o cenário marca como incompatível. */
  falsoPositivo: number;
  relevancia: number | null;
  cobertura: number | null;
  contatos: number | null;
  falhasProfissionais: number;
  ms: number;
  tokensEstimados?: { entrada: number; saida: number };
  custoEstimadoUSD?: number | null;
  custoRegistradoUSD?: number | null;
};

async function main() {
  const { CENARIOS, executarCenario, medir } =
    await import("./pesquisador-cenarios");
  const { MODELOS_VERIFICADOS } =
    await import("@/features/motores/constants/modelos-verificados");
  const media = (xs: (number | null)[]) => {
    const v = xs.filter((x): x is number => x !== null);
    return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null;
  };

  // 1) Medição das chamadas (mesma para todos os modelos): modelo de CONTAGEM que não responde.
  const medidas: { entrada: number }[] = [];
  for (const c of CENARIOS)
    await executarCenario(c, {
      modelo: async (p) => {
        medidas.push({ entrada: p.instrucoes.length + p.entrada.length });
        throw new Error("contagem (plano): nenhum modelo chamado");
      },
    });
  // ~3 caracteres por token em português: teto conservador (o mesmo da reserva do Jardis).
  const tokensEntrada = medidas.reduce(
    (s, m) => s + Math.ceil(m.entrada / 3),
    0,
  );
  const tokensSaida = medidas.length * SAIDA_MAX;

  const linhas: Linha[] = [];
  for (const chave of chaves) {
    const m = MODELOS_VERIFICADOS.find((x) => x.chave === chave);
    if (!m) throw new Error(`Modelo desconhecido: ${chave}`);
    const r = chave === "qwen" ? "ollama" : m.ids[rota] ? rota : "vercel";
    const id = m.ids[r as "ollama"]!;
    const custo = m.preco
      ? (tokensEntrada * m.preco.entrada + tokensSaida * m.preco.saida) / 1e6
      : 0;
    const base: Linha = {
      modelo: m.nome,
      id,
      rota: r,
      cenarios: CENARIOS.length,
      chamadas: medidas.length,
      propostas: 0,
      foraDoContrato: 0,
      falhasModelo: 0,
      concordanciaTipo: null,
      falsoPositivo: 0,
      relevancia: null,
      cobertura: null,
      contatos: null,
      falhasProfissionais: 0,
      ms: 0,
      tokensEstimados: { entrada: tokensEntrada, saida: tokensSaida },
      custoEstimadoUSD: m.preco ? Number(custo.toFixed(4)) : 0,
    };
    if (!executar) {
      linhas.push(base);
      continue;
    }
    let modelo: NonNullable<Parameters<typeof executarCenario>[1]>["modelo"];
    let banco: { pool: { end(): Promise<void> } } | null = null;
    const inicio = new Date();
    let usuarioId = "";
    if (chave !== "qwen") {
      usuarioId = arg("--usuario") ?? "";
      if (!usuarioId) throw new Error("Chamadas pagas exigem --usuario <id>.");
      const { config } = await import("dotenv");
      config({ path: ".env.local", quiet: true });
      const { criarBanco } = await import("@/db/connection");
      const { contextos } = await import("@/db/schema");
      const { eq } = await import("drizzle-orm");
      const b = criarBanco(process.env.DATABASE_URL_MIGRACOES!);
      banco = b;
      const [ctx] = await b.db
        .select({ id: contextos.id })
        .from(contextos)
        .where(eq(contextos.slug, arg("--contexto") ?? "nooo"));
      if (!ctx) throw new Error("Contexto não encontrado.");
      const { criarModeloDoAgente } =
        await import("@/features/agentes/lib/modelo-agente");
      modelo = criarModeloDoAgente(
        {
          provedor: r as "vercel" | "openai",
          modelo: id,
          pesquisa: "central",
          rotaPesquisa: "openai",
          modeloPesquisa: "",
          contextoPesquisa: "low",
          alternativa: "nenhuma",
          limitePorTarefaUSD: teto,
        },
        {
          tarefaId: null,
          usuarioId,
          contextoId: ctx.id,
          agente: "avaliacao-modelos",
        },
        async (d) => console.log(`   [aviso] ${d}`),
      );
    }
    const metricas = [];
    let concordantes = 0;
    let comTipo = 0;
    const t0 = Date.now();
    for (const c of CENARIOS) {
      const x = await executarCenario(c, modelo ? { modelo } : {});
      const mt = medir(c, x.resultado, x.eventos);
      metricas.push(mt);
      base.falhasProfissionais += mt.falhas.length;
      for (const e of x.eventos) {
        if (e.tipo === "modelo_invalido") base.foraDoContrato++;
        if (e.tipo === "modelo_falhou") base.falhasModelo++;
        if (e.tipo !== "modelo_proposta") continue;
        base.propostas++;
        const d = e.dados as { url?: string; oferece?: string; tipo?: string };
        const f = x.resultado.dados.fornecedores.find((y) => y.site === d.url);
        if (f && d.tipo && d.tipo !== "indeterminado") {
          comTipo++;
          if (f.tipo === d.tipo) concordantes++;
        }
        const nome = `${d.url ?? ""}`.toLowerCase();
        if (
          d.oferece === "sim" &&
          c.incompativeis.some((k) => nome.includes(k.replace(/\s+/g, "-")))
        )
          base.falsoPositivo++;
      }
    }
    base.ms = Date.now() - t0;
    base.concordanciaTipo = comTipo ? concordantes / comTipo : null;
    base.relevancia = media(metricas.map((x) => x.relevancia));
    base.cobertura = media(metricas.map((x) => x.cobertura));
    base.contatos = media(metricas.map((x) => x.qualidadeContatos));
    if (banco && usuarioId) {
      const { criarBanco } = await import("@/db/connection");
      const { sql } = await import("drizzle-orm");
      const b2 = criarBanco(process.env.DATABASE_URL_MIGRACOES!);
      const r2 = await b2.db.execute<{ custo: string | null }>(sql`
        select sum(custo_estimado)::text as custo from consumo_servicos
         where agente = 'avaliacao-modelos' and ocorrido_em >= ${inicio.toISOString()}::timestamptz`);
      base.custoRegistradoUSD =
        r2.rows[0]?.custo != null ? Number(r2.rows[0].custo) : null;
      await b2.pool.end();
      await banco.pool.end();
    }
    linhas.push(base);
  }

  const pct = (x: number | null | undefined) =>
    x == null ? "—" : `${Math.round(x * 100)}%`;
  console.log(
    `${executar ? "EXECUÇÃO" : "PLANO (nada foi enviado)"} — ${CENARIOS.length} cenários simulados, ${medidas.length} chamadas de modelo por modelo (estimativa conservadora: ${tokensEntrada} tokens de entrada, ${tokensSaida} de saída no máximo)\n`,
  );
  console.log(
    "| Modelo | Id | Rota | Propostas | Fora do contrato | Falhas | Concordância de tipo | Falso “oferece” | Relevância | Cobertura | Contatos | Falhas profissionais | Tempo | Custo estimado | Custo registrado |",
  );
  console.log("|" + "---|".repeat(15));
  for (const l of linhas)
    console.log(
      `| ${l.modelo} | ${l.id} | ${l.rota} | ${executar ? l.propostas : "—"} | ${executar ? l.foraDoContrato : "—"} | ${executar ? l.falhasModelo : "—"} | ${pct(l.concordanciaTipo)} | ${executar ? l.falsoPositivo : "—"} | ${pct(l.relevancia)} | ${pct(l.cobertura)} | ${pct(l.contatos)} | ${executar ? l.falhasProfissionais : "—"} | ${executar ? `${(l.ms / 1000).toFixed(1)} s` : "—"} | US$ ${l.custoEstimadoUSD?.toFixed(4) ?? "—"} | ${l.custoRegistradoUSD != null ? `US$ ${l.custoRegistradoUSD.toFixed(4)}` : "—"} |`,
    );
  const pagos = linhas.filter((l) => l.rota !== "ollama");
  console.log(
    `\nTotal estimado dos modelos pagos: US$ ${pagos.reduce((s, l) => s + (l.custoEstimadoUSD ?? 0), 0).toFixed(4)} (proposta do proprietário: até US$ 1,00 no total e US$ 0,25 por tarefa; NÃO habilitada).`,
  );
  console.log(
    "Critérios manuais (compreensão, planejamento, filiais, utilidade comercial…): docs/INTELIGENCIA-HIBRIDA.md.",
  );
  const json = arg("--json");
  if (json) writeFileSync(json, JSON.stringify(linhas, null, 2));
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
