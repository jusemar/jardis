// Executa o build informado em porta exclusiva, usando somente jardis_testes.
// Ex.: npx tsx testes/e2e/home.e2e.ts <diretório do build Next> [executável Chromium]
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:net";
import { resolve } from "node:path";
import { setTimeout as esperar } from "node:timers/promises";

import { and, eq, gte, inArray } from "drizzle-orm";
import { type Browser, chromium } from "playwright-core";

import {
  contextos,
  conversas,
  entidades,
  mensagens,
  perfisPlataforma,
  registrosAuditoria,
} from "@/db/schema";
import { criarAuth } from "@/features/autenticacao/lib/criar-auth";

import { admin, criarUsuario, limpar } from "../integracao/apoio";

async function verificar() {
  const diretorio = process.argv[2];
  assert.ok(diretorio, "Informe o diretório que contém .next/BUILD_ID.");
  const conexao = process.env.DATABASE_URL_TESTES!;
  for (const url of [conexao, process.env.DATABASE_URL_MIGRACOES_TESTES!]) {
    assert.equal(new URL(url).pathname, "/jardis_testes");
  }
  const reserva = createServer().listen(0, "127.0.0.1");
  await once(reserva, "listening");
  const endereco = reserva.address();
  assert.ok(endereco && typeof endereco !== "string");
  const porta = String(endereco.port);
  await new Promise<void>((resolver) => reserva.close(() => resolver()));
  const base = "http://127.0.0.1:" + porta;
  const servidor = spawn(
    process.execPath,
    [
      require.resolve("next/dist/bin/next"),
      "start",
      "-H",
      "127.0.0.1",
      "-p",
      porta,
    ],
    {
      cwd: resolve(diretorio),
      env: {
        ...process.env,
        DATABASE_URL: conexao,
        BETTER_AUTH_URL: base,
        BETTER_AUTH_SECRET: randomUUID() + randomUUID(),
        JARDIS_AGENTES: "desligado",
        JARDIS_OBSIDIAN: "desligado",
        NEXT_TELEMETRY_DISABLED: "1",
        HF_HUB_OFFLINE: "1",
      },
      stdio: ["ignore", "ignore", "inherit"],
    },
  );
  const encerrado = once(servidor, "exit");
  let navegador: Browser | undefined;
  const escopos: string[] = [];
  let usuario: string | undefined;
  try {
    for (let i = 0; i < 100; i++) {
      assert.equal(servidor.exitCode, null, "Servidor de teste encerrou");
      if ((await fetch(base).catch(() => null))?.ok) break;
      await esperar(150);
    }
    const sufixo = randomUUID();
    for (const prefixo of ["home", "outro"]) {
      const [ctx] = await admin.db
        .insert(contextos)
        .values({
          slug: prefixo + "-" + sufixo,
          nome: prefixo + " fictício",
          tipo: "empresa",
        })
        .returning();
      escopos.push(ctx.id);
      await admin.db.insert(entidades).values({
        contextoId: ctx.id,
        tipo: "fornecedor",
        nome: prefixo + " fornecedor fictício",
        chave: sufixo,
        origem: "sistema",
        confirmacao: "verificado",
      });
    }
    const slug = "home-" + sufixo;
    usuario = await criarUsuario("usuario_autorizado", [
      { slug, papel: "colaborador" },
    ]);
    const senha = randomUUID();
    const ctx = await criarAuth(admin.db).$context;
    await ctx.internalAdapter.linkAccount({
      userId: usuario,
      accountId: usuario,
      providerId: "credential",
      password: await ctx.password.hash(senha),
    });
    navegador = await chromium.launch({
      executablePath: process.argv[3],
      args: [
        "--use-fake-device-for-media-stream",
        "--use-fake-ui-for-media-stream",
        "--use-file-for-fake-audio-capture=" +
          resolve("testes/e2e/fixtures/voz-curta.wav"),
      ],
    });
    const navegadorCtx = await navegador.newContext({
      permissions: ["microphone"],
      viewport: { width: 1366, height: 840 },
    });
    const pagina = await navegadorCtx.newPage();
    const erros: string[] = [];
    pagina.on("pageerror", (e) => erros.push(e.message));
    const rede: string[] = [];
    pagina.on("request", (r) => rede.push(new URL(r.url()).pathname));
    await pagina.addInitScript({
      content: `
      window.capturas = []; window.audios = 0; window.legendasServidor = [];
      const buscar = window.fetch.bind(window);
      window.fetch = async (...args) => {
        const r = await buscar(...args);
        if (r.url.endsWith("/api/conversas/fluxo") && r.ok) {
          void (async () => {
            let sobra = "";
            for await (const trecho of r.clone().body.pipeThrough(new TextDecoderStream())) {
              const linhas = (sobra + trecho).split("\\n");
              sobra = linhas.pop();
              for (const linha of linhas) {
                if (!linha.trim()) continue;
                const evento = JSON.parse(linha);
                if (evento.tipo === "audio") window.legendasServidor.push(evento.texto);
              }
            }
          })().catch(() => {});
        }
        return r;
      };
      const obterMicrofone = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async dados => {
        const stream = await obterMicrofone(dados);
        window.capturas.push(stream);
        return stream;
      };
      window.addEventListener("jardis:audio-inicio", () => window.audios++);
    `,
    });
    await pagina.goto(base);
    await pagina
      .getByRole("heading", { name: "Olá, eu sou o Jardis." })
      .waitFor();
    const esfera = pagina.locator("canvas.esfera");
    await pagina.waitForFunction(
      () =>
        (document.querySelector<HTMLCanvasElement>("canvas.esfera")?.width ??
          0) > 300,
    );
    const a = await esfera.evaluate((el: HTMLCanvasElement) => el.toDataURL());
    await esperar(140);
    assert.notEqual(
      await esfera.evaluate((el: HTMLCanvasElement) => el.toDataURL()),
      a,
    );
    await pagina.emulateMedia({ reducedMotion: "reduce" });
    await esperar(150);
    const parado = await esfera.evaluate((el: HTMLCanvasElement) =>
      el.toDataURL(),
    );
    await esperar(130);
    assert.equal(
      await esfera.evaluate((el: HTMLCanvasElement) => el.toDataURL()),
      parado,
    );
    assert.ok(
      !rede.some(
        (p) => p.startsWith("/api/conversas") || p.startsWith("/api/voz"),
      ),
    );
    assert.equal(
      await pagina.evaluate(
        () =>
          (window as typeof window & { capturas: MediaStream[] }).capturas
            .length,
      ),
      0,
    );
    assert.equal(
      (
        await pagina.request.post(base + "/api/conversas/fluxo", { data: {} })
      ).status(),
      401,
    );
    assert.equal(
      (
        await pagina.request.get(
          base + "/api/voz/mensagens/" + randomUUID() + "?contexto=geral",
        )
      ).status(),
      401,
    );
    await pagina
      .getByRole("button", { name: "Entrar para usar o microfone" })
      .click();
    await pagina.getByRole("dialog").waitFor();
    await pagina.keyboard.press("Escape");
    await pagina.getByRole("button", { name: "Entrar", exact: true }).click();
    await pagina.getByLabel("E-mail").fill(usuario + "@exemplo.invalid");
    await pagina.getByLabel("Senha").fill(senha);
    await pagina
      .getByRole("dialog")
      .getByRole("button", { name: "Entrar", exact: true })
      .click();
    const campo = pagina.getByRole("textbox", {
      name: "Mensagem para o Jardis",
    });
    await campo.waitFor();
    assert.equal(pagina.url(), base + "/");
    assert.deepEqual(await pagina.locator("select option").allTextContents(), [
      "home fictício",
    ]);
    console.log(
      "OK visita pública, animação, movimento reduzido, APIs protegidas e login na Home",
    );
    const enviar = async (texto: string) => {
      await campo.fill(texto);
      await pagina
        .getByRole("button", { name: "Enviar mensagem", exact: true })
        .click();
    };
    await enviar("Jardis, abra meus fornecedores.");
    await pagina
      .getByText("home fornecedor fictício", { exact: false })
      .waitFor();
    assert.ok(
      !(await pagina.locator("aside").innerText()).includes(
        "outro fornecedor fictício",
      ),
    );
    await pagina.getByRole("button", { name: "Fechar painel" }).click();
    for (const contexto of ["geral", "outro-" + sufixo]) {
      const r = await pagina.request.post(base + "/api/conversas/fluxo", {
        data: {
          contexto,
          conversaId: null,
          texto: "Quanto é 2 + 2?",
          origem: "texto",
        },
      });
      assert.equal(r.status(), 400);
      assert.match((await r.json()).erro, /Acesso negado/);
    }
    await pagina.setViewportSize({ width: 390, height: 844 });
    await pagina.route(
      "**/",
      async (rota) => {
        const original = await rota.fetch();
        const html = (await original.text()).replace(
          "<head>",
          "<head><script>HTMLCanvasElement.prototype.getContext = () => null;</script>",
        );
        await rota.fulfill({ response: original, body: html });
      },
      { times: 1 },
    );
    await pagina.reload();
    assert.equal(
      await pagina
        .locator("canvas.esfera")
        .evaluate((el: HTMLCanvasElement) => el.getContext("2d")),
      null,
    );
    assert.ok(
      await pagina.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await enviar("Quanto é dois mais dois?");
    await pagina.getByRole("button", { name: "Ver conversa" }).click();
    await pagina.waitForFunction(
      () =>
        Array.from(document.querySelectorAll("aside article")).some(
          (a) =>
            a.querySelector("small")?.textContent?.startsWith("Jardis") &&
            a.querySelector("p")?.textContent,
        ),
      null,
      { timeout: 150000 },
    );
    await pagina
      .locator('[data-estado="disponivel"]')
      .waitFor({ timeout: 150000 });
    const [fio] = await admin.db
      .select()
      .from(conversas)
      .where(eq(conversas.usuarioId, usuario));
    assert.ok(fio);
    const primeira = await admin.db
      .select()
      .from(mensagens)
      .where(eq(mensagens.conversaId, fio.id));
    assert.ok(
      primeira.some(
        (m) =>
          m.papel === "assistente" &&
          m.estado === "concluida" &&
          m.conteudo.trim(),
      ),
    );
    const mensagemTabela = primeira.find(
      (m) => m.papel === "assistente" && m.estado === "concluida",
    )!;
    await admin.db
      .update(mensagens)
      .set({
        conteudo:
          "| Item | Quantidade |\n| --- | ---: |\n| Caderno fictício | 4 |",
      })
      .where(eq(mensagens.id, mensagemTabela.id));
    await pagina.reload();
    await pagina.getByRole("button", { name: "Ver conversa" }).click();
    await pagina
      .getByRole("button", { name: "Copiar resposta" })
      .last()
      .waitFor();
    await pagina.setViewportSize({ width: 1366, height: 840 });
    const lateral = pagina.locator(".painel-home");
    const largura = (await lateral.boundingBox())!.width;
    await pagina
      .getByRole("separator", { name: "Largura do painel" })
      .press("ArrowLeft");
    assert.ok((await lateral.boundingBox())!.width > largura);
    await pagina.getByRole("button", { name: "Expandir", exact: true }).click();
    await pagina.getByRole("button", { name: "Restaurar largura" }).click();
    await pagina
      .getByRole("button", { name: "Copiar resposta" })
      .last()
      .click();
    await pagina.getByText("Copiado", { exact: true }).waitFor();
    for (const width of [1366, 390]) {
      await pagina.setViewportSize({ width, height: 844 });
      const tabela = lateral.getByRole("table");
      await tabela.getByRole("cell", { name: "Caderno fictício" }).waitFor();
      assert.ok(
        await pagina.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      if (process.env.JARDIS_CAPTURAS)
        await pagina.screenshot({
          path: resolve(
            process.env.JARDIS_CAPTURAS,
            `home-tabela-${width}.png`,
          ),
        });
    }
    await pagina
      .getByRole("button", { name: "Ouvir", exact: true })
      .last()
      .click();
    await pagina.waitForFunction(
      () => (window as typeof window & { audios: number }).audios > 0,
      null,
      { timeout: 150000 },
    );
    await pagina.getByRole("button", { name: "Parar áudio" }).last().click();
    await pagina.evaluate(() => {
      (window as typeof window & { audios: number }).audios = 0;
    });
    console.log(
      "OK fornecedores e isolamento, celular e texto gravado sem Canvas",
    );
    await pagina.getByRole("button", { name: "Fechar painel" }).click();
    await pagina.getByRole("button", { name: "Falar com o Jardis" }).click();
    await pagina.waitForFunction(
      () => (window as typeof window & { audios: number }).audios > 0,
      null,
      { timeout: 150000 },
    );
    await pagina.waitForFunction(() => {
      const visivel = document
        .querySelector(".legenda-fala")
        ?.textContent?.trim();
      return (
        !!visivel &&
        (
          window as typeof window & { legendasServidor: string[] }
        ).legendasServidor.includes(visivel)
      );
    });
    assert.ok(
      await pagina.evaluate(() =>
        (window as typeof window & { capturas: MediaStream[] }).capturas.every(
          (s) => s.getTracks().every((t) => t.readyState === "ended"),
        ),
      ),
    );
    await pagina.waitForFunction(
      () =>
        (window as typeof window & { capturas: MediaStream[] }).capturas
          .length >= 2,
      null,
      { timeout: 150000 },
    );
    await pagina
      .locator('[data-estado="respondendo"]')
      .waitFor({ timeout: 150000 });
    await pagina
      .getByRole("button", { name: "Interromper resposta ou gravação" })
      .click();
    await pagina.locator('[data-estado="escutando"]').waitFor();
    await pagina
      .getByRole("button", { name: "Encerrar voz", exact: true })
      .click();
    await pagina.getByRole("button", { name: "Falar com o Jardis" }).waitFor();
    assert.ok(
      await pagina.evaluate(() =>
        (window as typeof window & { capturas: MediaStream[] }).capturas.every(
          (s) => s.getTracks().every((t) => t.readyState === "ended"),
        ),
      ),
    );
    assert.ok(
      (
        await admin.db
          .select()
          .from(mensagens)
          .where(eq(mensagens.conversaId, fio.id))
      ).some(
        (m) => m.papel === "usuario" && m.origem === "voz" && m.conteudo.trim(),
      ),
    );
    console.log(
      "OK microfone, transcrição real, Kokoro audível pelo player e interrupção",
    );
    await pagina.route("**/api/conversas/fluxo", (r) =>
      r.abort("internetdisconnected"),
    );
    await enviar("Quanto é cinco mais três?");
    await pagina.locator('[data-estado="erro"]').waitFor();
    await pagina.unroute("**/api/conversas/fluxo");
    const recebeuInicio = pagina.waitForResponse((r) =>
      r.url().endsWith("/api/conversas/fluxo"),
    );
    await enviar("Quais são cinquenta exemplos de palavras em português?");
    const inicio = await recebeuInicio;
    assert.equal(
      inicio.status(),
      200,
      inicio.ok() ? undefined : await inicio.text(),
    );
    await pagina
      .getByRole("button", { name: "Interromper resposta ou gravação" })
      .click();
    await pagina.locator('[data-estado="interrompido"]').waitFor();
    let interrompida = false;
    for (let i = 0; i < 100 && !interrompida; i++) {
      const linhas = await admin.db
        .select()
        .from(mensagens)
        .where(eq(mensagens.conversaId, fio.id));
      interrompida = linhas.some(
        (m) =>
          m.papel === "assistente" &&
          m.estado === "interrompida" &&
          m.origem === "texto",
      );
      if (!interrompida) await esperar(150);
    }
    assert.ok(
      interrompida,
      "Interrupção da geração deve ser persistida pelo servidor",
    );
    console.log(
      "OK erro de rede simulado, nova tentativa e interrupção confirmada no PostgreSQL",
    );
    await enviar("Jardis, abra o painel administrativo.");
    await pagina.waitForURL(base + "/admin");
    await pagina.goBack();
    await campo.waitFor();
    await pagina
      .getByRole("button", { name: "Histórico", exact: true })
      .click();
    await pagina
      .locator(".registro")
      .filter({ hasText: "Quanto é dois mais dois?" })
      .click();
    await pagina.getByRole("heading", { name: "Conversa" }).waitFor();
    assert.equal(
      (
        await admin.db
          .select()
          .from(conversas)
          .where(eq(conversas.usuarioId, usuario))
      ).length,
      1,
    );
    if (process.env.JARDIS_COMPARAR === "1") {
      const home = await navegadorCtx.newPage();
      const painelAdmin = await navegadorCtx.newPage();
      await Promise.all([
        home.goto(base),
        painelAdmin.goto(base + "/admin/conversas"),
      ]);
      const perguntas = [
        "Olá, tudo bem?",
        "Podemos conversar sobre assuntos variados?",
        "Por que o céu é azul?",
        "Explique a diferença entre inteligência artificial e automação.",
        "Quero conversar sobre uma ideia de negócio.",
        "O que você sabe sobre meus projetos?",
        "Você consegue pesquisar informações atualizadas?",
        "Mostre meus fornecedores.",
        "Jardis, abra o painel administrativo.",
      ];
      for (const pergunta of perguntas) {
        for (const [nome, tela] of [
          ["Home", home],
          ["Admin", painelAdmin],
        ] as const) {
          const entrada = tela.getByRole("textbox", {
            name: "Mensagem para o Jardis",
          });
          await entrada.fill(pergunta);
          const atalhoHome = nome === "Home" && pergunta === perguntas.at(-1);
          const enviadoEm = new Date();
          const fluxo = atalhoHome
            ? null
            : tela.waitForResponse((r) =>
                r.url().endsWith("/api/conversas/fluxo"),
              );
          await tela
            .getByRole("button", { name: "Enviar mensagem", exact: true })
            .click();
          if (fluxo) {
            const r = await fluxo;
            assert.equal(r.status(), 200);
            assert.equal(r.request().postDataJSON().contexto, slug);
            let respostaGerada: string | undefined;
            for (
              let tentativa = 0;
              tentativa < 300 && !respostaGerada;
              tentativa++
            ) {
              const registros = await admin.db
                .select({ mensagem: mensagens })
                .from(mensagens)
                .innerJoin(conversas, eq(mensagens.conversaId, conversas.id))
                .where(
                  and(
                    eq(conversas.usuarioId, usuario),
                    gte(mensagens.criadoEm, enviadoEm),
                  ),
                );
              const perguntaGravada = registros.find(
                ({ mensagem }) =>
                  mensagem.papel === "usuario" &&
                  mensagem.conteudo === pergunta,
              );
              respostaGerada = registros.find(
                ({ mensagem }) =>
                  mensagem.papel === "assistente" &&
                  mensagem.conversaId === perguntaGravada?.mensagem.conversaId,
              )?.mensagem.conteudo;
              if (!respostaGerada) await esperar(300);
            }
            assert.ok(
              respostaGerada,
              `Resposta persistida para ${nome}: ${pergunta}`,
            );
            if (pergunta === "Mostre meus fornecedores.")
              assert.match(respostaGerada, /home fornecedor fictício/i);
            assert.doesNotMatch(respostaGerada, /outro fornecedor fictício/i);
            console.log(nome, pergunta, respostaGerada);
          } else {
            await home.waitForURL(base + "/admin");
          }
        }
      }
      await Promise.all([home.close(), painelAdmin.close()]);
      await admin.db
        .delete(registrosAuditoria)
        .where(eq(registrosAuditoria.usuarioId, usuario));
    }
    await admin.db
      .update(perfisPlataforma)
      .set({ ativo: false })
      .where(eq(perfisPlataforma.usuarioId, usuario));
    await pagina.reload();
    await pagina.getByText("Sua conta não possui acesso à conversa.").waitFor();
    assert.equal(await campo.count(), 0);
    assert.deepEqual(erros, []);
    console.log(
      "OK Admin, retorno na mesma conversa, revogação e ausência de erros no navegador",
    );
  } finally {
    await navegador?.close();
    servidor.kill("SIGTERM");
    await encerrado;
    if (usuario)
      await admin.db
        .delete(registrosAuditoria)
        .where(eq(registrosAuditoria.usuarioId, usuario));
    if (escopos.length)
      await admin.db.delete(contextos).where(inArray(contextos.id, escopos));
    await limpar();
  }
}
verificar().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
