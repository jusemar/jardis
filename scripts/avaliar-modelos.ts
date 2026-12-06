// Avaliação controlada de modelos LOCAIS (Ollama) com as MESMAS mensagens fictícias, os mesmos
// contratos de extração do Jardis e as mesmas opções (think: false, temperatura 0, num_ctx igual ao
// do motor). Um modelo por execução; o outro deve estar descarregado (nunca dois na GPU).
// Uso: npx tsx scripts/avaliar-modelos.ts <modelo-ollama> <arquivo-saida.json>
// Mede: (1) resposta direta, (2) intenção pelo modelo × determinística, (3) extração estruturada,
// com tempos do próprio Ollama (carregamento, prompt, geração) e VRAM/RAM/CPU do processo.
// Não chama nenhum serviço externo: só http://127.0.0.1:11434.
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const [modelo, saida] = process.argv.slice(2);
if (!modelo || !saida)
  throw new Error("Uso: avaliar-modelos.ts <modelo> <saida.json>");
process.env.JARDIS_MODELO_EXTRATOR = modelo;
const OLLAMA = "http://127.0.0.1:11434";
const NUM_CTX = 16384;

type Caso = { id: string; texto: string; intencao: string[] };
// Fictícios. 1–2 e 17 vêm da validação manual; os demais são inéditos.
const CASOS: Caso[] = [
  {
    id: "geral-empresa",
    texto:
      "Jardis, todas as sextas-feiras, a Vincis realiza uma reunião interna para avaliar as pendências da semana.",
    intencao: ["registro"],
  },
  {
    id: "rotina-pessoal",
    texto:
      "Jardis, todas as quartas-feiras eu estudo inteligência artificial durante uma hora no período da noite.",
    intencao: ["registro"],
  },
  {
    id: "evento-recorrente",
    texto:
      "Toda segunda-feira, às 8h, a Netviu faz uma reunião de alinhamento com a equipe de desenvolvimento.",
    intencao: ["registro"],
  },
  {
    id: "procedimento-mensal",
    texto:
      "No primeiro dia útil de cada mês, a Vincis envia os relatórios fiscais aos clientes.",
    intencao: ["registro", "orientacao"],
  },
  {
    id: "rotina-pessoal-2",
    texto: "Aos sábados eu corro cinco quilômetros pela manhã.",
    intencao: ["registro"],
  },
  {
    id: "fornecedor",
    texto:
      "A Distribuidora Aurora Sul fornece pastilhas de freio para a Nooo por R$ 42,50, com entrega em 4 dias úteis.",
    intencao: ["registro"],
  },
  {
    id: "despesa",
    texto: "A Netviu paga R$ 89,00 mensais pelo serviço de e-mail corporativo.",
    intencao: ["registro"],
  },
  {
    id: "receita",
    texto:
      "A Vincis cobra R$ 600,00 por trimestre da Padaria Estrela pela consultoria tributária.",
    intencao: ["registro"],
  },
  {
    id: "atualizacao",
    texto:
      "A Aurora Sul aumentou o preço das pastilhas de R$ 42,50 para R$ 45,00.",
    intencao: ["atualizacao"],
  },
  {
    id: "regra",
    texto:
      "Na Nooo, toda nota fiscal de compra deve ser conferida com o pedido antes do pagamento.",
    intencao: ["orientacao"],
  },
  {
    id: "consulta",
    texto: "Quais são as rotinas semanais da Netviu?",
    intencao: ["consulta"],
  },
  {
    id: "correcao",
    texto: "Na verdade, a reunião de alinhamento da Netviu é às 9h, não às 8h.",
    intencao: ["correcao"],
  },
  {
    id: "hipotese",
    texto: "Se a Aurora Sul der desconto, talvez valha a pena comprar mais.",
    intencao: ["hipotetica"],
  },
  {
    id: "execucao",
    texto: "Compre 30 jogos de pastilhas da Aurora Sul.",
    intencao: ["execucao"],
  },
  {
    id: "mudanca-assunto",
    texto: "Mudando de assunto: qual a diferença entre memória RAM e VRAM?",
    intencao: ["consulta"],
  },
  {
    id: "ambigua",
    texto: "Organize isso para mim.",
    intencao: ["planejamento", "execucao"],
  },
  {
    id: "consulta-pessoal",
    texto: "O que você sabe sobre a minha rotina de estudos?",
    intencao: ["consulta"],
  },
  {
    id: "conversa",
    texto: "Hoje estou com dor de cabeça.",
    intencao: ["conversa"],
  },
];

// Extração: campos esperados (o que um extrator correto deveria propor).
const EXTRACAO: Array<{
  id: string;
  contrato: "fornecimento" | "servicos";
  texto: string;
  esperado: Record<string, unknown>;
}> = [
  {
    id: "fornecedor",
    contrato: "fornecimento",
    texto: CASOS[5].texto,
    esperado: {
      fornecedor: "aurora sul",
      produto: "pastilhas de freio",
      preco_reais: 42.5,
      prazo_entrega_dias: 4,
      prazo_dias_uteis: true,
    },
  },
  {
    id: "atualizacao",
    contrato: "fornecimento",
    texto: CASOS[8].texto,
    esperado: {
      fornecedor: "aurora sul",
      produto: "pastilhas",
      preco_reais: 45,
      preco_anterior_reais: 42.5,
    },
  },
  {
    id: "curta",
    contrato: "fornecimento",
    texto: "O Atacado Leste fornece lixas d'água por R$ 4.",
    esperado: { fornecedor: "atacado leste", produto: "lixas", preco_reais: 4 },
  },
  {
    id: "contato",
    contrato: "fornecimento",
    texto:
      "O telefone da Distribuidora Aurora Sul é (41) 3333-0000 e o pedido mínimo é de 10 unidades.",
    esperado: {
      fornecedor: "aurora sul",
      telefone: "(41) 3333-0000",
      pedido_minimo_unidades: 10,
    },
  },
  {
    id: "despesa",
    contrato: "servicos",
    texto: CASOS[6].texto,
    esperado: { servico: "e-mail corporativo", valor_reais: 89 },
  },
  {
    id: "receita",
    contrato: "servicos",
    texto: CASOS[7].texto,
    esperado: {
      prestador: "vincis",
      cliente: "padaria estrela",
      servico: "consultoria tributaria",
      valor_reais: 600,
      periodicidade: "trimestral",
    },
  },
  {
    id: "teste4",
    contrato: "servicos",
    texto:
      "Jardis, a contabilidade da Vincis custa R$ 350,00 por mês e o pagamento vence todo dia 15.",
    esperado: {
      prestador: "vincis",
      servico: "contabilidade",
      valor_reais: 350,
      periodicidade: "mensal",
      vencimento_dia: 15,
    },
  },
  {
    id: "mensalidade",
    contrato: "servicos",
    texto:
      "A mensalidade da Comercial Oliveira passou para R$ 400,00 e agora vence todo dia 20.",
    esperado: { valor_reais: 400, vencimento_dia: 20 },
  },
];

const INTENCOES = [
  "registro",
  "atualizacao",
  "correcao",
  "orientacao",
  "consulta",
  "planejamento",
  "execucao",
  "autorizacao",
  "hipotetica",
  "conversa",
];

function pidRunner(): number | null {
  try {
    const linhas = execSync("ps -eo pid,args", { encoding: "utf8" }).split(
      "\n",
    );
    const l = linhas.find(
      (x) => /ollama (runner|llama)|llama-server/.test(x) && !/ps -eo/.test(x),
    );
    return l ? Number(l.trim().split(/\s+/)[0]) : null;
  } catch {
    return null;
  }
}
function cpuSegundos(pid: number | null) {
  if (!pid) return 0;
  try {
    const campos = readFileSync(`/proc/${pid}/stat`, "utf8")
      .split(") ")[1]
      .split(" ");
    return (Number(campos[11]) + Number(campos[12])) / 100; // utime + stime (ticks de 10 ms)
  } catch {
    return 0;
  }
}
function rssMiB(pid: number | null) {
  if (!pid) return null;
  try {
    const m = readFileSync(`/proc/${pid}/status`, "utf8").match(
      /VmRSS:\s+(\d+)/,
    );
    return m ? Math.round(Number(m[1]) / 1024) : null;
  } catch {
    return null;
  }
}
const vramMiB = () =>
  Number(
    execSync(
      "nvidia-smi --query-gpu=memory.used --format=csv,noheader,nounits",
      { encoding: "utf8" },
    ).trim(),
  );

type Medida = {
  ms: number;
  cargaMs: number;
  promptTokens: number;
  saidaTokens: number;
  tokensPorSeg: number;
  cpuNucleos: number;
};

async function chat(
  mensagens: Array<{ role: string; content: string }>,
  formato?: unknown,
) {
  const pid = pidRunner();
  const cpu0 = cpuSegundos(pid);
  const t0 = Date.now();
  const r = await fetch(`${OLLAMA}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: modelo,
      stream: false,
      think: false,
      messages: mensagens,
      ...(formato ? { format: formato } : {}),
      options: { temperature: 0, num_ctx: NUM_CTX },
    }),
  });
  const d = (await r.json()) as {
    message?: { content: string };
    load_duration?: number;
    prompt_eval_count?: number;
    eval_count?: number;
    eval_duration?: number;
    error?: string;
  };
  if (d.error) throw new Error(d.error);
  const ms = Date.now() - t0;
  const pid2 = pidRunner();
  const medida: Medida = {
    ms,
    cargaMs: Math.round((d.load_duration ?? 0) / 1e6),
    promptTokens: d.prompt_eval_count ?? 0,
    saidaTokens: d.eval_count ?? 0,
    tokensPorSeg: d.eval_duration
      ? Math.round(((d.eval_count ?? 0) / (d.eval_duration / 1e9)) * 10) / 10
      : 0,
    cpuNucleos:
      pid && pid === pid2
        ? Math.round(((cpuSegundos(pid2) - cpu0) / (ms / 1000)) * 100) / 100
        : 0,
  };
  return { texto: (d.message?.content ?? "").trim(), medida };
}

const norm = (v: unknown) =>
  String(v ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9.,() -]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
function campoCerto(esperado: unknown, obtido: unknown) {
  if (typeof esperado === "number") return Number(obtido) === esperado;
  if (typeof esperado === "boolean") return obtido === esperado;
  return !!obtido && norm(obtido).includes(norm(esperado));
}

async function main() {
  const resultado: Record<string, unknown> = {
    modelo,
    data: new Date().toISOString(),
  };
  // Carregamento: o modelo precisa estar descarregado antes (ollama stop). O arquivo pode estar no
  // cache de disco do sistema; é o "carregamento na GPU", não a leitura fria do disco.
  const vramAntes = vramMiB();
  const carga = await chat([{ role: "user", content: "Responda só: ok" }]);
  resultado.carregamento = {
    cargaMs: carga.medida.cargaMs,
    primeiraRespostaMs: carga.medida.ms,
    vramAntesMiB: vramAntes,
    vramDepoisMiB: vramMiB(),
    ramRunnerMiB: rssMiB(pidRunner()),
  };
  const ps = (await (await fetch(`${OLLAMA}/api/ps`)).json()) as {
    models: Array<{
      name: string;
      size: number;
      size_vram: number;
      context_length?: number;
    }>;
  };
  resultado.ollamaPs = ps.models.map((m) => ({
    nome: m.name,
    tamanhoMiB: Math.round(m.size / 2 ** 20),
    naGpuMiB: Math.round(m.size_vram / 2 ** 20),
    contexto: m.context_length,
  }));

  // (1) Resposta direta — mesmo prompt neutro para os dois modelos.
  const sistema =
    "Você é o Jardis, assistente pessoal e empresarial. Responda em português do Brasil, de forma breve. Não invente informações: use apenas o que o usuário disse.";
  const diretas = [];
  for (const c of CASOS) {
    const r = await chat([
      { role: "system", content: sistema },
      { role: "user", content: c.texto },
    ]);
    diretas.push({ id: c.id, texto: c.texto, resposta: r.texto, ...r.medida });
  }
  resultado.respostaDireta = diretas;

  // (2) Intenção classificada PELO MODELO (comparada à do Jardis, que é determinística).
  const { analisarIntencao } =
    await import("@/features/conhecimento/lib/interpretar");
  const instrucao = `Classifique a intenção da mensagem do usuário para um assistente empresarial. Responda só JSON {"intencao": "..."} com UMA destas opções:
registro (informa um fato ou rotina para guardar), atualizacao (muda um valor já informado), correcao (corrige algo dito ou registrado), orientacao (preferência, regra ou procedimento duradouro), consulta (pergunta), planejamento (pede plano ou sugestão), execucao (pede uma ação real: comprar, enviar…), autorizacao (autoriza algo), hipotetica (suposição ou hipótese), conversa (conversa social ou estado passageiro).`;
  const formatoIntencao = {
    type: "object",
    properties: { intencao: { type: "string", enum: INTENCOES } },
    required: ["intencao"],
  };
  const intencoes = [];
  for (const c of CASOS) {
    const r = await chat(
      [
        { role: "system", content: instrucao },
        { role: "user", content: c.texto },
      ],
      formatoIntencao,
    );
    let doModelo = "invalido";
    try {
      doModelo = (JSON.parse(r.texto) as { intencao: string }).intencao;
    } catch {}
    const doJardis = analisarIntencao(c.texto).principal;
    intencoes.push({
      id: c.id,
      esperado: c.intencao,
      doModelo,
      modeloCerto: c.intencao.includes(doModelo),
      doJardis,
      jardisCerto: c.intencao.includes(doJardis),
      ms: r.medida.ms,
    });
  }
  resultado.intencao = intencoes;

  // (3) Extração estruturada com os contratos reais do Jardis (extrator-ollama.ts).
  const { extratorOllama } =
    await import("@/features/motores/lib/extrator-ollama");
  const extracoes = [];
  for (const e of EXTRACAO) {
    const t0 = Date.now();
    let propostas: Array<Record<string, unknown>> = [];
    let erro: string | undefined;
    try {
      propostas = (e.contrato === "fornecimento"
        ? await extratorOllama.extrair(e.texto, AbortSignal.timeout(90_000))
        : await extratorOllama.extrairServicos!(
            e.texto,
            AbortSignal.timeout(90_000),
          )) as unknown as Array<Record<string, unknown>>;
    } catch (x) {
      erro = String(x);
    }
    const p = propostas[0] ?? {};
    const campos = Object.entries(e.esperado).map(([k, v]) => ({
      campo: k,
      esperado: v,
      obtido: p[k] ?? null,
      certo: campoCerto(v, p[k]),
    }));
    // Invenção: campo preenchido que não estava no esperado (e não é nulo).
    const inventados = Object.entries(p)
      .filter(
        ([k, v]) => v !== null && !(k in e.esperado) && k !== "periodicidade",
      )
      .map(([k, v]) => `${k}=${JSON.stringify(v)}`);
    extracoes.push({
      id: e.id,
      contrato: e.contrato,
      ms: Date.now() - t0,
      propostas: propostas.length,
      certos: campos.filter((c) => c.certo).length,
      total: campos.length,
      campos,
      inventados,
      erro,
    });
  }
  resultado.extracao = extracoes;
  resultado.recursosFinais = {
    vramMiB: vramMiB(),
    ramRunnerMiB: rssMiB(pidRunner()),
  };
  writeFileSync(saida, JSON.stringify(resultado, null, 2));
  const soma = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  console.log(
    `${modelo}: intenção modelo ${intencoes.filter((i) => i.modeloCerto).length}/${intencoes.length}, Jardis ${intencoes.filter((i) => i.jardisCerto).length}/${intencoes.length}; extração ${soma(extracoes.map((e) => e.certos))}/${soma(extracoes.map((e) => e.total))}`,
  );
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
