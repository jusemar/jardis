// Detecção do fim da fala com PAUSAS INTERMEDIÁRIAS (navegador real, banco jardis_testes, dados fictícios).
// Pré-requisitos: os mesmos de conversas.e2e.ts (app em JARDIS_E2E_BASE, executor ativo, proprietário fictício).
// Uso: JARDIS_E2E_SENHA=... npx tsx testes/e2e/fim-da-fala.e2e.ts <chrome-headless-shell>
import { resolve } from "node:path";

import { type Browser, chromium, type Page } from "playwright-core";

const BASE = process.env.JARDIS_E2E_BASE ?? "http://localhost:5721";
const SENHA = process.env.JARDIS_E2E_SENHA ?? "";
const resultados: string[] = [];
const registrar = (nome: string, ok: boolean, detalhe = "") =>
  resultados.push(
    `${ok ? "PASS" : "FAIL"} ${nome}${detalhe ? ` — ${detalhe}` : ""}`,
  );

function navegador(exe: string, fixture: string) {
  return chromium.launch({
    executablePath: exe,
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      `--use-file-for-fake-audio-capture=${resolve(`testes/e2e/fixtures/${fixture}.wav`)}`,
    ],
  });
}

async function abrir(nav: Browser) {
  const ctx = await nav.newContext({
    viewport: { width: 1366, height: 860 },
    permissions: ["microphone"],
  });
  const p = await ctx.newPage();
  await p.goto(`${BASE}/admin/entrar`);
  await p.fill("#email", "proprietario.teste@exemplo.invalid");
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
  await p.click("text=Nova conversa");
  return p;
}

const estado = (p: Page) =>
  p.locator("[role=status][data-estado]").getAttribute("data-estado");
const esperarEstado = (p: Page, v: string, timeout = 60_000) =>
  p.waitForFunction(
    (x) =>
      document
        .querySelector("[role=status][data-estado]")
        ?.getAttribute("data-estado") === x,
    v,
    { timeout },
  );

async function escolherModo(p: Page, rotulo: RegExp) {
  await p.click("[aria-label='Fim da fala']");
  await p.getByRole("option", { name: rotulo }).click();
  await p.waitForTimeout(400); // salvamento no servidor
}

/** Um turno no modo automático: devolve o texto transcrito (mensagem do usuário) e a resposta. */
async function turnoAutomatico(p: Page) {
  const antes = await p.locator("article[data-papel=usuario]").count();
  await p.click("button[aria-label='Falar com o Jardis']");
  await p.waitForFunction(
    (n) => document.querySelectorAll("article[data-papel=usuario]").length > n,
    antes,
    { timeout: 60_000 },
  );
  const transcrito = (
    await p.locator("article[data-papel=usuario]").last().innerText()
  ).trim();
  await esperarEstado(p, "disponivel", 120_000);
  return transcrito;
}

async function main(exe: string) {
  // 1) Padrão "Pausado" (2 s): pausas de 1,6 s e 1,3 s não encerram a escuta (3 repetições).
  {
    const nav = await navegador(exe, "pausas-naturais");
    const p = await abrir(nav);
    const atual = await p.locator("[aria-label='Fim da fala']").innerText();
    registrar(
      "padrão inicial do usuário é 'Pausado (2 s)'",
      /Pausado \(2 s\)/.test(atual),
      atual,
    );
    for (let i = 1; i <= 3; i++) {
      const t = await turnoAutomatico(p);
      registrar(
        `Pausado: frase com pausas reais de 1,6 s e 1,45 s chega inteira (#${i})`,
        /segunda/i.test(t) && /semana/i.test(t),
        t.slice(0, 110),
      );
    }
    const mensagens = await p.locator("article[data-papel=usuario]").count();
    registrar(
      "Pausado: cada frase vira UMA mensagem (nenhum corte no meio)",
      mensagens === 3,
      `${mensagens} mensagens`,
    );

    // 2) "Rápido" (0,8 s) corta na primeira pausa (prova de que a configuração vale).
    await escolherModo(p, /^Rápido/);
    const r = await turnoAutomatico(p);
    registrar(
      "Rápido (0,8 s): encerra na 1ª pausa",
      !/segunda/i.test(r),
      r.slice(0, 80),
    );

    // 3) Manual: só termina quando o usuário clica (pausas e silêncio não encerram).
    await escolherModo(p, /^Manual/);
    const antes = await p.locator("article[data-papel=usuario]").count();
    await p.click("button[aria-label='Falar com o Jardis']");
    await p.waitForTimeout(12_000);
    registrar(
      "Manual: continua escutando após pausas e silêncio",
      (await estado(p)) === "escutando",
    );
    await p.click("button[aria-label='Parar e enviar áudio']");
    await p.waitForFunction(
      (n) =>
        document.querySelectorAll("article[data-papel=usuario]").length > n,
      antes,
      { timeout: 60_000 },
    );
    const m = (
      await p.locator("article[data-papel=usuario]").last().innerText()
    ).trim();
    registrar(
      "Manual: frase completa enviada ao clicar",
      /segunda/i.test(m),
      m.slice(0, 80),
    );
    await esperarEstado(p, "disponivel", 120_000);

    // 4) Segurar Espaço continua funcionando (modo manual por tecla).
    await escolherModo(p, /^Pausado/);
    const antesEspaco = await p.locator("article[data-papel=usuario]").count();
    await p.locator("h1").click();
    await p.keyboard.down("Space");
    await p.waitForTimeout(11_000);
    await p.keyboard.up("Space");
    await p.waitForFunction(
      (n) =>
        document.querySelectorAll("article[data-papel=usuario]").length > n,
      antesEspaco,
      { timeout: 60_000 },
    );
    const e = (
      await p.locator("article[data-papel=usuario]").last().innerText()
    ).trim();
    registrar(
      "Segurar Espaço: frase completa ao soltar",
      /segunda/i.test(e),
      e.slice(0, 80),
    );
    await esperarEstado(p, "disponivel", 120_000);
    await nav.close();
  }

  // 5) Pausa de 2,5 s: "Pausado" corta; "Muito pausado" (3 s) e "Personalizado" (3,5 s) não.
  {
    const nav = await navegador(exe, "pausa-longa");
    const p = await abrir(nav);
    const curto = await turnoAutomatico(p);
    registrar(
      "Pausado (2 s) com pausa real de 2,35 s: encerra na pausa (esperado)",
      !/planejamento/i.test(curto),
      curto.slice(0, 70),
    );
    await escolherModo(p, /^Muito pausado/);
    const longo = await turnoAutomatico(p);
    registrar(
      "Muito pausado (3 s): pausa real de 2,35 s não interrompe",
      /planejamento/i.test(longo),
      longo.slice(0, 70),
    );
    await escolherModo(p, /^Personalizado/);
    const deslizante = p.locator(
      "input[aria-label='Silêncio personalizado em segundos']",
    );
    await deslizante.focus();
    for (let i = 0; i < 15; i++) await p.keyboard.press("ArrowRight"); // 2,0 s → 3,5 s
    await p.waitForTimeout(500);
    registrar(
      "Personalizado: controle mostra 3,5 s",
      (await p.locator("text=3,5 s").count()) > 0,
    );
    const pers = await turnoAutomatico(p);
    registrar(
      "Personalizado (3,5 s): pausa real de 2,35 s não interrompe",
      /planejamento/i.test(pers),
      pers.slice(0, 70),
    );

    // 6) Persistência: recarregar e entrar em outro navegador mantém a escolha.
    await escolherModo(p, /^Muito pausado/);
    await p.reload();
    const aposRecarregar = await p
      .locator("[aria-label='Fim da fala']")
      .innerText();
    registrar(
      "persistente após recarregar",
      /Muito pausado/.test(aposRecarregar),
      aposRecarregar,
    );
    const outro = await abrir(nav);
    const noOutro = await outro
      .locator("[aria-label='Fim da fala']")
      .innerText();
    registrar(
      "persistente em outra sessão do mesmo usuário",
      /Muito pausado/.test(noOutro),
      noOutro,
    );
    await escolherModo(outro, /^Pausado/);
    await outro.waitForTimeout(2000); // deixa o salvamento terminar antes de fechar o navegador
    await nav.close();
  }

  // 7) Silêncio continua sem envio e sem erro (com o novo padrão).
  {
    const nav = await navegador(exe, "silencio-ruido");
    const p = await abrir(nav);
    await p.click("button[aria-label='Falar com o Jardis']");
    await esperarEstado(p, "disponivel", 15_000);
    const texto = await p.locator("[role=status]").innerText();
    registrar(
      "silêncio: 'Nenhuma fala detectada', sem erro e sem mensagem",
      /Nenhuma fala/.test(texto) &&
        (await p.locator("article[data-papel=usuario]").count()) === 0,
      texto.replace(/\s+/g, " "),
    );
    await nav.close();
  }
}

main(process.argv[2])
  .catch((e) => registrar("execução do teste", false, String(e).slice(0, 300)))
  .finally(() => {
    console.log(resultados.join("\n"));
    console.log(
      `TOTAL: ${resultados.filter((r) => r.startsWith("PASS")).length} PASS, ${resultados.filter((r) => r.startsWith("FAIL")).length} FAIL`,
    );
    process.exit(resultados.some((r) => r.startsWith("FAIL")) ? 1 : 0);
  });
