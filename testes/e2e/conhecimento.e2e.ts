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
    permissions: ["microphone", "clipboard-read", "clipboard-write"],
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

// O servidor aceita no máximo 20 pedidos por minuto por usuário (limites.ts); com respostas
// determinísticas rápidas o roteiro passava disso. O teste respeita o limite (18/min).
const envios: number[] = [];
async function respeitarLimite(p: Page) {
  const agora = Date.now();
  while (envios.length && agora - envios[0] > 61_000) envios.shift();
  if (envios.length >= 18) await p.waitForTimeout(61_000 - (agora - envios[0]));
  envios.push(Date.now());
}

async function enviar(p: Page, texto: string) {
  await respeitarLimite(p);
  const antes = await p.locator("article[data-papel=assistente]").count();
  const t0 = Date.now();
  await p.fill("textarea[aria-label='Mensagem para o Jardis']", texto);
  await p.keyboard.press("Enter");
  await p
    .waitForFunction(
      (n) =>
        document.querySelectorAll("article[data-papel=assistente]").length > n,
      antes,
      { timeout: 150_000 },
    )
    .catch(async (e) => {
      const estado = await p.evaluate(() => ({
        url: location.href,
        indicador: document.querySelector("[role=status]")?.textContent,
        compositor: (
          document.querySelector(
            "textarea[aria-label='Mensagem para o Jardis']",
          ) as HTMLTextAreaElement | null
        )?.value,
        artigos: [...document.querySelectorAll("article")].map((a) =>
          (a as HTMLElement).innerText.slice(0, 60),
        ),
      }));
      throw new Error(`${String(e)} | estado: ${JSON.stringify(estado)}`);
    });
  await p.waitForTimeout(300);
  const ultima = p.locator("article[data-papel=assistente]").last();
  return { texto: (await ultima.innerText()).trim(), ms: Date.now() - t0 };
}

async function novaConversa(p: Page) {
  await p
    .getByRole("button", { name: /Nova conversa/ })
    .first()
    .click();
  // Espera a conversa nova abrir (vazia): digitar antes disso perde o texto na troca.
  await p.waitForFunction(
    () => !document.querySelector("article[data-papel=assistente]"),
    null,
    { timeout: 10_000 },
  );
  await p.waitForTimeout(200);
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

    // Aprendizado empresarial generalizado (modelo real): serviços, despesas, procedimentos,
    // preferências, correções e um assunto não previsto. Dados fictícios.
    await novaConversa(p);
    const gA = await enviar(
      p,
      "Jardis, a Vincis cobra R$ 350,00 mensais pelos serviços de contabilidade prestados à empresa fictícia Comercial Oliveira. O vencimento é todo dia 15.",
    );
    const tA = gA.texto.replace(/\u00a0/g, " ");
    registrar(
      "A. receita de serviço da Vincis: cliente, valor, mensal, vencimento — nada na Nooo",
      /Registrei na Vincis/.test(tA) &&
        /Comercial Oliveira/.test(tA) &&
        /R\$ 350,00/.test(tA) &&
        /mensal/.test(tA) &&
        /todo dia 15/.test(tA) &&
        /receita prevista/.test(tA) &&
        !/Nooo|empresa de compras|despesa/.test(tA),
      `${gA.ms} ms: ${gA.texto}`,
    );
    await novaConversa(p);
    const gB = await enviar(
      p,
      "Quanto a Comercial Oliveira paga mensalmente à Vincis?",
    );
    registrar(
      "B. consulta: R$ 350,00 por mês, sem dizer que já foi pago/recebido e sem gravar",
      /350/.test(gB.texto) &&
        !/Registrei|Atualizei/.test(gB.texto) &&
        !/Conhecimento ·.*registrad/.test(gB.texto) &&
        !/\b(foi|foram|já) (pag[oa]s?|recebid[oa]s?)\b/i.test(gB.texto),
      `${gB.ms} ms: ${gB.texto}`,
    );
    const gC = await enviar(
      p,
      "A mensalidade da Comercial Oliveira passou para R$ 400,00 e agora vence todo dia 20.",
    );
    const tC = gC.texto.replace(/\u00a0/g, " ");
    registrar(
      "C. atualização com histórico (valor e vencimento), na Vincis",
      /Atualizei na Vincis/.test(tC) &&
        /de R\$ 350,00 para R\$ 400,00/.test(tC) &&
        /todo dia 15 para todo dia 20/.test(tC),
      `${gC.ms} ms: ${gC.texto}`,
    );
    const gD = await enviar(
      p,
      "A Netviu paga R$ 49,90 mensais pela hospedagem do seu site.",
    );
    registrar(
      "D. despesa da Netviu (não receita, não Nooo)",
      /Registrei na Netviu/.test(gD.texto) &&
        /49,90/.test(gD.texto) &&
        /despesa prevista/.test(gD.texto) &&
        !/Nooo|receita/.test(gD.texto),
      `${gD.ms} ms: ${gD.texto}`,
    );
    const gE = await enviar(
      p,
      "Na Vincis, os documentos dos clientes devem ser conferidos antes do fechamento mensal.",
    );
    registrar(
      "E. procedimento da Vincis",
      /Registrei na Vincis como regra ou procedimento/.test(gE.texto),
      `${gE.ms} ms: ${gE.texto}`,
    );
    const gF1 = await enviar(
      p,
      "A Gráfica Pontual fornece cartões de visita por R$ 120.",
    );
    const gF2 = await enviar(
      p,
      "Você registrou na empresa errada. Essa informação pertence à Netviu.",
    );
    registrar(
      "F. registro na empresa errada corrigido em linguagem natural (antigo invalidado, novo na Netviu)",
      /Registrei na Nooo/.test(gF1.texto) &&
        /Corrigi a empresa: “Gráfica Pontual” estava na Nooo/.test(gF2.texto) &&
        /Netviu/.test(gF2.texto),
      `${gF1.texto} || ${gF2.ms} ms: ${gF2.texto}`,
    );
    const gF3 = await enviar(
      p,
      "Qual é o preço dos cartões de visita da Gráfica Pontual?",
    );
    registrar(
      "F. depois da correção a consulta mostra a Netviu, não a Nooo",
      /120/.test(gF3.texto) &&
        /Netviu/.test(gF3.texto) &&
        !/Nooo/.test(gF3.texto),
      `${gF3.ms} ms: ${gF3.texto}`,
    );
    const gG = await enviar(
      p,
      "Quando eu perguntar somente o preço de um produto, responda apenas o preço.",
    );
    registrar(
      "G. preferência guardada como permanente",
      /Guardei como preferência permanente/.test(gG.texto),
      `${gG.ms} ms: ${gG.texto}`,
    );
    await novaConversa(p);
    const gG2 = await enviar(
      p,
      "Qual é o preço do kit de transmissão da Distribuidora Horizonte?",
    );
    const corpoG2 = gG2.texto.split(/\n\s*Conhecimento ·/)[0];
    registrar(
      "G. preferência respeitada em outra conversa (resposta curta só com o preço)",
      /92,00/.test(corpoG2) &&
        !/prazo|pedido mínimo|entrega|Netviu|marketing/i.test(corpoG2) &&
        corpoG2.length < 260,
      `${gG2.ms} ms: ${gG2.texto}`,
    );
    const gH = await enviar(
      p,
      "A reunião de planejamento da Netviu acontece toda segunda-feira às 9h.",
    );
    const gH2 = await enviar(
      p,
      "Quando acontece a reunião de planejamento da Netviu?",
    );
    registrar(
      "H. assunto não previsto: registra e recupera",
      /Registrei na Netviu/.test(gH.texto) && /segunda/i.test(gH2.texto),
      `${gH.texto} || ${gH2.ms} ms: ${gH2.texto}`,
    );

    // Botão de copiar: ao lado de "Ouvir"; copia só a resposta (sem tempo, botões e metadados).
    const ultima = p.locator("article[data-papel=assistente]").last();
    const botao = ultima.getByRole("button", { name: "Copiar resposta" });
    await botao.click();
    await p.waitForTimeout(200);
    const copiado = await p.evaluate(() => navigator.clipboard.readText());
    const rotulo = await botao.innerText();
    await p.waitForTimeout(2300);
    const rotuloDepois = await botao.innerText();
    registrar(
      "copiar: texto integral, sem 'Conhecimento ·', tempo ou botões; feedback 'Copiado'",
      /segunda/i.test(copiado) &&
        !/Conhecimento ·|Ouvir|Copiar|\d+(,\d)? s$/.test(copiado) &&
        rotulo.includes("Copiado") &&
        rotuloDepois.includes("Copiar") &&
        (await botao.getAttribute("title")) === "Copiar resposta",
      `copiado=${JSON.stringify(copiado)} rótulo=${rotulo}/${rotuloDepois}`,
    );

    // Conhecimento geral e pessoal (testes 10–12 da validação manual + exemplos inéditos).
    await novaConversa(p);
    const k10 = await enviar(
      p,
      "Jardis, todas as sextas-feiras, a Vincis realiza uma reunião interna para avaliar as pendências da semana.",
    );
    registrar(
      "10. informação geral da Vincis: confirmada pelo código, sem data/hora inventada",
      /^Registrei na Vincis: “Todas as sextas-feiras, a Vincis realiza uma reunião interna para avaliar as pendências da semana\.”/.test(
        k10.texto,
      ) && !/\d{1,2}h|abril|próxim/.test(k10.texto),
      `${k10.ms} ms: ${k10.texto}`,
    );
    const k12 = await enviar(
      p,
      "Jardis, todas as quartas-feiras eu estudo inteligência artificial durante uma hora no período da noite.",
    );
    registrar(
      "12. rotina pessoal: contexto pessoal, dia, duração e período preservados, sem obrigações inventadas",
      /^Registrei no seu contexto pessoal: “Todas as quartas-feiras eu estudo inteligência artificial durante uma hora no período da noite\.”/.test(
        k12.texto,
      ) && !/prazo|você informará|a partir de agora/i.test(k12.texto),
      `${k12.ms} ms: ${k12.texto}`,
    );
    const kN = await enviar(
      p,
      "Toda segunda-feira, às 8h, a Netviu faz uma reunião de alinhamento com a equipe de desenvolvimento.",
    );
    registrar(
      "inédito: evento recorrente da Netviu registrado na Netviu",
      /^Registrei na Netviu/.test(kN.texto),
      `${kN.ms} ms: ${kN.texto}`,
    );
    await novaConversa(p);
    const k11 = await enviar(
      p,
      "Jardis, o que você sabe sobre a rotina de reuniões internas da Vincis?",
    );
    registrar(
      "11. outra conversa: recupera a reunião das sextas da Vincis, sem inventar data ou hora",
      /sexta/i.test(k11.texto) &&
        !/não há registro/i.test(k11.texto) &&
        !/\d{1,2}h|\d{1,2}:\d\d|abril|próxim/.test(
          k11.texto.split(/\n\s*Conhecimento ·/)[0],
        ),
      `${k11.ms} ms: ${k11.texto}`,
    );
    const kP = await enviar(p, "Quando eu estudo inteligência artificial?");
    registrar(
      "consulta pessoal em outra conversa: quartas à noite, uma hora",
      /quarta/i.test(kP.texto) && /noite/i.test(kP.texto),
      `${kP.ms} ms: ${kP.texto}`,
    );
    const kU = await enviar(
      p,
      "A reunião de alinhamento da Netviu passou para as terças-feiras às 9h.",
    );
    const kU2 = await enviar(p, "Quando é a reunião de alinhamento da Netviu?");
    registrar(
      "atualização da informação geral: atual em vigor, anterior só no histórico",
      /^Atualizei na Netviu/.test(kU.texto) &&
        /terça/i.test(kU2.texto) &&
        !/segunda-feira, às 8h é|acontece (toda )?segunda/i.test(kU2.texto),
      `${kU.texto} || ${kU2.ms} ms: ${kU2.texto}`,
    );
    const kA = await enviar(p, "Organize isso para mim.");
    registrar(
      "pedido ambíguo: pede esclarecimento, não inventa nem grava",
      !/Registrei|Atualizei/.test(kA.texto) &&
        !/Conhecimento ·.*registrad/.test(kA.texto),
      `${kA.ms} ms: ${kA.texto}`,
    );
    const kX = await enviar(p, "Que dia é a reunião de diretoria da Jaaa?");
    registrar(
      "consulta sem registro: diz que não há registro, sem inventar dia ou hora",
      /não (há|tenho|encontrei)|não (está|estão) registrad|nenhum registro|sem registro/i.test(
        kX.texto,
      ) &&
        !/\d{1,2}h|segunda|terça|quarta|quinta|sexta|sábado|domingo/i.test(
          kX.texto.split(/\n\s*Conhecimento ·/)[0],
        ),
      `${kX.ms} ms: ${kX.texto}`,
    );

    // Teste 13 (pergunta genérica) + exemplos inéditos de recuperação e de conversa natural.
    const corpo = (t: string) => t.split(/\n\s*Conhecimento ·/)[0];
    const naoGravou = (t: string) =>
      !/Registrei|Atualizei/.test(t) &&
      !/Conhecimento ·[^\n]*registrad/.test(t);
    const kS = await enviar(
      p,
      "Todo sábado de manhã eu corro cinco quilômetros no parque.",
    );
    registrar(
      "inédito: hábito pessoal registrado no contexto pessoal",
      /^Registrei no seu contexto pessoal/.test(kS.texto),
      `${kS.ms} ms: ${kS.texto}`,
    );
    await novaConversa(p);
    const k13 = await enviar(p, "Jardis, o que eu faço às quartas-feiras?");
    registrar(
      "13. pergunta genérica em outra conversa: recupera o estudo das quartas, sem inventar descanso",
      /estud/i.test(k13.texto) &&
        /intelig/i.test(k13.texto) &&
        !/descanso/i.test(corpo(k13.texto)) &&
        naoGravou(k13.texto),
      `${k13.ms} ms: ${k13.texto}`,
    );
    const kS2 = await enviar(p, "E no sábado, o que eu costumo fazer?");
    registrar(
      "inédito: pergunta genérica sobre outro dia recupera o hábito certo",
      /corr/i.test(kS2.texto) && /parque|quil[oô]metro|km/i.test(kS2.texto),
      `${kS2.ms} ms: ${kS2.texto}`,
    );
    const kQ = await enviar(p, "Que esporte eu pratico às quintas-feiras?");
    registrar(
      "inédito: pergunta pessoal sem registro: diz que não encontrou, sem inventar",
      /não (há|tenho|encontrei)|não (está|estão) registrad|nenhum registro|sem registro|não sei/i.test(
        kQ.texto,
      ) &&
        !/você (pratica|joga|faz) (futebol|natação|tênis|vôlei|basquete|musculação|corrida)/i.test(
          corpo(kQ.texto),
        ) &&
        naoGravou(kQ.texto),
      `${kQ.ms} ms: ${kQ.texto}`,
    );
    const kI = await enviar(p, "Jardis, eu gostaria de aprender inglês.");
    registrar(
      "17. conversa natural: ajuda a aprender inglês, sem restringir ao ecossistema e sem gravar",
      // Critério SEMÂNTICO (2026-12-06): a resposta ajuda a aprender o idioma — não exige a palavra
      // "inglês" (falha anterior: "expandir seu repertório linguístico… pratique com frequência").
      /ingl[eê]s|idioma|l[ií]ngua|lingu[ií]stic|vocabul|gram[aá]tic|pron[uú]ncia|conversa[çc]|pratic|estud|aprend/i.test(
        kI.texto,
      ) &&
        !/Nooo|Netviu|Vincis|Jaaa|ecossistema|não (há|existe) (um )?serviço|fora do|não inclui|sem citar/i.test(
          kI.texto,
        ) &&
        naoGravou(kI.texto),
      `${kI.ms} ms: ${kI.texto}`,
    );
    const kT = await enviar(p, "Explique em poucas palavras o que é uma API.");
    registrar(
      "inédito: explicação de tecnologia com conhecimento geral, sem citar empresas",
      /API/i.test(kT.texto) &&
        !/Nooo|Netviu|Vincis|Jaaa|ecossistema|não tenho acesso/i.test(
          corpo(kT.texto),
        ) &&
        naoGravou(kT.texto),
      `${kT.ms} ms: ${kT.texto}`,
    );
    const kD = await enviar(
      p,
      "Estou pensando em gravar um podcast sobre tecnologia. O que você acha da ideia?",
    );
    registrar(
      "inédito: discussão de ideia pessoal, sem gravar e sem empresas",
      naoGravou(kD.texto) &&
        !/Nooo|Netviu|Vincis|Jaaa|ecossistema/i.test(corpo(kD.texto)) &&
        corpo(kD.texto).length > 40,
      `${kD.ms} ms: ${kD.texto}`,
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
    await respeitarLimite(p);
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
