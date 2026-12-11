// Ancoragem dos resultados da OpenAI Web Search (PURO e testável): só vira candidato o que a PRÓPRIA
// ferramenta consultou ou citou. O texto do modelo é proposta; nome, URL ou cidade sem fonte são descartados.
import { z } from "zod";

import { MODELOS_VERIFICADOS } from "@/features/motores/constants/modelos-verificados";
import type { RespostaResponses } from "@/features/motores/lib/cliente-responses";

import { dominioDe } from "./tipos";

export const saidaWebSearch = z.object({
  empresas: z
    .array(
      z.object({
        nome: z.string().max(200),
        url: z.string().max(500),
        cidade: z.string().max(120).optional(),
        observacao: z.string().max(500).optional(),
      }),
    )
    .max(30),
});

export function modeloPesquisaPadrao(rota: "openai" | "vercel") {
  return MODELOS_VERIFICADOS.find((m) => m.chave === "luna")!.ids[rota]!;
}

/**
 * Candidatos ANCORADOS: URL do modelo cujo domínio aparece nas citações ou fontes da ferramenta; depois as
 * citações que o modelo não listou. Devolve também o que foi descartado (auditoria).
 */
export function candidatosAncorados(r: RespostaResponses, maximo: number) {
  const citados = new Map<string, { url: string; titulo: string | null }>();
  for (const c of r.citacoes)
    if (dominioDe(c.url) && !citados.has(dominioDe(c.url)))
      citados.set(dominioDe(c.url), { url: c.url, titulo: c.titulo });
  const consultados = new Set([
    ...citados.keys(),
    ...r.fontes.map(dominioDe).filter(Boolean),
  ]);
  let propostas: z.infer<typeof saidaWebSearch>["empresas"] = [];
  try {
    const p = saidaWebSearch.safeParse(JSON.parse(r.texto));
    if (p.success) propostas = p.data.empresas;
  } catch {
    propostas = [];
  }
  const aceitos: { titulo: string; url: string; resumo: string }[] = [];
  const descartados: { nome: string; url: string; motivo: string }[] = [];
  const vistos = new Set<string>();
  for (const e of propostas) {
    const d = dominioDe(e.url);
    if (!/^https?:\/\//.test(e.url) || !d) {
      descartados.push({ nome: e.nome, url: e.url, motivo: "URL inválida" });
      continue;
    }
    if (!consultados.has(d)) {
      descartados.push({
        nome: e.nome,
        url: e.url,
        motivo: "URL fora das fontes consultadas pela ferramenta",
      });
      continue;
    }
    if (vistos.has(d)) continue;
    vistos.add(d);
    // Resumo vazio de propósito: a proposta do modelo não é evidência; a página será lida pelo agente.
    aceitos.push({ titulo: e.nome, url: e.url, resumo: "" });
  }
  for (const [d, c] of citados) {
    if (vistos.has(d)) continue;
    vistos.add(d);
    aceitos.push({ titulo: c.titulo ?? d, url: c.url, resumo: "" });
  }
  return {
    aceitos: aceitos.slice(0, maximo),
    descartados,
    propostas: propostas.length,
  };
}
