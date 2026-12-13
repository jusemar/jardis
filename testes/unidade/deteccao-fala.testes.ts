// Fim da fala no painel: pausas naturais, retomada, voz já no clique e frase que parou no meio. O áudio é
// simulado a partir da fala sintética dos testes e2e (nenhum microfone, nenhum modelo).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

import {
  DetectorDeFala,
  esperaMaximaDaFrase,
  fraseIncompleta,
} from "@/features/conversas/lib/deteccao-fala";

const TAXA = 24000;
const bytes = readFileSync("testes/e2e/fixtures/pausas-naturais.wav");
const amostras = Array.from({ length: (bytes.length - 44) >> 1 }, (_, i) =>
  bytes.readInt16LE(44 + i * 2),
);
const fala = (de: number, ate: number, volume = 1) =>
  amostras.slice(de * TAXA, ate * TAXA).map((v) => (v / 32768) * volume);
const silencio = (s: number) => new Array<number>(Math.round(s * TAXA)).fill(0);
let semente = 7;
const comRuido = (d: number[], nivel: number) =>
  d.map((v) => {
    semente = (semente * 16807) % 2147483647;
    return v + ((semente / 2147483647) * 2 - 1) * nivel;
  });

/** Passa o áudio pelo detector em quadros de 50 ms e devolve os eventos com o instante (s). */
function eventos(audio: number[], silencioMs = 2000) {
  const d = new DetectorDeFala(silencioMs);
  const r: { t: number; tipo: string }[] = [];
  const n = TAXA * 0.05;
  for (let i = n; i <= audio.length; i += n) {
    const j = audio.slice(Math.max(0, i - 2048), i);
    const e = d.quadro(Math.sqrt(j.reduce((s, v) => s + v * v, 0) / j.length));
    if (e) r.push({ t: i / TAXA, tipo: e });
  }
  return r;
}
const A = [0.75, 2.75] as const;
const B = [4.2, 6.1] as const;
const C = [7.5, 10.4] as const;

describe("detector de fala", () => {
  test("Pausado (2 s): pausas de ~1,6 s não encerram; uma única pausa final, ~2 s depois da fala", () => {
    for (const volume of [1, 0.5, 0.25]) {
      const audio = [
        ...silencio(0.5),
        ...fala(...A, volume),
        ...silencio(1.5),
        ...fala(...B, volume * 0.6),
        ...silencio(1.5),
        ...fala(...C, volume),
        ...silencio(6),
      ];
      const r = eventos(audio);
      assert.deepEqual(
        r.map((e) => e.tipo),
        ["fala", "pausa"],
        `volume ${volume}`,
      );
      const fim = audio.length / TAXA - 6;
      assert.ok(r[1]!.t > fim + 1.2 && r[1]!.t < fim + 2.2, `${r[1]!.t}`);
    }
  });
  test("quem já chega falando no clique é ouvido, mesmo com trechos baixos (antes: “nenhuma fala”)", () => {
    for (const volume of [1, 0.4, 0.25]) {
      const r = eventos([
        ...fala(...A, volume),
        ...silencio(1),
        ...fala(...B, volume * 0.6),
        ...silencio(1),
        ...fala(...C, volume),
        ...silencio(4),
      ]);
      assert.deepEqual(
        r.map((e) => e.tipo),
        ["fala", "pausa"],
        `volume ${volume}`,
      );
      assert.ok(r[0]!.t < 1 && r[1]!.t > 8.8);
    }
  });
  test("ruído de fundo constante: não vira fala nem impede o fim", () => {
    assert.deepEqual(eventos(comRuido(silencio(6), 0.01)), []);
    const r = eventos(
      comRuido(
        [
          ...silencio(0.8),
          ...fala(...A),
          ...silencio(1.5),
          ...fala(...C),
          ...silencio(5),
        ],
        0.01,
      ),
    );
    assert.deepEqual(
      r.map((e) => e.tipo),
      ["fala", "pausa"],
    );
  });
  test("retomada depois da pausa avisada: volta a ouvir e avisa outra pausa no fim", () => {
    const r = eventos([
      ...silencio(0.5),
      ...fala(...A),
      ...silencio(3),
      ...fala(...C),
      ...silencio(4),
    ]);
    assert.deepEqual(
      r.map((e) => e.tipo),
      ["fala", "pausa", "fala", "pausa"],
    );
  });
  test("fala contínua e mais baixa no fim não conta como silêncio", () => {
    const r = eventos([
      ...fala(...A),
      ...fala(...C),
      ...fala(...B, 0.4),
      ...fala(...A, 0.4),
      ...silencio(4),
    ]);
    assert.deepEqual(
      r.map((e) => e.tipo),
      ["fala", "pausa"],
    );
  });
  test("Rápido e Normal encerram nas pausas deles; quadro atrasado não vale por segundos", () => {
    const audio = [
      ...fala(...A),
      ...silencio(1.2),
      ...fala(...C),
      ...silencio(4),
    ];
    assert.ok(eventos(audio, 800).some((e) => e.tipo === "pausa" && e.t < 3.3));
    assert.ok(!eventos(audio, 1500).some((e) => e.tipo === "pausa" && e.t < 6));
    const d = new DetectorDeFala(2000);
    for (let i = 0; i < 12; i++) d.quadro(0.1);
    assert.equal(d.quadro(0, 5000), null);
  });
});

describe("frase que parou no meio", () => {
  test("incompletas: continua ouvindo", () => {
    for (const t of [
      "Eu quero os distribuidores de...",
      "Eu quero os distribuidores de",
      "Eu quero distribuidoras de ração para",
      "ração para cães, na",
      "eu quero saber se",
      "placa-mãe, HD,",
    ])
      assert.equal(fraseIncompleta(t), true, t);
  });
  test("completas: envia", () => {
    for (const t of [
      "Eu quero distribuidoras de ração para cães, na cidade de Contagem.",
      "e forneça distribuidores.",
      "Para quê?",
      "Bom dia",
      "",
    ])
      assert.equal(fraseIncompleta(t), false, t);
  });
  test("a espera por uma frase incompleta tem limite", () => {
    assert.equal(esperaMaximaDaFrase(2000), 6000);
    assert.equal(esperaMaximaDaFrase(5000), 8000);
  });
});
