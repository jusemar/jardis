// Teste ponta a ponta (navegador real) da seção Conversas, SEMPRE contra o banco jardis_testes.
// Pré-requisitos: app em JARDIS_E2E_BASE (padrão http://localhost:5721) com DATABASE_URL=DATABASE_URL_TESTES,
// executor OpenJarvis do Jardis ativo e proprietário fictício "proprietario.teste@exemplo.invalid".
// Uso: JARDIS_E2E_SENHA=... npx tsx testes/e2e/conversas.e2e.ts <chrome-headless-shell>
// Sem a flag de reprodução automática: o áudio só toca se o desbloqueio por gesto funcionar.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";

import { config } from "dotenv";
import { eq } from "drizzle-orm";
import { type Browser, chromium, type Page } from "playwright-core";

import { criarBanco } from "@/db/connection";
import {
  contextos,
  perfisPlataforma,
  registrosAuditoria,
  user,
  vinculosContexto,
} from "@/db/schema";
import { criarAuth } from "@/features/autenticacao/lib/criar-auth";

config({ path: ".env.local", quiet: true });
const BASE = process.env.JARDIS_E2E_BASE ?? "http://localhost:5721";
const EMAIL = "proprietario.teste@exemplo.invalid";
const SENHA = process.env.JARDIS_E2E_SENHA ?? "";
const CAPTURAS = process.env.JARDIS_E2E_CAPTURAS ?? "";
const resultados: string[] = [];
const tempos: Record<string, number[]> = {};
const admin = criarBanco(process.env.DATABASE_URL_MIGRACOES_TESTES!);

const registrar = (nome: string, ok: boolean, detalhe = "") =>
  resultados.push(
    `${ok ? "PASS" : "FAIL"} ${nome}${detalhe ? ` — ${detalhe}` : ""}`,
  );
const medir = (nome: string, ms: number) => (tempos[nome] ??= []).push(ms);
const fixture = (n: string) => resolve(`testes/e2e/fixtures/${n}.wav`);

async function abrir(
  navegador: Browser,
  opcoes: { email?: string; senha?: string; celular?: boolean } = {},
) {
  const ctx = await navegador.newContext({
    viewport: opcoes.celular
      ? { width: 390, height: 844 }
      : { width: 1366, height: 860 },
    isMobile: opcoes.celular,
    hasTouch: opcoes.celular,
    permissions: ["microphone"],
  });
  // Marca, no navegador, quando a fala do usuário termina (VAD) e quando o áudio do Jardis começa.
  await ctx.addInitScript(() => {
    const w = window as unknown as {
      __eventos: Array<{ tipo: string; t: number }>;
    };
    w.__eventos = [];
    for (const tipo of ["jardis:fim-da-fala", "jardis:audio-inicio"])
      window.addEventListener(tipo, (e) =>
        w.__eventos.push({ tipo, t: (e as CustomEvent).detail.t }),
      );
  });
  const p = await ctx.newPage();
  const erros: string[] = [];
  p.on("pageerror", (e) => erros.push(String(e)));
  await p.goto(`${BASE}/admin/entrar`);
  await p.fill("#email", opcoes.email ?? EMAIL);
  await p.fill("#senha", opcoes.senha ?? SENHA);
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

const estado = (p: Page) =>
  p.locator("[role=status][data-estado]").getAttribute("data-estado");
const esperarEstado = (p: Page, valor: string, timeout = 60_000) =>
  p.waitForFunction(
    (v) =>
      document
        .querySelector("[role=status][data-estado]")
        ?.getAttribute("data-estado") === v,
    valor,
    { timeout },
  );
const eventos = (p: Page, tipo: string) =>
  p.evaluate(
    (t) =>
      (
        window as unknown as { __eventos: Array<{ tipo: string; t: number }> }
      ).__eventos
        .filter((e) => e.tipo === t)
        .map((e) => e.t),
    tipo,
  );
const ultimaResposta = (p: Page) =>
  p.locator("article[data-papel=assistente]").last();

async function escolherContexto(p: Page, nome: string) {
  await p.click("[aria-label='Contexto da conversa']");
  await p.getByRole("option", { name: new RegExp(`^${nome}`) }).click();
}

async function enviarTexto(p: Page, texto: string) {
  const antes = await p.locator("article[data-papel=assistente]").count();
  const t0 = Date.now();
  await p.fill("textarea[aria-label='Mensagem para o Jardis']", texto);
  await p.keyboard.press("Enter");
  // Resposta progressiva: a bolha parcial aparece com texto antes da mensagem final.
  const parcial = await p
    .waitForFunction(
      () =>
        (
          document.querySelector("article[data-papel=parcial]")?.textContent ??
          ""
        ).replace("…", "").length > 3,
      null,
      { timeout: 60_000 },
    )
    .then(() => Date.now() - t0)
    .catch(() => null);
  await p.waitForFunction(
    (n) =>
      document.querySelectorAll("article[data-papel=assistente]").length > n,
    antes,
    { timeout: 150_000 },
  );
  return {
    parcialMs: parcial,
    totalMs: Date.now() - t0,
    html: await ultimaResposta(p).innerHTML(),
    texto: (await ultimaResposta(p).innerText()).trim(),
    estado: await ultimaResposta(p).getAttribute("data-estado"),
  };
}

/** Um turno de voz com detecção automática do fim da fala. Devolve os tempos. */
async function turnoDeVoz(p: Page) {
  const audiosAntes = (await eventos(p, "jardis:audio-inicio")).length;
  const fimAntes = (await eventos(p, "jardis:fim-da-fala")).length;
  await p.click("button[aria-label='Falar com o Jardis']");
  await p.waitForFunction(
    (n) =>
      (
        window as unknown as { __eventos: Array<{ tipo: string }> }
      ).__eventos.filter((e) => e.tipo === "jardis:fim-da-fala").length > n,
    fimAntes,
    { timeout: 20_000 },
  );
  await p.waitForFunction(
    (n) =>
      (
        window as unknown as { __eventos: Array<{ tipo: string }> }
      ).__eventos.filter((e) => e.tipo === "jardis:audio-inicio").length > n,
    audiosAntes,
    { timeout: 120_000 },
  );
  const fim = (await eventos(p, "jardis:fim-da-fala"))[fimAntes];
  const audio = (await eventos(p, "jardis:audio-inicio"))[audiosAntes];
  return { decisaoAteAudioMs: audio - fim };
}

const SILENCIO_FINAL_MS = 2000; // padrão "Pausado" (2 s) do usuário novo

async function cenarioVoz(
  navegador: Browser,
  nome: string,
  rotulo: string,
  repeticoes: number,
) {
  const { p, erros } = await abrir(navegador);
  await escolherContexto(p, "Pessoal");
  for (let i = 0; i < repeticoes; i++) {
    const r = await turnoDeVoz(p);
    medir(
      `voz ${rotulo}: fim real da fala → início do áudio`,
      r.decisaoAteAudioMs + SILENCIO_FINAL_MS,
    );
    await esperarEstado(p, "respondendo", 30_000);
    if (i === 0) {
      const usuario = (
        await p.locator("article[data-papel=usuario]").last().innerText()
      ).trim();
      registrar(
        `voz ${rotulo}: transcrição PT-BR`,
        usuario.length > 5,
        usuario.slice(0, 70),
      );
      if (CAPTURAS)
        await p.screenshot({
          path: `${CAPTURAS}/voz-${rotulo}-respondendo.png`,
        });
    }
    await esperarEstado(p, "disponivel", 120_000);
  }
  registrar(
    `voz ${rotulo}: resposta automática por áudio (${repeticoes}×) e fim natural`,
    true,
  );
  const resposta = (await ultimaResposta(p).innerText()).trim();
  registrar(
    `voz ${rotulo}: resposta curta para a fala`,
    resposta.length < 600,
    `${resposta.length} car.`,
  );
  registrar(
    `voz ${rotulo}: sem erros de JavaScript`,
    erros.length === 0,
    erros.slice(0, 2).join(" | "),
  );
  await p.context().close();
}

function navegadorCom(exe: string, wav: string) {
  return chromium.launch({
    executablePath: exe,
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      `--use-file-for-fake-audio-capture=${wav}`,
    ],
  });
}

async function main(exe: string) {
  // ---------- Voz: curta, média e longa (fim da fala detectado sozinho) ----------
  for (const [n, rotulo, rep] of [
    ["voz-curta", "curta", 3],
    ["voz-media", "média", 3],
    ["voz-longa", "longa", 2],
  ] as const) {
    const nav = await navegadorCom(exe, fixture(n));
    try {
      await cenarioVoz(nav, n, rotulo, rep);
    } finally {
      await nav.close();
    }
  }

  // ---------- Silêncio: não processa, não dá erro ----------
  {
    const nav = await navegadorCom(exe, fixture("silencio-ruido"));
    const { p } = await abrir(nav);
    const transcricoesAntes = await admin.db.$count(
      registrosAuditoria,
      eq(registrosAuditoria.acao, "voz.transcricao"),
    );
    await p.click("button[aria-label='Falar com o Jardis']");
    await esperarEstado(p, "disponivel", 15_000);
    const detalhe = await p.locator("[role=status]").innerText();
    const transcricoesDepois = await admin.db.$count(
      registrosAuditoria,
      eq(registrosAuditoria.acao, "voz.transcricao"),
    );
    registrar(
      "silêncio: volta a 'Disponível' sem erro",
      (await estado(p)) === "disponivel" && /Nenhuma fala/.test(detalhe),
      detalhe.replace(/\s+/g, " "),
    );
    registrar(
      "silêncio: nada enviado para transcrição",
      transcricoesDepois === transcricoesAntes,
    );
    await p.click("button[aria-label='Falar com o Jardis']");
    await p.waitForTimeout(1200);
    await p.click("button[aria-label='Parar e enviar áudio']");
    await esperarEstado(p, "disponivel", 5000);
    registrar(
      "silêncio: parar manualmente sem ter falado não gera erro",
      (await estado(p)) === "disponivel",
    );
    await p.click("button[aria-label='Falar com o Jardis']");
    await p.waitForTimeout(800);
    await p.keyboard.press("Escape");
    await esperarEstado(p, "disponivel", 5000);
    registrar("cancelamento manual da escuta (Esc)", true);
    await nav.close();
  }

  // ---------- Texto, Markdown, Ouvir, interrupções, recuperação, histórico ----------
  const nav = await navegadorCom(exe, fixture("voz-media"));
  const colaborador = await criarColaborador();
  try {
    const { p, erros } = await abrir(nav);
    await escolherContexto(p, "Nooo");
    for (const [rotulo, pergunta] of [
      ["curta", "Responda em uma frase: qual é a capital do Brasil?"],
      [
        "média",
        "Liste três dicas para organizar a semana, usando negrito no título de cada dica.",
      ],
      ["longa", "Explique em quatro parágrafos como funciona a fotossíntese."],
    ] as const) {
      const r = await enviarTexto(p, pergunta);
      if (r.parcialMs !== null)
        medir(`texto ${rotulo}: primeiro texto visível`, r.parcialMs);
      medir(`texto ${rotulo}: resposta completa`, r.totalMs);
      registrar(
        `texto ${rotulo}: resposta real, progressiva e gravada`,
        r.estado === "concluida" && r.parcialMs !== null,
        `1º texto ${r.parcialMs} ms · total ${r.totalMs} ms`,
      );
      if (rotulo === "média") {
        // O modelo nem sempre usa negrito; a renderização em si é coberta em testes/unidade/voz.testes.ts.
        const usouNegrito = /<strong/.test(r.html);
        registrar(
          "Markdown: nenhum asterisco literal na tela",
          !/\*\*/.test(r.texto),
          usouNegrito
            ? "negrito renderizado"
            : "o modelo não usou negrito nesta resposta",
        );
      }
    }
    registrar(
      "texto sem 'Ouvir respostas': nenhum áudio automático",
      (await eventos(p, "jardis:audio-inicio")).length === 0,
    );
    if (CAPTURAS)
      await p.screenshot({ path: `${CAPTURAS}/texto-markdown.png` });

    // Ouvir (resposta longa já gravada), 3 vezes, com interrupção.
    for (let i = 0; i < 3; i++) {
      const antes = (await eventos(p, "jardis:audio-inicio")).length;
      const t0 = await p.evaluate(() => performance.now());
      await p
        .locator("article[data-papel=assistente][data-estado=concluida]")
        .last()
        .getByRole("button", { name: "Ouvir resposta" })
        .click();
      await p.waitForFunction(
        (n) =>
          (
            window as unknown as { __eventos: Array<{ tipo: string }> }
          ).__eventos.filter((e) => e.tipo === "jardis:audio-inicio").length >
          n,
        antes,
        { timeout: 60_000 },
      );
      medir(
        "Ouvir (resposta longa): clique → início do áudio",
        (await eventos(p, "jardis:audio-inicio"))[antes] - t0,
      );
      await p.waitForTimeout(1500);
      await p.click("button[aria-label='Interromper']");
      await esperarEstado(p, "interrompido", 5000);
    }
    registrar("Ouvir + interrupção imediata durante a fala (3×)", true);
    const depois = (await eventos(p, "jardis:audio-inicio")).length;
    await p.waitForTimeout(4000);
    registrar(
      "após interromper, segmentos pendentes não tocam",
      (await eventos(p, "jardis:audio-inicio")).length === depois &&
        (await estado(p)) !== "respondendo",
    );

    // "Ouvir respostas de texto" ligado: resposta falada automaticamente.
    await p.check("text=Ouvir respostas de texto");
    const antesAuto = (await eventos(p, "jardis:audio-inicio")).length;
    await p.fill(
      "textarea[aria-label='Mensagem para o Jardis']",
      "Diga em uma frase o que você pode fazer por mim.",
    );
    await p.keyboard.press("Enter");
    await p.waitForFunction(
      (n) =>
        (
          window as unknown as { __eventos: Array<{ tipo: string }> }
        ).__eventos.filter((e) => e.tipo === "jardis:audio-inicio").length > n,
      antesAuto,
      { timeout: 60_000 },
    );
    registrar("'Ouvir respostas de texto' ligado: fala automática", true);
    await esperarEstado(p, "disponivel", 60_000);

    // Interrupção DURANTE o processamento (antes de começar a falar).
    await p.fill(
      "textarea[aria-label='Mensagem para o Jardis']",
      "Explique em detalhes, em cinco parágrafos, a história da escrita.",
    );
    await p.keyboard.press("Enter");
    await esperarEstado(p, "processando", 5000);
    await p.click("button[aria-label='Interromper']");
    await esperarEstado(p, "interrompido", 5000);
    await p.waitForTimeout(3000);
    registrar(
      "interrupção durante o processamento",
      (await estado(p)) !== "respondendo",
    );
    await p.uncheck("text=Ouvir respostas de texto");

    // Falar por cima: começar a falar enquanto o Jardis responde.
    await p
      .locator("article[data-papel=assistente][data-estado=concluida]")
      .last()
      .getByRole("button", { name: "Ouvir resposta" })
      .click();
    await esperarEstado(p, "respondendo", 60_000);
    await p.click("button[aria-label='Falar com o Jardis']");
    await esperarEstado(p, "escutando", 3000);
    registrar("falar por cima interrompe a fala e passa a escutar", true);
    await p.keyboard.press("Escape");
    await esperarEstado(p, "disponivel", 5000);

    // Histórico: recarregar, abrir conversa antiga e ouvir.
    const total = await p.locator("article[data-papel]").count();
    await p.reload();
    await escolherContexto(p, "Nooo");
    await p
      .getByRole("navigation", { name: "Conversas anteriores" })
      .getByRole("button")
      .first()
      .click();
    await p.waitForFunction(
      (n) => document.querySelectorAll("article[data-papel]").length >= n,
      total,
      { timeout: 15_000 },
    );
    registrar(
      "histórico recuperado após recarregar",
      (await p.locator("article[data-papel]").count()) === total,
      `${total} mensagens`,
    );
    const antesHist = (await eventos(p, "jardis:audio-inicio")).length;
    await p
      .locator("article[data-papel=assistente]")
      .first()
      .getByRole("button", { name: "Ouvir resposta" })
      .click();
    await p.waitForFunction(
      (n) =>
        (
          window as unknown as { __eventos: Array<{ tipo: string }> }
        ).__eventos.filter((e) => e.tipo === "jardis:audio-inicio").length > n,
      antesHist,
      { timeout: 60_000 },
    );
    registrar("Ouvir em mensagem antiga do histórico", true);
    await p.keyboard.press("Escape");

    // Isolamento: conversas da Nooo não aparecem na Netviu.
    await escolherContexto(p, "Netviu");
    await p.waitForTimeout(800);
    registrar(
      "isolamento: conversas da Nooo não aparecem na Netviu",
      !/capital do Brasil/.test(
        await p
          .getByRole("navigation", { name: "Conversas anteriores" })
          .innerText(),
      ),
    );

    // Motor indisponível e recuperação.
    execFileSync("scripts/jardis-executor.sh", ["parar"], { stdio: "ignore" });
    const falha = await enviarTexto(p, "Teste com o motor desligado.");
    registrar(
      "motor indisponível → erro claro e gravado",
      falha.estado === "erro" && /indispon/i.test(falha.texto),
      falha.texto.slice(0, 80),
    );
    registrar("estado 'Erro' exibido", (await estado(p)) === "erro");
    execFileSync("scripts/jardis-executor.sh", ["subir"], { stdio: "ignore" });
    const volta = await enviarTexto(
      p,
      "O motor voltou? Responda em uma frase.",
    );
    registrar("recuperação após religar o motor", volta.estado === "concluida");
    registrar(
      "sem erros de JavaScript (sessão de texto)",
      erros.length === 0,
      erros.slice(0, 2).join(" | "),
    );

    // Colaborador da Nooo: só o autorizado (celular).
    const c = await abrir(nav, {
      email: colaborador.email,
      senha: colaborador.senha,
      celular: true,
    });
    await c.p.click("[aria-label='Contexto da conversa']");
    const opcoes = await c.p.getByRole("option").allInnerTexts();
    await c.p.keyboard.press("Escape");
    registrar(
      "colaborador vê só o contexto Nooo",
      opcoes.length === 1 && opcoes[0].startsWith("Nooo"),
      opcoes.join(", "),
    );
    const idDoProprietario = await p
      .locator("article[data-papel=assistente]")
      .last()
      .getAttribute("data-id");
    registrar(
      "colaborador pedindo voz da Netviu → 403",
      (
        await c.p.request.get(
          `${BASE}/api/voz/mensagens/${randomUUID()}?contexto=netviu`,
        )
      ).status() === 403,
    );
    registrar(
      "colaborador pedindo mensagem de outro usuário → 404",
      (
        await c.p.request.get(
          `${BASE}/api/voz/mensagens/${idDoProprietario}?contexto=nooo`,
        )
      ).status() === 404,
    );
    const rFluxo = await c.p.request.post(`${BASE}/api/conversas/fluxo`, {
      data: {
        contexto: "netviu",
        conversaId: null,
        texto: "oi",
        origem: "texto",
        falar: false,
      },
    });
    registrar(
      "colaborador enviando mensagem para a Netviu → recusado",
      rFluxo.status() === 400 && /Acesso negado/.test(await rFluxo.text()),
    );
    // Contrato dos eventos de áudio (2026-12-06): "inicio" traz `fluxo`; cada "audio" traz `texto` (o trecho
    // sintetizado) e o mesmo `fluxo`, em ordem; campos antigos (indice, wav) preservados.
    const rVoz = await c.p.request.post(`${BASE}/api/conversas/fluxo`, {
      data: {
        contexto: "nooo",
        conversaId: null,
        texto: "Diga em duas frases curtas por que beber água é importante.",
        origem: "voz",
        falar: true,
      },
      timeout: 120_000,
    });
    const evVoz = (await rVoz.text())
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l) as Record<string, unknown>);
    const ini = evVoz.find((e) => e.tipo === "inicio");
    const auds = evVoz.filter((e) => e.tipo === "audio");
    registrar(
      "eventos de áudio com texto, fluxo e ordem (retrocompatível)",
      rVoz.status() === 200 &&
        typeof ini?.fluxo === "string" &&
        auds.length > 0 &&
        auds.every(
          (a, i) =>
            a.indice === i &&
            typeof a.wav === "string" &&
            typeof a.texto === "string" &&
            (a.texto as string).length > 0 &&
            a.fluxo === ini?.fluxo,
        ) &&
        evVoz.at(-1)?.tipo === "fim",
      `${auds.length} segmentos: ${auds.map((a) => JSON.stringify(a.texto)).join(" ")}`,
    );
    registrar(
      "sem rolagem horizontal no celular",
      await c.p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  } finally {
    await nav.close();
    await admin.db.delete(user).where(eq(user.id, colaborador.id));
    await admin.pool.end();
  }
}

async function criarColaborador() {
  const email = `colaborador-${randomUUID().slice(0, 8)}@exemplo.invalid`;
  const senha = randomUUID();
  const ctx = await criarAuth(admin.db).$context;
  const u = await ctx.internalAdapter.createUser({
    email,
    name: "Colaborador Fictício",
    emailVerified: true,
  });
  await ctx.internalAdapter.linkAccount({
    userId: u.id,
    providerId: "credential",
    accountId: u.id,
    password: await ctx.password.hash(senha),
  });
  await admin.db
    .insert(perfisPlataforma)
    .values({ usuarioId: u.id, papel: "usuario_autorizado" });
  const [nooo] = await admin.db
    .select()
    .from(contextos)
    .where(eq(contextos.slug, "nooo"));
  await admin.db
    .insert(vinculosContexto)
    .values({ usuarioId: u.id, contextoId: nooo.id, papel: "colaborador" });
  return { id: u.id, email, senha };
}

function resumo(v: number[]) {
  const s = [...v].sort((a, b) => a - b);
  const f = (x: number) => (x / 1000).toFixed(1).replace(".", ",");
  return `mín ${f(s[0])} s · mediana ${f(s[Math.floor((s.length - 1) / 2)])} s · máx ${f(s[s.length - 1])} s (n=${s.length})`;
}

main(process.argv[2])
  .catch((e) => registrar("execução do teste", false, String(e).slice(0, 300)))
  .finally(() => {
    console.log(resultados.join("\n"));
    for (const [k, v] of Object.entries(tempos))
      console.log(`TEMPO ${k}: ${resumo(v)}`);
    console.log(
      `TOTAL: ${resultados.filter((r) => r.startsWith("PASS")).length} PASS, ${resultados.filter((r) => r.startsWith("FAIL")).length} FAIL`,
    );
    process.exit(resultados.some((r) => r.startsWith("FAIL")) ? 1 : 0);
  });
