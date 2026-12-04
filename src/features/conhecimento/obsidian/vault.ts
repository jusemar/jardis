import "server-only";

// Acesso ao vault integrado do PROPRIETÁRIO (representação exclusiva dele no Obsidian).
// Uma única trava por processo serializa sincronização e projeção (nunca dois escritores).
import { existsSync } from "node:fs";
import {
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  rmdir,
  stat,
  writeFile,
} from "node:fs/promises";
import path from "node:path";

import { ECOSSISTEMA } from "../constants/ecossistema";

/** Padrão de desenvolvimento: NTFS (o Obsidian do Windows vê as escritas do WSL em segundos; OBSIDIAN.md §3). */
export const VAULT_PADRAO =
  "/mnt/c/Users/Junior/Jardis-Vaults/Jardis-Conhecimento";

export function caminhoVault(): string | null {
  if (process.env.JARDIS_OBSIDIAN === "desligado") return null;
  const v = process.env.JARDIS_VAULT_PROPRIETARIO ?? VAULT_PADRAO;
  return existsSync(path.dirname(v)) ? v : null;
}

let fila: Promise<unknown> = Promise.resolve();
/** Executa operações no vault uma de cada vez (sincronização × projeção × CLI no mesmo processo). */
export function comTravaDoVault<T>(fn: () => Promise<T>): Promise<T> {
  const proxima = fila.then(fn, fn);
  fila = proxima.catch(() => undefined);
  return proxima;
}

/** Caminho relativo seguro (sem sair do vault). */
export function resolverNoVault(vault: string, relativo: string) {
  const alvo = path.resolve(vault, relativo);
  if (!alvo.startsWith(path.resolve(vault) + path.sep))
    throw new Error("Caminho fora do vault recusado.");
  return alvo;
}

export async function lerArquivo(
  vault: string,
  relativo: string,
): Promise<string | null> {
  try {
    return await readFile(resolverNoVault(vault, relativo), "utf8");
  } catch {
    return null;
  }
}

/** Escrita atômica (arquivo temporário + renomeação): o Obsidian nunca lê meia nota. */
export async function escreverArquivo(
  vault: string,
  relativo: string,
  conteudo: string,
) {
  const alvo = resolverNoVault(vault, relativo);
  await mkdir(path.dirname(alvo), { recursive: true });
  const tmp = path.join(
    path.dirname(alvo),
    `.${path.basename(alvo)}.jardis-tmp`,
  );
  await writeFile(tmp, conteudo, "utf8");
  await rename(tmp, alvo);
}

export async function removerArquivo(vault: string, relativo: string) {
  await rm(resolverNoVault(vault, relativo), { force: true });
  // Sem pastas vazias: sobe removendo as que ficaram vazias (rmdir falha se houver qualquer
  // arquivo — inclusive anotações do proprietário). A raiz do contexto ("Empresas/<Empresa>" ou
  // "Pessoal") é mantida.
  const partes = relativo.split("/").slice(0, -1);
  const raiz = partes[0] === "Empresas" ? 2 : 1;
  while (partes.length > raiz) {
    try {
      await rmdir(resolverNoVault(vault, partes.join("/")));
    } catch {
      break;
    }
    partes.pop();
  }
}

/** Lista as notas .md (relativas, com "/"), ignorando .obsidian, .trash, .git e pastas ocultas. */
export async function listarNotas(vault: string): Promise<string[]> {
  const saida: string[] = [];
  async function andar(dir: string, rel: string) {
    let itens;
    try {
      itens = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const i of itens) {
      if (i.name.startsWith(".")) continue;
      const r = rel ? `${rel}/${i.name}` : i.name;
      if (i.isDirectory()) await andar(path.join(dir, i.name), r);
      else if (i.isFile() && i.name.endsWith(".md")) saida.push(r);
    }
  }
  await andar(vault, "");
  return saida;
}

export async function existe(vault: string, relativo: string) {
  try {
    await stat(resolverNoVault(vault, relativo));
    return true;
  } catch {
    return false;
  }
}

/** Configuração mínima do Obsidian (cores por empresa no grafo). Só cria; nunca sobrescreve a do proprietário. */
export async function prepararVault(vault: string) {
  await mkdir(vault, { recursive: true });
  const grafo = path.join(vault, ".obsidian", "graph.json");
  if (existsSync(grafo)) return;
  const cores: Record<string, number> = {
    nooo: 0xf28c28,
    netviu: 0x2f80ed,
    vincis: 0x27ae60,
    jaaa: 0xeb5757,
    pessoal: 0x9b51e0,
  };
  const grupos = Object.keys(ECOSSISTEMA).map((slug) => ({
    query:
      slug === "pessoal"
        ? "path:Pessoal"
        : `path:"Empresas/${slug.charAt(0).toUpperCase()}${slug.slice(1)}"`,
    color: { a: 1, rgb: cores[slug] ?? 0x888888 },
  }));
  grupos.push({ query: "path:_Jardis", color: { a: 1, rgb: 0x999999 } });
  await mkdir(path.dirname(grafo), { recursive: true });
  await writeFile(
    grafo,
    JSON.stringify(
      { colorGroups: grupos, showTags: false, showAttachments: false },
      null,
      2,
    ),
    "utf8",
  );
}
