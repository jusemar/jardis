// Ponta a ponta da Etapa 12.1 (navegador real, modelo local REAL, pesquisa REAL na web pública, só leitura),
// SEMPRE no jardis_testes com usuários fictícios. Nenhum contato com fornecedores, nenhuma cotação ou compra.
// Pré-requisitos: usuários de testes/e2e/preparar-usuarios.ts; app em JARDIS_E2E_BASE com
// DATABASE_URL=DATABASE_URL_TESTES (o executor de agentes roda no mesmo processo).
// Uso: JARDIS_E2E_SENHA=... [JARDIS_E2E_RELATORIO=arquivo.json] npx tsx testes/e2e/agentes.e2e.ts <chrome-headless-shell>
import { writeFileSync } from "node:fs";

import { config } from "dotenv";
import { eq, sql } from "drizzle-orm";
import { type Browser, chromium, type Page } from "playwright-core";

import { criarBanco } from "@/db/connection";
import { tarefaEventos, tarefas } from "@/db/schema";

config({ path: ".env.local", quiet: true });
const BASE = process.env.JARDIS_E2E_BASE ?? "http://localhost:5721";
const SENHA = process.env.JARDIS_E2E_SENHA ?? "";
const URL_ADMIN = process.env.DATABASE_URL_MIGRACOES_TESTES ?? "";
if (!URL_ADMIN.includes("/jardis_testes"))
  throw new Error("Só no banco jardis_testes.");
const admin = criarBanco(URL_ADMIN);
const resultados: string[] = [];
const registrar = (nome: string, ok: boolean, detalhe = "") =>
  resultados.push(
    `${ok ? "PASS" : "FAIL"} ${nome}${detalhe ? ` — ${detalhe.replace(/\s+/g, " ").slice(0, 300)}` : ""}`,
  );

const SEM_REGISTRO = /não encontrei (nenhum )?registro/i;

async function abrir(navegador: Browser, email: string) {
  const ctx = await navegador.newContext({
    viewport: { width: 1366, height: 860 },
  });
  const p = await ctx.newPage();
  const erros: string[] = [];
  p.on("pageerror", (e) => erros.push(String(e)));
  await p.goto(`${BASE}/admin/entrar`);
  await p.fill("#email", email);
  await p.fill("#senha", SENHA);
  await p.click("button[type=submit]");
  await p.waitForURL(`${BASE}/admin`);
  await p.goto(`${BASE}/admin/conversas`);
  await p.waitForFunction(
    () =>
      document
        .querySelector("[data-servico=Motor]")
        ?.getAttribute("data-estado") === "disponível",
    null,
    { timeout: 30_000 },
  );
  return { p, ctx, erros };
}

const envios: number[] = [];
async function enviar(p: Page, texto: string) {
  const agora = Date.now();
  while (envios.length && agora - envios[0]! > 61_000) envios.shift();
  if (envios.length >= 18)
    await p.waitForTimeout(61_000 - (agora - envios[0]!));
  envios.push(Date.now());
  const antes = await p.locator("article[data-papel=assistente]").count();
  const t0 = Date.now();
  await p.fill("textarea[aria-label='Mensagem para o Jardis']", texto);
  await p.keyboard.press("Enter");
  await p.waitForFunction(
    (n) =>
      document.querySelectorAll("article[data-papel=assistente]").length > n,
    antes,
    { timeout: 150_000 },
  );
  await p.waitForTimeout(400);
  const ultima = p.locator("article[data-papel=assistente]").last();
  return {
    texto: (await ultima.innerText()).trim(),
    tarefa: await ultima
      .locator("a[data-tarefa]")
      .getAttribute("data-tarefa")
      .catch(() => null),
    ms: Date.now() - t0,
  };
}

async function novaConversa(p: Page) {
  await p
    .getByRole("button", { name: /Nova conversa/ })
    .first()
    .click();
  await p.waitForFunction(
    () => !document.querySelector("article[data-papel=assistente]"),
    null,
    { timeout: 10_000 },
  );
  await p.waitForTimeout(200);
}

async function lerTarefa(id: string) {
  const [t] = await admin.db.select().from(tarefas).where(eq(tarefas.id, id));
  return t;
}

async function main(exe: string) {
  const nav = await chromium.launch({ executablePath: exe });
  const relatorio: Record<string, unknown> = {};
  try {
    const { p, erros } = await abrir(nav, "proprietario.teste@exemplo.invalid");

    // --- Correção residual da Etapa 11: consulta empresarial sem registro (repetições) -------------
    const semRegistro = [
      "Que dia é a reunião de diretoria da Jaaa?",
      "Qual é o horário de atendimento da Vincis?",
      "Quem é o contador responsável da Netviu?",
      "Qual o prazo de entrega do fornecedor de embalagens da Nooo?",
    ];
    let acertos = 0;
    const detalhes: string[] = [];
    for (let rodada = 0; rodada < 2; rodada++)
      for (const pergunta of semRegistro) {
        await novaConversa(p);
        const r = await enviar(p, pergunta);
        const ok =
          SEM_REGISTRO.test(r.texto) &&
          !/\d{1,2}h\b|segunda|terça|quarta|quinta|sexta/i.test(r.texto);
        if (ok) acertos++;
        else detalhes.push(`${pergunta} → ${r.texto.slice(0, 120)}`);
      }
    registrar(
      "correção residual: 8 consultas empresariais sem registro respondidas pelo código (2 rodadas × 4)",
      acertos === 8,
      `${acertos}/8 ${detalhes.join(" | ")}`,
    );
    await novaConversa(p);
    const conselho = await enviar(
      p,
      "Como posso organizar melhor as compras da Nooo?",
    );
    registrar(
      "correção residual não bloqueia conselho/conversa empresarial",
      !SEM_REGISTRO.test(conselho.texto) && conselho.texto.length > 80,
      `${conselho.ms} ms: ${conselho.texto.slice(0, 160)}`,
    );

    // --- Informação não vira tarefa ------------------------------------------------------------------
    await novaConversa(p);
    const info = await enviar(
      p,
      "A Distribuidora Aurora Fictícia é fornecedora de pneus da Nooo.",
    );
    registrar(
      "informação sobre fornecedor não cria tarefa",
      !info.tarefa && !/Criei a tarefa/.test(info.texto),
      info.texto.slice(0, 160),
    );

    // --- Fluxo de aceitação: pedido → tarefa real → pesquisa real → resultado com fontes ----------------
    await novaConversa(p);
    const pedido = await enviar(
      p,
      "Jardis, pesquise fornecedores de kits de transmissão para motocicletas Honda CG 160.",
    );
    registrar(
      "pedido de pesquisa: resposta do código distingue tarefa de resposta, com link",
      /Criei a tarefa/.test(pedido.texto) &&
        !!pedido.tarefa &&
        /nenhum contato com fornecedores/.test(pedido.texto),
      `${pedido.ms} ms: ${pedido.texto.slice(0, 200)}`,
    );
    const id = pedido.tarefa!;
    const criada = await lerTarefa(id);
    registrar(
      "tarefa real registrada no PostgreSQL (Nooo, agente de pesquisa, entrada validada)",
      !!criada &&
        criada.agente === "pesquisa-fornecedores" &&
        (criada.parametros as { entrada: { produto: string } }).entrada
          .produto === "kits de transmissão para motocicletas Honda CG 160",
      JSON.stringify(criada?.parametros),
    );
    const dup = await enviar(
      p,
      "Jardis, pesquise fornecedores de kits de transmissão para motocicletas Honda CG 160.",
    );
    registrar(
      "pedido repetido não duplica a tarefa",
      /já está em andamento/.test(dup.texto) && dup.tarefa === id,
      dup.texto.slice(0, 140),
    );

    // Segunda tarefa (fica pendente na fila: uma por vez) e é cancelada pela interface.
    const outra = await enviar(
      p,
      "Procure distribuidores de retrovisor para Honda Biz 125",
    );
    const idOutra = outra.tarefa;
    const aba = await p.context().newPage();
    if (idOutra) {
      await aba.goto(`${BASE}/admin/tarefas/${idOutra}`);
      const botao = aba.getByRole("button", { name: "Cancelar tarefa" });
      if (await botao.count()) await botao.click();
      await aba.waitForTimeout(1500);
    }
    const cancelada = idOutra ? await lerTarefa(idOutra) : undefined;
    registrar(
      "cancelamento pela interface: tarefa cancelada, nunca concluída",
      cancelada?.estado === "cancelada" ||
        (cancelada?.cancelamentoSolicitado === true &&
          cancelada.estado !== "concluida"),
      `${cancelada?.estado} cancelamento=${cancelada?.cancelamentoSolicitado}`,
    );

    // Acompanhamento: estados e etapas reais enquanto executa.
    await aba.goto(`${BASE}/admin/tarefas/${id}`);
    const vistos = new Set<string>();
    const progresso: string[] = [];
    const t0 = Date.now();
    let t = await lerTarefa(id);
    while (
      t &&
      !["concluida", "falhou", "cancelada"].includes(t.estado) &&
      Date.now() - t0 < 420_000
    ) {
      vistos.add(t.estado);
      const marca = `${t.estado}:${t.etapasConcluidas}/${t.etapasPrevistas}:${t.etapaAtual ?? ""}`;
      if (progresso.at(-1) !== marca) progresso.push(marca);
      await new Promise((r) => setTimeout(r, 1500));
      t = await lerTarefa(id);
    }
    const duracao = Date.now() - t0;
    registrar(
      "execução acompanhada: estados e etapas reais (sem progresso simulado)",
      vistos.has("execucao") && progresso.length >= 3,
      progresso.join(" → "),
    );
    registrar(
      "pesquisa terminou como concluída",
      t?.estado === "concluida",
      `${t?.estado} ${t?.erro ?? ""} em ${Math.round(duracao / 1000)} s`,
    );
    const res = t?.resultado as {
      resumo: string;
      dados: {
        ferramenta: string;
        consultas: string[];
        fornecedores: Array<{
          nome: string;
          site: string;
          vendeOProduto: string;
          precosPublicados: Array<{
            valor: string;
            condicao: string;
            fonte: string;
          }>;
          contatos: { emails: unknown[]; telefones: unknown[] };
          naoEncontrado: string[];
          conteudoSuspeito: boolean;
        }>;
        marketplaces: Array<{ url: string }>;
        avisos: string[];
      };
      fontes: Array<{ url: string; situacao: string; consultadaEm: string }>;
    } | null;
    relatorio.pesquisa = {
      id,
      duracaoS: Math.round(duracao / 1000),
      modelo: t?.modelo,
      resumo: res?.resumo,
      dados: res?.dados,
      fontes: res?.fontes,
    };
    const lidas =
      res?.fontes.filter(
        (f) => f.situacao === "lida" || f.situacao === "suspeita",
      ) ?? [];
    registrar(
      "resultado com fontes reais verificáveis (URLs http(s), data de consulta) e ferramenta real",
      lidas.length > 0 &&
        res!.fontes.every(
          (f) => /^https?:\/\//.test(f.url) && !!f.consultadaEm,
        ) &&
        /openjarvis/.test(res!.dados.ferramenta),
      `${lidas.length} lidas de ${res?.fontes.length ?? 0}; ferramenta ${res?.dados.ferramenta}`,
    );
    const fornecedores = res?.dados.fornecedores ?? [];
    registrar(
      "cada informação tem fonte e condição; o que faltou é listado; preço ≠ cotação",
      fornecedores.every(
        (f) =>
          f.precosPublicados.every(
            (x) =>
              !!x.fonte &&
              ["verificado_na_pagina", "trecho_do_buscador"].includes(
                x.condicao,
              ),
          ) && Array.isArray(f.naoEncontrado),
      ) &&
        // Entrega profissional (ficha 1.0.0): lista organizada na resposta principal.
        !!res &&
        (/\| Fornecedor \| Tipo \| Cidade \| Telefone \| WhatsApp \| Site \|/.test(
          res.resumo,
        ) ||
          /Nenhum fornecedor foi confirmado/.test(res.resumo)),
      fornecedores
        .map(
          (f) =>
            `${f.nome} (${f.site}) preços=${f.precosPublicados.map((x) => x.valor).join("/") || "—"}`,
        )
        .join(" | "),
    );
    const evs = await admin.db
      .select()
      .from(tarefaEventos)
      .where(eq(tarefaEventos.tarefaId, id));
    registrar(
      "histórico de execução persistido (buscas, páginas, etapas)",
      ["busca", "etapa_fim", "concluida"].every((tipo) =>
        evs.some((e) => e.tipo === tipo),
      ),
      `${evs.length} eventos: ${[...new Set(evs.map((e) => e.tipo))].join(", ")}`,
    );
    registrar(
      "modelo usado registrado na tarefa",
      !fornecedores.length || t?.modelo === "qwen3.5:2b",
      String(t?.modelo),
    );

    // Página da tarefa mostra resultado, fontes e histórico (dados do servidor).
    await aba.reload();
    const corpo = await aba.locator("main, body").first().innerText();
    registrar(
      "página da tarefa: estado, resultado, fontes e histórico",
      /Concluída/.test(corpo) &&
        /Fontes consultadas/.test(corpo) &&
        /Histórico de execução/.test(corpo),
      corpo.slice(0, 160),
    );

    // Colaboração só quando pedida: este pedido NÃO pediu comparação/análise comercial.
    await new Promise((r) => setTimeout(r, 3000));
    const filhas = await admin.db
      .select()
      .from(tarefas)
      .where(eq(tarefas.tarefaPaiId, id));
    relatorio.analise = filhas.map((f) => f.agente);
    registrar(
      "sem pedido de análise, a Análise Comercial NÃO é acionada",
      filhas.length === 0,
      filhas.map((f) => f.agente).join(", ") || "nenhuma tarefa filha",
    );
    await p
      .waitForFunction(
        (n) =>
          document.querySelectorAll(
            "article[data-papel=assistente] a[data-tarefa]",
          ).length >= n,
        4,
        { timeout: 40_000 },
      )
      .catch(() => undefined);
    const avisos = await p
      .locator("article[data-papel=assistente]")
      .allInnerTexts();
    registrar(
      "conversa recebeu o aviso de conclusão (atualização automática, sem recarregar)",
      avisos.some((a) => /^Pesquisa de fornecedores de/.test(a.trim())),
      avisos
        .slice(-2)
        .map((a) => a.slice(0, 160))
        .join(" || "),
    );

    // Painéis.
    await aba.goto(`${BASE}/admin/agentes`);
    const ag = await aba.locator("body").innerText();
    registrar(
      "página Agentes: os dois agentes reais, estado e modelo",
      /Pesquisa de Fornecedores/.test(ag) &&
        /Análise Comercial/.test(ag) &&
        /qwen3\.5:2b/.test(ag),
    );
    await aba.goto(`${BASE}/admin/agentes/pesquisa-fornecedores`);
    const ficha = await aba.locator("body").innerText();
    registrar(
      "ficha profissional do pesquisador (identidade, metodologia, critérios, experiência)",
      /Especialista em Sourcing/.test(ficha) &&
        /Metodologia/.test(ficha) &&
        /Critérios de qualidade/.test(ficha) &&
        /Experiência profissional/.test(ficha),
      ficha.slice(0, 160),
    );
    await aba.goto(`${BASE}/admin/tarefas`);
    const lista = await aba.locator("body").innerText();
    registrar(
      "página Tarefas lista as tarefas com estado",
      /Pesquisar fornecedores de kits de transmissão/.test(lista) &&
        /Cancelada/.test(lista),
    );
    registrar(
      "sem erros de JavaScript no navegador",
      erros.length === 0,
      erros.join(" | "),
    );

    // Segurança: outro usuário não vê a tarefa do proprietário.
    const restrito = await abrir(nav, "restrito.teste@exemplo.invalid");
    const r = await restrito.p.goto(`${BASE}/admin/tarefas/${id}`);
    const api = await restrito.p.request.get(`${BASE}/api/tarefas/${id}`);
    registrar(
      "usuário restrito não vê a tarefa do proprietário (página e API)",
      r?.status() === 404 && api.status() === 404,
      `${r?.status()} / ${api.status()}`,
    );
    const vistas = await admin.db.execute(
      sql`select count(*)::int as n from tarefas where solicitante_id <> (select id from "user" where email = 'proprietario.teste@exemplo.invalid')`,
    );
    relatorio.tarefasDeOutros = vistas.rows[0];
  } finally {
    await nav.close();
    if (process.env.JARDIS_E2E_RELATORIO)
      writeFileSync(
        process.env.JARDIS_E2E_RELATORIO,
        JSON.stringify(relatorio, null, 2),
      );
    await admin.pool.end();
  }
  console.log(resultados.join("\n"));
  const falhas = resultados.filter((r) => r.startsWith("FAIL")).length;
  console.log(`\n${resultados.length - falhas}/${resultados.length} PASS`);
  process.exit(falhas ? 1 : 0);
}

main(process.argv[2] ?? "").catch((e) => {
  console.error(e);
  process.exit(1);
});
