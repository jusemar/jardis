// Formato das notas do Jardis no Obsidian: renderização e leitura PURAS (sem disco e sem banco).
// A nota é endereçada pelo `jardis_id` (identidade estável); só duas seções são editáveis pelo
// proprietário: "Dados" (uma linha `- Rótulo: valor` por informação) e "Anotações do proprietário".
import { createHash } from "node:crypto";

export const SECAO_DADOS = "Dados";
export const SECAO_ANOTACOES = "Anotações do proprietário";
export const SEPARADOR_OBJETO = " · ";

export type LinkNota = { caminho: string; nome: string };

export type NotaEntidade = {
  id: string;
  tipo: string;
  rotuloTipo: string;
  contexto: { slug: string; nome: string };
  nome: string;
  apelidos: string[];
  identificadores: Record<string, string>;
  versao: number;
  atualizadoEm: Date;
  origem: string;
  confirmacao: string;
  empresa: LinkNota;
  /** Linhas editáveis: rótulo (com o produto, quando houver) → valor. */
  dados: Array<{ rotulo: string; valor: string }>;
  /** Relações tipadas (também em propriedades do frontmatter, para o grafo estruturado). */
  relacoes: Array<{
    rotulo: string;
    chave: string;
    alvo: LinkNota;
    detalhe?: string;
  }>;
  proveniencia: string[];
  historico: string[];
  anotacoes: string;
};

export function hashTexto(texto: string) {
  return createHash("sha256").update(texto).digest("hex");
}

/** Nome de arquivo seguro no Windows/Obsidian (sem \ / : * ? " < > | # ^ [ ]). */
export function nomeDeArquivo(nome: string) {
  const limpo = nome
    .replace(/[\\/:*?"<>|#^[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/, "")
    .slice(0, 100);
  return limpo || "Sem nome";
}

/** Link com caminho completo (sem ambiguidade entre empresas) e nome de exibição. */
export function link(l: LinkNota) {
  return `[[${l.caminho.replace(/\.md$/, "")}|${l.nome.replace(/[|[\]]/g, " ")}]]`;
}

const aspas = (s: string) => JSON.stringify(s);

export function renderizarNota(n: NotaEntidade): {
  conteudo: string;
  dados: Record<string, string>;
} {
  const fm: string[] = [
    "---",
    `jardis_id: ${n.id}`,
    `tipo: ${n.tipo}`,
    `empresa: ${n.contexto.slug}`,
    `nome: ${aspas(n.nome)}`,
  ];
  const apelidos = n.apelidos.filter((a) => a !== n.nome);
  if (apelidos.length)
    fm.push("aliases:", ...apelidos.map((a) => `  - ${aspas(a)}`));
  for (const [k, v] of Object.entries(n.identificadores))
    fm.push(`${k}: ${aspas(v)}`);
  // Relações tipadas como propriedades (o grafo do Obsidian também desenha links de propriedades).
  const porChave = new Map<string, string[]>();
  for (const r of n.relacoes)
    porChave.set(r.chave, [
      ...(porChave.get(r.chave) ?? []),
      aspas(link(r.alvo)),
    ]);
  for (const [k, links] of porChave)
    fm.push(`${k}:`, ...links.map((l) => `  - ${l}`));
  fm.push(
    `empresa_nota: ${aspas(link(n.empresa))}`,
    `versao: ${n.versao}`,
    `atualizado_em: ${n.atualizadoEm.toISOString()}`,
    `origem: ${n.origem}`,
    `confirmacao: ${n.confirmacao}`,
    "gerado_por: jardis",
    "---",
  );
  const dados: Record<string, string> = {};
  for (const d of n.dados) dados[d.rotulo] = d.valor;
  const corpo = [
    "",
    `# ${n.nome}`,
    "",
    `> [!info] ${n.rotuloTipo} da ${n.contexto.nome} — nota mantida pelo Jardis (fonte oficial: PostgreSQL)`,
    "> Para corrigir, edite os valores em **Dados** (uma linha `- Rótulo: valor`) ou escreva em **Anotações do proprietário**.",
    "> O Jardis incorpora a correção, guarda o valor anterior no histórico e reorganiza a nota. Para excluir, apague a nota",
    "> (ela é arquivada, com histórico) ou adicione a propriedade `excluir: sim`.",
    "",
    `## ${SECAO_DADOS}`,
    ...(n.dados.length
      ? n.dados.map((d) => `- ${d.rotulo}: ${d.valor}`)
      : ["- (nenhum dado registrado)"]),
    "",
    "## Relacionamentos",
    `- Empresa: ${link(n.empresa)}`,
    ...n.relacoes.map(
      (r) =>
        `- ${r.rotulo}: ${link(r.alvo)}${r.detalhe ? ` — ${r.detalhe}` : ""}`,
    ),
    "",
    "## Proveniência",
    ...(n.proveniencia.length ? n.proveniencia.map((p) => `- ${p}`) : ["- —"]),
    "",
    "## Histórico",
    ...(n.historico.length ? n.historico.map((h) => `- ${h}`) : ["- —"]),
    "",
    `## ${SECAO_ANOTACOES}`,
    n.anotacoes.trim(),
    "",
  ];
  return { conteudo: `${fm.join("\n")}\n${corpo.join("\n")}`, dados };
}

export type NotaLida = {
  propriedades: Record<string, string>;
  dados: Record<string, string> | null;
  anotacoes: string | null;
  /** Texto livre fora das seções conhecidas (nota criada pelo proprietário). */
  livre: string;
};

/** Lê uma nota (do Jardis ou criada pelo proprietário). Tolerante a CRLF e a frontmatter ausente. */
export function lerNota(conteudo: string): NotaLida {
  const texto = conteudo.replace(/\r\n/g, "\n").replace(/^﻿/, "");
  const propriedades: Record<string, string> = {};
  let resto = texto;
  const fm = texto.match(/^---\n([\s\S]*?)\n---\n?/);
  if (fm) {
    resto = texto.slice(fm[0].length);
    for (const linha of fm[1].split("\n")) {
      const m = linha.match(/^([A-Za-z_][\w-]*):\s*(.*)$/);
      if (m) propriedades[m[1]] = m[2].replace(/^"(.*)"$/, "$1").trim();
    }
  }
  const secoes = new Map<string, string[]>();
  const livre: string[] = [];
  let atual: string | null = null;
  for (const linha of resto.split("\n")) {
    const h = linha.match(/^##\s+(.+?)\s*$/);
    if (h) {
      atual = h[1];
      secoes.set(atual, []);
      continue;
    }
    if (/^#\s/.test(linha) && !atual) continue; // título
    if (atual) secoes.get(atual)!.push(linha);
    else if (!linha.startsWith(">")) livre.push(linha);
  }
  let dados: Record<string, string> | null = null;
  const linhasDados = secoes.get(SECAO_DADOS);
  if (linhasDados) {
    dados = {};
    for (const l of linhasDados) {
      const m = l.match(/^\s*[-*]\s+(.+?):\s+(.+?)\s*$/);
      if (m && !/^\(nenhum dado/.test(m[1])) dados[m[1].trim()] = m[2].trim();
      // Texto do proprietário dentro de "Dados" que não é "- Rótulo: valor" não se perde: vira texto livre.
      else if (l.trim() && !m && !/^\s*[-*]\s+\(nenhum dado/.test(l))
        livre.push(l);
    }
  }
  const anotacoes = secoes.has(SECAO_ANOTACOES)
    ? secoes.get(SECAO_ANOTACOES)!.join("\n").trim()
    : null;
  return { propriedades, dados, anotacoes, livre: livre.join("\n").trim() };
}

/** Separa "Produto · Rótulo" de "Rótulo". */
export function separarRotulo(rotulo: string): {
  objeto: string | null;
  atributo: string;
} {
  const i = rotulo.lastIndexOf(SEPARADOR_OBJETO.trim());
  if (i < 0) return { objeto: null, atributo: rotulo.trim() };
  return {
    objeto: rotulo.slice(0, i).trim() || null,
    atributo: rotulo.slice(i + 1).trim(),
  };
}
