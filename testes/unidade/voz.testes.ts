// Regras puras da voz e da formatação (sem rede): segmentação, limpeza para fala, Markdown seguro.
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { TextoMarkdown } from "@/features/conversas/components/texto-markdown";
import { SegmentadorFala } from "@/features/voz/lib/segmentador-fala";
import {
  contemEscritaNaoLatina,
  filtrarTranscricao,
  limparParaFala,
} from "@/features/voz/lib/tratamento-texto";

/** Simula o modelo entregando o texto em pedaços pequenos (como tokens). */
function segmentar(texto: string, pedaco = 3) {
  const s = new SegmentadorFala();
  const saida: string[] = [];
  const quandoSaiuPrimeiro: number[] = [];
  for (let i = 0; i < texto.length; i += pedaco) {
    const novos = s.adicionar(texto.slice(i, i + pedaco));
    if (novos.length && !quandoSaiuPrimeiro.length)
      quandoSaiuPrimeiro.push(i + pedaco);
    saida.push(...novos);
  }
  saida.push(...s.finalizar());
  return { saida, primeiroApos: quandoSaiuPrimeiro[0] ?? texto.length };
}

const normal = (t: string) => t.replace(/\s+/g, " ").trim();

describe("segmentação da fala", () => {
  const texto =
    "A capital do Brasil é Brasília. Ela foi inaugurada em 1960, no governo de Juscelino Kubitschek. O plano urbano é de Lúcio Costa. A cidade tem cerca de 3.5 milhões de habitantes.";

  test("o 1º segmento sai logo após a primeira frase (antes do fim do texto)", () => {
    const { saida, primeiroApos } = segmentar(texto);
    assert.equal(saida[0], "A capital do Brasil é Brasília.");
    assert.ok(primeiroApos < 40, `saiu após ${primeiroApos} caracteres`);
  });

  test("nada se perde e a ordem é mantida", () => {
    const { saida } = segmentar(texto);
    assert.equal(normal(saida.join(" ")), normal(texto));
    assert.ok(saida.every((s) => s.trim().length > 0));
  });

  test("número decimal não é cortado no ponto", () => {
    const { saida } = segmentar(texto);
    assert.ok(saida.some((s) => s.includes("3.5 milhões")));
  });

  test("frases curtas seguintes são agrupadas (fala contínua, sem cortes a cada palavra)", () => {
    const { saida } = segmentar(
      "Sim, claro. Posso ajudar. Diga o que precisa. Estou aqui. Pode falar à vontade, sem pressa nenhuma.",
    );
    assert.ok(saida.length <= 3, JSON.stringify(saida));
  });

  test("texto longo sem pontuação é cortado num espaço, dentro do limite", () => {
    const { saida } = segmentar("palavra ".repeat(120));
    assert.ok(saida.length > 1);
    assert.ok(saida.every((s) => s.length <= 240));
  });
});

describe("texto para a fala", () => {
  test("remove markdown, links, listas e outros alfabetos (só da fala)", () => {
    const t =
      "**Importante:** veja [o site](https://exemplo.invalid).\n- item um\n1. item dois\nСпасибо obrigado";
    assert.equal(
      limparParaFala(t),
      "Importante: veja o site. item um item dois obrigado",
    );
  });

  test("detecta escrita não latina", () => {
    assert.equal(contemEscritaNaoLatina("Olá, tudo bem?"), false);
    assert.equal(contemEscritaNaoLatina("Olá спасибо"), true);
    assert.equal(contemEscritaNaoLatina("Olá 你好"), true);
  });

  test("transcrição de silêncio ou legenda alucinada é descartada", () => {
    assert.equal(filtrarTranscricao(""), "");
    assert.equal(filtrarTranscricao("[BLANK_AUDIO]"), "");
    assert.equal(filtrarTranscricao("Legendas pela comunidade Amara.org"), "");
    assert.equal(filtrarTranscricao("Olá, Jardis."), "Olá, Jardis.");
  });
});

describe("Markdown seguro", () => {
  const html = (texto: string) =>
    renderToStaticMarkup(createElement(TextoMarkdown, { texto }));

  test("negrito, listas e código viram HTML (sem asteriscos literais)", () => {
    const h = html("**negrito** e *itálico*\n\n- um\n- dois\n\n`código`");
    assert.match(h, /<strong[^>]*>negrito<\/strong>/);
    assert.match(h, /<em>itálico<\/em>/);
    assert.match(h, /<li[^>]*>um<\/li>/);
    assert.match(h, /<code[^>]*>código<\/code>/);
    assert.doesNotMatch(h, /\*\*/);
  });

  test("HTML embutido, imagens e links javascript: não passam", () => {
    const h = html(
      '<img src=x onerror="alert(1)"> <script>alert(2)</script> ![i](http://exemplo.invalid/a.png) [clique](javascript:alert(3))',
    );
    assert.doesNotMatch(h, /<img|<script|onerror|javascript:/i);
  });

  test("link http(s) abre em nova aba sem acesso à página de origem", () => {
    assert.match(
      html("[site](https://exemplo.invalid)"),
      /target="_blank" rel="noopener noreferrer nofollow"/,
    );
  });
});
