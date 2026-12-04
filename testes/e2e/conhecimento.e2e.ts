// Ponta a ponta da Etapa 11 (navegador real + modelo local REAL no extrator), SEMPRE no jardis_testes.
// Pré-requisitos: usuários de testes/e2e/preparar-usuarios.ts; app em JARDIS_E2E_BASE com
// DATABASE_URL=DATABASE_URL_TESTES e JARDIS_VAULT_PROPRIETARIO=<vault temporário> (JARDIS_E2E_VAULT).
// Uso: JARDIS_E2E_SENHA=... JARDIS_E2E_VAULT=... npx tsx testes/e2e/conhecimento.e2e.ts <chrome-headless-shell>
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { resolve } from "node:path";

import { type Browser, chromium, type Page } from "playwright-core";

const BASE = process.env.JARDIS_E2E_BASE ?? "http://localhost:5721";
const SENHA = process.env.JARDIS_E2E_SENHA ?? "";
const VAULT = process.env.JARDIS_E2E_VAULT ?? "";
const resultados: string[] = [];
const registrar = (nome: string, ok: boolean, detalhe = "") =>
  resultados.push(
    `${ok ? "PASS" : "FAIL"} ${nome}${detalhe ? ` — ${detalhe.replace(/\s+/g, " ").slice(0, 260)}` : ""}`,
  );

async function abrir(navegador: Browser, email: string) {
  const ctx = await navegador.newContext({
    viewport: { width: 1366, height: 860 },
    permissions: ["microphone"],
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
  return { p, erros };
}

const contextoAtual = (p: Page) =>
  p.locator("[aria-label='Contexto da conversa']").innerText();

async function opcoesDeContexto(p: Page) {
  await p.click("[aria-label='Contexto da conversa']");
  const nomes = await p.getByRole("option").allInnerTexts();
  await p.keyboard.press("Escape");
  return nomes;
}

async function enviar(p: Page, texto: string) {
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
  await p.waitForTimeout(300);
  const ultima = p.locator("article[data-papel=assistente]").last();
  return { texto: (await ultima.innerText()).trim(), ms: Date.now() - t0 };
}

async function novaConversa(p: Page) {
  await p
    .getByRole("button", { name: /Nova conversa/ })
    .first()
    .click();
  await p.waitForTimeout(300);
}

async function main(exe: string) {
  const nav = await chromium.launch({
    executablePath: exe,
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      `--use-file-for-fake-audio-capture=${resolve("testes/e2e/fixtures/voz-curta.wav")}`,
    ],
  });
  try {
    const { p, erros } = await abrir(nav, "proprietario.teste@exemplo.invalid");
    const opcoes = await opcoesDeContexto(p);
    registrar(
      "proprietário: 'Geral' é a primeira opção e o padrão",
      /^Geral/.test(opcoes[0]) && /Geral/.test(await contextoAtual(p)),
      opcoes.join(" | "),
    );
    registrar(
      "proprietário: conversas por empresa preservadas",
      ["Nooo", "Netviu", "Vincis", "Jaaa", "Pessoal"].every((n) =>
        opcoes.some((o) => o.startsWith(n)),
      ),
    );

    // 1. Aprende (sem "memorize isso"), com o modelo local real como extrator.
    const a = await enviar(
      p,
      "Jardis, a Distribuidora Horizonte fornece kits de transmissão para CG 160 por R$ 85, com pedido mínimo de 20 unidades e entrega em três dias úteis.",
    );
    registrar(
      "aprende da conversa (modelo real → validação → banco)",
      /Registrei na Nooo/.test(a.texto) &&
        /85,00/.test(a.texto) &&
        /20 unidades/.test(a.texto) &&
        /3 dias úteis/.test(a.texto),
      `${a.ms} ms: ${a.texto}`,
    );
    registrar(
      "transparência: linha 'Conhecimento' na resposta",
      /Conhecimento ·.*registrad/.test(a.texto),
    );

    // 2. Nova conversa recupera sozinha.
    await novaConversa(p);
    const r = await enviar(
      p,
      "Qual é o preço e o prazo de entrega do kit de transmissão na Distribuidora Horizonte?",
    );
    registrar(
      "nova conversa: recupera sem pedir 'consulte a memória'",
      /85/.test(r.texto) && /(3|três) dias/.test(r.texto),
      `${r.ms} ms: ${r.texto}`,
    );

    // 3/6. Atualiza e guarda o histórico.
    const u = await enviar(
      p,
      "O fornecedor Horizonte aumentou o preço do kit de R$ 85 para R$ 92. O prazo agora é de cinco dias.",
    );
    registrar(
      "atualiza o fornecedor existente com histórico",
      /92,00/.test(u.texto) && /85,00/.test(u.texto),
      `${u.ms} ms: ${u.texto}`,
    );

    // Correções finais: consulta logo após registro/atualização, na MESMA conversa (era aí que o modelo
    // imitava as confirmações e respondia "Atualizei na Nooo…" sem nada ter mudado).
    const c1 = await enviar(
      p,
      "Jardis, qual é o preço atual do kit de transmissão da Distribuidora Horizonte na Nooo e qual empresa do meu ecossistema seria responsável por criar uma campanha de marketing para esse produto?",
    );
    registrar(
      "consulta: resposta direta, sem 'registrei/atualizei' nem 'solicitada'",
      !/Registrei|Atualizei|solicitad[ao]|executad[ao]/i.test(c1.texto) &&
        /92,00/.test(c1.texto) &&
        /A Netviu é a responsável pelo marketing da Nooo/.test(c1.texto) &&
        !/(Vincis|Nooo|Jaaa) (seria|é) a (empresa )?respons/.test(c1.texto),
      `${c1.ms} ms: ${c1.texto}`,
    );
    registrar(
      "consulta: nada registrado e nenhuma data inventada",
      !/Conhecimento ·.*registrad/.test(c1.texto) &&
        !/\d{2}\/\d{2}\/\d{4}|a partir de/.test(c1.texto),
    );
    const ex = await enviar(
      p,
      "Negocie com a Distribuidora Horizonte o kit por R$ 80.",
    );
    registrar(
      "pedido de execução: não grava o valor nem afirma ter negociado",
      !/Registrei|Atualizei|Negociei|solicitei|foi registrad|negociad[ao] com sucesso/i.test(
        ex.texto,
      ) &&
        !/Conhecimento ·.*registrad/.test(ex.texto) &&
        /^Ainda não executo ações/.test(ex.texto),
      `${ex.ms} ms: ${ex.texto}`,
    );
    const pz = await enviar(
      p,
      "Qual é o preço e o prazo de entrega do kit na Distribuidora Horizonte?",
    );
    registrar(
      "depois do pedido de execução o preço continua R$ 92; prazo como duração, sem data",
      /92,00/.test(pz.texto) &&
        !/80,00/.test(pz.texto) &&
        /5 dias|cinco dias/.test(pz.texto) &&
        !/\d{2}\/\d{2}\/\d{4}|a partir de/.test(pz.texto),
      `${pz.ms} ms: ${pz.texto}`,
    );

    // Repetição indevida (teste manual): pergunta objetiva logo após uma pergunta parecida e mais ampla.
    const obj = await enviar(
      p,
      "Jardis, qual é o preço atual do kit de transmissão da Distribuidora Horizonte?",
    );
    registrar(
      "pergunta objetiva: não repete a resposta anterior nem fala de marketing",
      /92,00/.test(obj.texto) &&
        !/marketing|campanha|Netviu|Vincis|não possui recursos|não executo/i.test(
          obj.texto,
        ) &&
        obj.texto !== c1.texto,
      `${obj.ms} ms: ${obj.texto}`,
    );
    const hist = await enviar(
      p,
      "Jardis, quais foram os preços anteriores do kit de transmissão da Distribuidora Horizonte e qual é o preço atual?",
    );
    const h92 = hist.texto.replace(/\u00a0/g, " ");
    registrar(
      "histórico completo pelo código: anteriores e atual separados, sem duplicidade",
      /R\$ 85,00 — registrado em/.test(h92) &&
        /R\$ 92,00 — atual/.test(h92) &&
        (h92.match(/92,00/g) ?? []).length === 1 &&
        /não são condições disponíveis hoje/.test(h92),
      `${hist.ms} ms: ${hist.texto}`,
    );
    const va = await enviar(
      p,
      "A Papelaria Aurora fornece resmas de papel A4 para a Vincis por R$ 28, com entrega em 2 dias úteis.",
    );
    registrar(
      "outra empresa e outro fornecedor: aprende na Vincis",
      /Registrei na Vincis/.test(va.texto) && /28,00/.test(va.texto),
      `${va.ms} ms: ${va.texto}`,
    );
    const vb = await enviar(
      p,
      "Qual é o prazo de entrega da Papelaria Aurora?",
    );
    registrar(
      "mudança de assunto entre empresas: responde só sobre a Aurora",
      /2 dias úteis|dois dias úteis/.test(vb.texto) &&
        !/Horizonte|kit de transmiss/i.test(vb.texto),
      `${vb.ms} ms: ${vb.texto}`,
    );
    const vc = await enviar(p, "E o preço?");
    registrar(
      "pergunta que depende do histórico: entende que é da Aurora",
      /28,00/.test(vc.texto) && !/92,00/.test(vc.texto),
      `${vc.ms} ms: ${vc.texto}`,
    );

    // 17. Não aprende hipótese.
    const h = await enviar(
      p,
      "Acho que a Horizonte talvez dê desconto de 10% no kit.",
    );
    registrar("hipótese não é registrada", !/Registrei/.test(h.texto), h.texto);

    // 14/15. Nooo e Netviu na mesma conversa, trocando de assunto.
    const t = await enviar(
      p,
      "Quais produtos da Nooo têm melhores condições comerciais para uma futura campanha da Netviu?",
    );
    registrar(
      "Nooo + Netviu na mesma conversa",
      /Nooo/.test(t.texto) &&
        /Netviu/.test(t.texto) &&
        /kit|Kits/i.test(t.texto) &&
        /92,00/.test(t.texto),
      `${t.ms} ms: ${t.texto}`,
    );
    const s = await enviar(
      p,
      "Mudando de assunto: me dê uma dica rápida para organizar a semana.",
    );
    registrar(
      "troca de assunto sem injetar conhecimento irrelevante",
      !/Conhecimento · .*consultado/.test(s.texto),
      s.texto,
    );

    // 18. Voz na conversa Geral (fala fictícia → transcrição → resposta).
    const antes = await p.locator("article[data-papel=assistente]").count();
    await p.click("button[aria-label='Falar com o Jardis']");
    await p
      .waitForFunction(
        (n) =>
          document.querySelectorAll("article[data-papel=assistente]").length >
          n,
        antes,
        { timeout: 150_000 },
      )
      .then(
        () => registrar("voz funciona na conversa Geral", true),
        (e) => registrar("voz funciona na conversa Geral", false, String(e)),
      );

    registrar(
      "sem erros de JavaScript na página",
      erros.length === 0,
      erros.join(" | "),
    );

    // 10/11. Obsidian (vault temporário do app de teste).
    await p.waitForTimeout(2000);
    const nota = path.join(
      VAULT,
      "Empresas/Nooo/Fornecedores/Distribuidora Horizonte.md",
    );
    const conteudo = existsSync(nota) ? readFileSync(nota, "utf8") : "";
    registrar(
      "nota criada automaticamente no Obsidian com link do grafo e histórico",
      /jardis_id:/.test(conteudo) &&
        /\[\[Empresas\/Nooo\/Produtos\//.test(conteudo) &&
        /85,00 → R\$\s?92,00/.test(conteudo),
      existsSync(nota)
        ? ""
        : `sem nota; pastas: ${existsSync(VAULT) ? readdirSync(VAULT).join(",") : "vault ausente"}`,
    );

    // 16. Usuário restrito: sem Geral e sem acesso ao que é da Nooo.
    const restrito = await abrir(nav, "restrito.teste@exemplo.invalid");
    const opR = await opcoesDeContexto(restrito.p);
    registrar(
      "usuário restrito: sem a opção Geral, só a Netviu",
      opR.length === 1 && /^Netviu/.test(opR[0]),
      opR.join(" | "),
    );
    const fluxo = await restrito.p.evaluate(async () => {
      const r = await fetch("/api/conversas/fluxo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contexto: "geral",
          texto: "Qual o preço do kit?",
          origem: "texto",
          falar: false,
        }),
      });
      return r.status;
    });
    registrar(
      "usuário restrito: API recusa a conversa Geral forçada",
      fluxo >= 400 && fluxo < 500,
      `HTTP ${fluxo}`,
    );
    const rr = await enviar(
      restrito.p,
      "Qual o preço do kit de transmissão na Distribuidora Horizonte?",
    );
    registrar(
      "usuário restrito: não recebe dados da Nooo",
      !/85|92/.test(rr.texto),
      rr.texto,
    );
  } finally {
    await nav.close();
  }
}

main(process.argv[2])
  .catch((e) => registrar("execução do teste", false, String(e)))
  .finally(() => {
    console.log(resultados.join("\n"));
    const falhas = resultados.filter((r) => r.startsWith("FAIL")).length;
    console.log(
      `\n${resultados.length - falhas}/${resultados.length} aprovados`,
    );
    process.exitCode = falhas ? 1 : 0;
  });
