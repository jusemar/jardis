// Teste ponta a ponta (navegador real) da Etapa 10, SEMPRE contra o banco jardis_testes.
// Pré-requisitos: app em http://localhost:5720 com DATABASE_URL=DATABASE_URL_TESTES,
// executor OpenJarvis do Jardis ativo e proprietário fictício configurado no banco de testes.
// Uso: JARDIS_E2E_SENHA=... npx tsx testes/e2e/conversas.e2e.ts <chrome-headless-shell>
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
  user,
  vinculosContexto,
} from "@/db/schema";
import { criarAuth } from "@/features/autenticacao/lib/criar-auth";

config({ path: ".env.local", quiet: true });
const BASE = "http://localhost:5720";
const EMAIL_PROPRIETARIO = "proprietario.teste@exemplo.invalid";
const SENHA = process.env.JARDIS_E2E_SENHA ?? "";
const CAPTURAS = process.env.JARDIS_E2E_CAPTURAS ?? "";
const resultados: string[] = [];
const tempos: Record<string, number[]> = {};

function registrar(nome: string, ok: boolean, detalhe = "") {
  resultados.push(
    `${ok ? "PASS" : "FAIL"} ${nome}${detalhe ? ` — ${detalhe}` : ""}`,
  );
}
function medir(nome: string, ms: number) {
  (tempos[nome] ??= []).push(ms);
}

const admin = criarBanco(process.env.DATABASE_URL_MIGRACOES_TESTES!);

/** Colaborador fictício só da Nooo, com senha aleatória (removido no final). */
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

async function entrar(pagina: Page, email: string, senha: string) {
  await pagina.goto(`${BASE}/admin/entrar`);
  await pagina.fill("#email", email);
  await pagina.fill("#senha", senha);
  await pagina.click("button[type=submit]");
}

async function estado(pagina: Page) {
  return pagina
    .locator("[role=status][data-estado]")
    .getAttribute("data-estado");
}

async function enviarTexto(pagina: Page, texto: string) {
  const antes = await pagina.locator("article[data-papel=assistente]").count();
  const inicio = Date.now();
  await pagina.fill("textarea[aria-label='Mensagem para o Jardis']", texto);
  await pagina.click("button[aria-label='Enviar mensagem']");
  await pagina.waitForFunction(
    (n) =>
      document.querySelectorAll("article[data-papel=assistente]").length > n,
    antes,
    { timeout: 150_000 },
  );
  const ultima = pagina.locator("article[data-papel=assistente]").last();
  return {
    ms: Date.now() - inicio,
    texto: (await ultima.innerText()).trim(),
    estado: await ultima.getAttribute("data-estado"),
  };
}

async function escolherContexto(pagina: Page, nome: string) {
  await pagina.click("[aria-label='Contexto da conversa']");
  await pagina.getByRole("option", { name: new RegExp(`^${nome}`) }).click();
}

async function capturar(pagina: Page, nome: string) {
  if (CAPTURAS) await pagina.screenshot({ path: `${CAPTURAS}/${nome}.png` });
}

async function main(executavel: string) {
  const wav = resolve("testes/e2e/fixtures/fala-capital.wav");
  const navegador: Browser = await chromium.launch({
    executablePath: executavel,
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      `--use-file-for-fake-audio-capture=${wav}`,
      "--autoplay-policy=no-user-gesture-required",
    ],
  });
  const colaborador = await criarColaborador();
  try {
    // ---------- Autenticação ----------
    const ctx = await navegador.newContext({
      viewport: { width: 1366, height: 860 },
      permissions: ["microphone"],
    });
    const p = await ctx.newPage();
    const erros: string[] = [];
    p.on("pageerror", (e) => erros.push(String(e)));
    await p.goto(`${BASE}/admin/conversas`);
    registrar("sem sessão → /admin/entrar", p.url().includes("/admin/entrar"));
    await entrar(p, EMAIL_PROPRIETARIO, "senha-errada-123");
    await p.waitForSelector("form [role=alert]");
    registrar(
      "senha errada → mensagem genérica",
      (await p.locator("form [role=alert]").innerText()).includes("inválidos"),
    );
    await entrar(p, EMAIL_PROPRIETARIO, SENHA);
    await p.waitForURL(`${BASE}/admin`);
    registrar("login do proprietário", true);

    // ---------- Conversa por texto ----------
    await p.goto(`${BASE}/admin/conversas`);
    await p.waitForFunction(
      () =>
        document
          .querySelector("[data-servico=Motor]")
          ?.getAttribute("data-estado") === "disponível",
      null,
      { timeout: 30_000 },
    );
    const servicos = await p
      .locator("[data-servico]")
      .evaluateAll((els) =>
        els.map(
          (e) =>
            `${e.getAttribute("data-servico")}=${e.getAttribute("data-estado")}`,
        ),
      );
    registrar(
      "estado dos serviços visível",
      servicos.every((s) => s.endsWith("=disponível")),
      servicos.join(", "),
    );
    await escolherContexto(p, "Nooo");
    const r1 = await enviarTexto(
      p,
      "Olá! Em que contexto estamos e quem é você? Responda em uma frase.",
    );
    medir("texto", r1.ms);
    registrar(
      "resposta real por texto (Nooo)",
      r1.estado === "concluida" && r1.texto.length > 5,
      `${(r1.ms / 1000).toFixed(1)} s: ${r1.texto.slice(0, 120)}`,
    );
    await enviarTexto(
      p,
      "Guarde só nesta conversa: meu código fictício é AZUL-42.",
    );
    const r3 = await enviarTexto(
      p,
      "Qual é o meu código fictício? Responda só o código.",
    );
    medir("texto", r3.ms);
    registrar(
      "contexto da conversa mantido (histórico enviado ao motor)",
      /AZUL[- ]?42/i.test(r3.texto),
      r3.texto.slice(0, 80),
    );
    await capturar(p, "conversa-texto");

    // ---------- Persistência e histórico ----------
    const totalAntes = await p.locator("article[data-papel]").count();
    await p.reload();
    await escolherContexto(p, "Nooo");
    await p
      .getByRole("navigation", { name: "Conversas anteriores" })
      .getByRole("button")
      .first()
      .click();
    await p.waitForFunction(
      (n) => document.querySelectorAll("article[data-papel]").length >= n,
      totalAntes,
      { timeout: 15_000 },
    );
    registrar(
      "histórico recuperado após recarregar",
      (await p.locator("article[data-papel]").count()) === totalAntes,
      `${totalAntes} mensagens`,
    );
    await p.click("text=Nova conversa");
    registrar(
      "nova conversa começa vazia",
      (await p.locator("article[data-papel]").count()) === 0,
    );

    // ---------- Isolamento na interface ----------
    await escolherContexto(p, "Netviu");
    await p.waitForTimeout(800);
    const titulosNetviu = await p
      .getByRole("navigation", { name: "Conversas anteriores" })
      .innerText();
    registrar(
      "conversas da Nooo não aparecem na Netviu",
      !/Olá! Em que contexto/.test(titulosNetviu),
    );

    // ---------- Voz: microfone → Whisper → motor → Kokoro → interrupção ----------
    await escolherContexto(p, "Pessoal");
    const inicioVoz = Date.now();
    await p.click("button[aria-label='Falar com o Jardis']");
    await p.waitForTimeout(500);
    registrar(
      "estado 'Escutando' durante a gravação",
      (await estado(p)) === "escutando",
    );
    await p.waitForTimeout(4500);
    await p.click("button[aria-label='Parar e enviar áudio']");
    await p.waitForFunction(
      () =>
        document.querySelector("[role=status]")?.getAttribute("data-estado") ===
        "processando",
      null,
      { timeout: 5000 },
    );
    registrar("estado 'Processando' após a gravação", true);
    await p.waitForSelector("article[data-papel=usuario]", { timeout: 60_000 });
    const transcrito = (
      await p.locator("article[data-papel=usuario]").last().innerText()
    ).trim();
    registrar(
      "reconhecimento de voz PT-BR",
      /capital do brasil/i.test(transcrito),
      transcrito.slice(0, 80),
    );
    await p.waitForSelector("article[data-papel=assistente]", {
      timeout: 150_000,
    });
    const respostaVoz = (
      await p.locator("article[data-papel=assistente]").last().innerText()
    ).trim();
    registrar(
      "resposta ao pedido por voz",
      respostaVoz.length > 3,
      respostaVoz.slice(0, 100),
    );
    await p.waitForFunction(
      () =>
        document.querySelector("[role=status]")?.getAttribute("data-estado") ===
        "respondendo",
      null,
      { timeout: 60_000 },
    );
    medir("voz (fala → início do áudio)", Date.now() - inicioVoz);
    registrar("reprodução do áudio (estado 'Respondendo')", true);
    await capturar(p, "conversa-voz-respondendo");
    await p.waitForFunction(
      () =>
        document.querySelector("[role=status]")?.getAttribute("data-estado") ===
        "disponivel",
      null,
      { timeout: 60_000 },
    );
    registrar("fim natural do áudio volta a 'Disponível'", true);

    // Interrupção: resposta longa, botão "Ouvir" e "Interromper" assim que o áudio começa.
    const longa = await enviarTexto(
      p,
      "Explique em cinco frases completas o que é a fotossíntese.",
    );
    medir("texto", longa.ms);
    const inicioSintese = Date.now();
    await p
      .locator("article[data-papel=assistente]")
      .last()
      .getByRole("button", { name: "Ouvir resposta" })
      .click();
    await p.waitForSelector("button[aria-label='Interromper']", {
      timeout: 90_000,
    });
    medir(
      "síntese até o início da fala (resposta longa)",
      Date.now() - inicioSintese,
    );
    await p.waitForTimeout(1500);
    await p.click("button[aria-label='Interromper']");
    await p.waitForFunction(
      () =>
        document.querySelector("[role=status]")?.getAttribute("data-estado") ===
        "interrompido",
      null,
      { timeout: 5000 },
    );
    registrar("interrupção do áudio (estado 'Interrompido')", true);
    registrar(
      "botão Interromper some após parar",
      (await p.locator("button[aria-label='Interromper']").count()) === 0,
    );

    // ---------- Indisponibilidade do motor e recuperação ----------
    execFileSync("scripts/jardis-executor.sh", ["parar"], { stdio: "ignore" });
    await p.waitForTimeout(500);
    const rFalha = await enviarTexto(p, "Teste com o motor desligado.");
    registrar(
      "motor indisponível → erro claro e gravado",
      rFalha.estado === "erro" && /indispon/i.test(rFalha.texto),
      rFalha.texto.slice(0, 90),
    );
    registrar("estado 'Erro' exibido", (await estado(p)) === "erro");
    await capturar(p, "motor-indisponivel");
    execFileSync("scripts/jardis-executor.sh", ["subir"], { stdio: "ignore" });
    const rRec = await enviarTexto(p, "O motor voltou? Responda em uma frase.");
    medir("texto", rRec.ms);
    registrar(
      "recuperação após religar o motor",
      rRec.estado === "concluida",
      `${(rRec.ms / 1000).toFixed(1)} s`,
    );
    registrar(
      "sem erros de JavaScript na página",
      erros.length === 0,
      erros.slice(0, 2).join(" | "),
    );

    // ---------- Colaborador da Nooo: acesso só ao autorizado ----------
    const ctx2 = await navegador.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const c = await ctx2.newPage();
    await entrar(c, colaborador.email, colaborador.senha);
    await c.waitForURL(`${BASE}/admin`);
    await c.goto(`${BASE}/admin/conversas`);
    await c.click("[aria-label='Contexto da conversa']");
    const opcoes = await c.getByRole("option").allInnerTexts();
    await c.keyboard.press("Escape");
    registrar(
      "colaborador vê só o contexto Nooo",
      opcoes.length === 1 && opcoes[0].startsWith("Nooo"),
      opcoes.join(", "),
    );
    const idMsgProprietario = await p
      .locator("article[data-papel=assistente]")
      .last()
      .getAttribute("data-id");
    const r403 = await c.request.get(
      `${BASE}/api/voz/mensagens/${randomUUID()}?contexto=netviu`,
    );
    registrar(
      "colaborador pedindo dado da Netviu → 403",
      r403.status() === 403,
    );
    const r404 = await c.request.get(
      `${BASE}/api/voz/mensagens/${idMsgProprietario ?? randomUUID()}?contexto=nooo`,
    );
    registrar(
      "colaborador pedindo mensagem de outro usuário → 404",
      r404.status() === 404,
    );
    const r1c = await enviarTexto(c, "Olá, responda em uma frase.");
    registrar(
      "colaborador conversa no celular (390 px)",
      r1c.estado === "concluida",
    );
    registrar(
      "sem rolagem horizontal no celular",
      await c.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await capturar(c, "colaborador-celular");

    // ---------- Sessões inválidas ----------
    const cookies = await ctx2.cookies();
    await c.goto(`${BASE}/admin`);
    await c
      .getByRole("button", { name: "Sair" })
      .click({ trial: false })
      .catch(async () => {
        await c.getByLabel("Abrir menu do painel").click();
        await c.getByRole("button", { name: "Sair" }).click();
      });
    await c.waitForURL(/\/admin\/entrar/);
    const ctx3 = await navegador.newContext();
    await ctx3.addCookies(cookies);
    const pagina3 = await ctx3.newPage();
    await pagina3.goto(`${BASE}/admin`);
    registrar(
      "cookie de sessão encerrada não dá acesso",
      pagina3.url().includes("/admin/entrar"),
    );
  } finally {
    await navegador.close();
    await admin.db.delete(user).where(eq(user.id, colaborador.id));
    await admin.pool.end();
  }
}

main(process.argv[2])
  .catch((e) => registrar("execução do teste", false, String(e).slice(0, 300)))
  .finally(() => {
    console.log(resultados.join("\n"));
    for (const [k, v] of Object.entries(tempos))
      console.log(
        `TEMPO ${k}: ${v.map((x) => (x / 1000).toFixed(1)).join(" s, ")} s`,
      );
    console.log(
      `TOTAL: ${resultados.filter((r) => r.startsWith("PASS")).length} PASS, ${resultados.filter((r) => r.startsWith("FAIL")).length} FAIL`,
    );
    process.exit(resultados.some((r) => r.startsWith("FAIL")) ? 1 : 0);
  });
