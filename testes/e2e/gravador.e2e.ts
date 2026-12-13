// Captura do painel num navegador REAL com microfone simulado: pausas no meio da frase, retomada e envio
// único; depois, conversas inteiras por áudio (fala → captura → transcrição → decisão → ferramenta simulada →
// resposta falada), com a mesma decisão da versão digitada. Usa só serviços locais (Kokoro gera a fala, Whisper transcreve): sem login, banco, IA ou internet.
// Uso: NODE_OPTIONS=--conditions=react-server npx tsx --env-file=.env.local testes/e2e/gravador.e2e.ts <chrome-headless-shell>
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { build } from "esbuild";
import { chromium } from "playwright-core";

import { respostaPelosResultados } from "@/features/conversas/lib/pesquisa-conversa";
import type { ResultadoPesquisa } from "@/features/pesquisa/lib/tipos";
import { sintetizar, transcrever } from "@/features/voz/lib/servico-voz";

import { novaConversa } from "../../scripts/avaliacao/avaliar-conversa";

type Evento = { t: number; tipo: string; texto?: string };
const pasta = mkdtempSync(join(tmpdir(), "jardis-gravador-"));
let falhas = 0;

/** Amostras do WAV sintetizado (PCM 16 bits mono), sem os silêncios das pontas. */
async function falar(texto: string) {
  const b = Buffer.from(await sintetizar(texto));
  const taxa = b.readUInt32LE(24);
  const dados = b.subarray(b.indexOf("data") + 8);
  const a = Array.from({ length: dados.length >> 1 }, (_, i) =>
    dados.readInt16LE(i * 2),
  );
  const soa = (v: number) => Math.abs(v) > 300;
  return { taxa, amostras: a.slice(a.findIndex(soa), a.findLastIndex(soa)) };
}

async function gravar(nome: string, partes: (string | number)[]) {
  let taxa = 24000;
  const tudo: number[] = [];
  for (const p of partes) {
    if (typeof p === "number") {
      for (let i = 0; i < p * taxa; i++) tudo.push(0);
      continue;
    }
    const f = await falar(p);
    taxa = f.taxa;
    for (const v of f.amostras) tudo.push(v);
  }
  const b = Buffer.alloc(44 + tudo.length * 2);
  b.write("RIFF", 0);
  b.writeUInt32LE(b.length - 8, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(taxa, 24);
  b.writeUInt32LE(taxa * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(tudo.length * 2, 40);
  tudo.forEach((v, i) => b.writeInt16LE(v, 44 + i * 2));
  const arquivo = join(pasta, `${nome}.wav`);
  writeFileSync(arquivo, b);
  return arquivo;
}

async function main(exe: string) {
  const pacote = await build({
    entryPoints: ["testes/e2e/gravador-pagina.ts"],
    bundle: true,
    write: false,
    define: { "process.env.NODE_ENV": '"production"' },
  });
  const script = pacote.outputFiles[0]!.text.replace(
    /<\/script/g,
    "<\\/script",
  );

  async function cenario(
    nome: string,
    partes: (string | number)[],
    esperado: RegExp,
    opcoes: { cliqueEm?: number; duracao?: number } = {},
  ) {
    const arquivo = await gravar(nome, [...partes, 30]);
    const nav = await chromium.launch({
      executablePath: exe,
      args: [
        "--use-fake-ui-for-media-stream",
        "--use-fake-device-for-media-stream",
        `--use-file-for-fake-audio-capture=${arquivo}`,
      ],
    });
    const ctx = await nav.newContext({ permissions: ["microphone"] });
    const p = await ctx.newPage();
    // "localhost" só para o navegador liberar o microfone: a página é servida pelo próprio teste.
    await p.route("**/*", (r) =>
      r.fulfill({
        contentType: "text/html",
        body: `<div id="raiz"></div><script>${script}</script>`,
      }),
    );
    await p.exposeFunction("transcrever", async (base64: string) => {
      const audio = new Blob([Buffer.from(base64, "base64")], {
        type: "audio/webm",
      });
      return (await transcrever(audio, "webm", "Jardis")).texto;
    });
    await p.goto("http://localhost:1/");
    await p.click("button");
    if (opcoes.cliqueEm) {
      await p.waitForTimeout(opcoes.cliqueEm * 1000);
      await p.click("button");
    }
    await p.waitForTimeout((opcoes.duracao ?? 18) * 1000);
    const eventos = await p.evaluate(
      () => (window as unknown as { eventos: Evento[] }).eventos,
    );
    await nav.close();
    const envios = eventos.filter((e) => e.tipo === "envio");
    const ok = envios.length === 1 && esperado.test(envios[0]!.texto ?? "");
    if (!ok) falhas++;
    console.log(`${ok ? "PASS" : "FAIL"} ${nome}`);
    for (const e of eventos)
      console.log(`   ${e.t.toFixed(1)} s ${e.tipo}: ${e.texto ?? ""}`);
    return envios[0]?.texto ?? "";
  }

  const inicio = "Eu quero os distribuidores de";
  const resto = "ração para cães, na cidade de Contagem.";
  const inteira = /distribuidores de ração.*Contagem/is;
  await cenario("pausa-curta-1-5s", [0.6, inicio, 1.5, resto], inteira);
  await cenario("pausa-longa-3-5s-no-meio", [0.6, inicio, 3.5, resto], inteira);
  await cenario(
    "retoma-durante-a-conferencia",
    [
      0.6,
      "Eu quero distribuidoras de ração.",
      2.4,
      "Para cães, na cidade de Contagem.",
    ],
    /ração.*cães.*Contagem/is,
  );
  await cenario(
    "tres-pausas-e-fala-no-clique",
    [inicio, 1.7, "ração", 1.7, "para cães", 1.7, "na cidade de Contagem."],
    /ração.*Contagem/is,
  );
  await cenario(
    "frase-nunca-completada-envia-uma-vez",
    [0.6, inicio],
    /distribuidores/i,
  );
  await cenario(
    "clique-durante-a-conferencia-envia-uma-vez",
    [0.6, resto],
    /Contagem/i,
    { cliqueEm: 5.6, duracao: 8 },
  );

  // Conversas inteiras: cada turno é falado devagar e comparado com a mesma conversa digitada.
  const conversas: { turno: (string | number)[]; ouvir: RegExp }[][] = [
    [
      {
        turno: ["Quero distribuidores de pneus", 1.2, "em Contagem."],
        ouvir: /pneus.*contagem/is,
      },
      {
        turno: ["Na verdade,", 0.9, "eu quis dizer Uberaba."],
        ouvir: /beraba/i,
      },
      { turno: ["Só pneus de carro."], ouvir: /carro/i },
      {
        turno: [
          "Mudando de assunto,",
          1,
          "me explique por que as baleias cantam.",
        ],
        ouvir: /baleias/i,
      },
    ],
    [
      {
        turno: ["Quais museus eu posso visitar", 1.4, "em Ouro Preto?"],
        ouvir: /museus.*ouro preto/is,
      },
      { turno: ["E em Mariana?"], ouvir: /mariana/i },
      { turno: ["Quais abrem no domingo?"], ouvir: /domingo/i },
    ],
  ];
  const chave = (o: { acao: string; consulta?: string }) =>
    `${o.acao}: ${o.consulta ?? ""}`.toLowerCase();
  for (const [i, conversa] of conversas.entries()) {
    const falada = novaConversa();
    const digitada = novaConversa();
    for (const [j, { turno, ouvir }] of conversa.entries()) {
      const nome = `conversa-${i + 1}-turno-${j + 1}`;
      const ouvido = await cenario(nome, [0.6, ...turno], ouvir, {
        duracao: 11,
      });
      const porVoz = falada(ouvido);
      const porTexto = digitada(
        turno.filter((x) => typeof x === "string").join(" "),
      );
      const igual = chave(porVoz) === chave(porTexto);
      if (!igual) falhas++;
      console.log(
        `${igual ? "PASS" : "FAIL"} ${nome}: mesma decisão por voz e por texto — voz “${chave(porVoz)}”; texto “${chave(porTexto)}”`,
      );
      if (porVoz.acao !== "pesquisa") continue;
      // Ferramenta simulada e resposta falada: o áudio existe e diz o que está na tela.
      const resultado: ResultadoPesquisa = {
        posicao: 1,
        titulo: "Empresa Fictícia Horizonte",
        url: "https://ficticia.invalid/",
        descricao: "Resultado simulado.",
        data: null,
        mecanismo: "google",
        dominio: "ficticia.invalid",
        provedor: "serpapi",
      };
      const resposta = respostaPelosResultados(
        porVoz.consulta!,
        [resultado],
        null,
        true,
      );
      const audio = new Blob([await sintetizar(resposta)], {
        type: "audio/wav",
      });
      const dito = (await transcrever(audio, "wav", "Jardis")).texto;
      const falou = /fict[ií]cia (?:e )?horizonte/i.test(dito);
      if (!falou) falhas++;
      console.log(
        `${falou ? "PASS" : "FAIL"} ${nome}: resposta falada — ${dito}`,
      );
    }
  }
}

main(process.argv[2]!)
  .catch((e) => {
    falhas++;
    console.error(e);
  })
  .finally(() => {
    rmSync(pasta, { recursive: true, force: true });
    process.exit(falhas ? 1 : 0);
  });
