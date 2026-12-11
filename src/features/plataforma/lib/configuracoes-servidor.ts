import "server-only";

import { eq, sql } from "drizzle-orm";

import { type BancoJardis, comEscopo, type EscopoBanco } from "@/db/connection";
import { configuracoesPlataforma, credenciaisProvedores } from "@/db/schema";

import {
  type ChaveConfiguracao,
  CONFIGURACOES,
  lerValor,
  type ProvedorComCredencial,
  type ValorConfiguracao,
} from "../constants/configuracoes";
import { cifrarCom, decifrarCom, mascarar } from "./cifra";

// Configurações e credenciais no PostgreSQL, sempre no escopo de um usuário autenticado (RLS):
// leitura de configurações por qualquer usuário autenticado; alteração e credenciais só do proprietário.
// O texto das credenciais só é decifrado aqui, no servidor, no momento do uso — nunca vai ao navegador,
// a logs, a prompts ou ao Obsidian.

/** Escopo de plataforma (sem contexto de empresa) de um usuário. */
export function escopoPlataforma(usuarioId: string): EscopoBanco {
  return { usuarioId, contextoId: null, modo: "contexto" };
}

export async function lerConfiguracao<K extends ChaveConfiguracao>(
  usuarioId: string,
  chave: K,
  db?: BancoJardis,
): Promise<ValorConfiguracao<K>> {
  const [linha] = await comEscopo(
    escopoPlataforma(usuarioId),
    (tx) =>
      tx
        .select({ valor: configuracoesPlataforma.valor })
        .from(configuracoesPlataforma)
        .where(eq(configuracoesPlataforma.chave, chave)),
    db,
  );
  return lerValor(chave, linha?.valor);
}

/** Grava (validado). O RLS recusa quem não é proprietário. */
export async function salvarConfiguracao<K extends ChaveConfiguracao>(
  usuarioId: string,
  chave: K,
  valor: unknown,
  db?: BancoJardis,
): Promise<ValorConfiguracao<K>> {
  const validado = CONFIGURACOES[chave].esquema.parse(
    valor,
  ) as ValorConfiguracao<K>;
  await comEscopo(
    escopoPlataforma(usuarioId),
    (tx) =>
      tx
        .insert(configuracoesPlataforma)
        .values({ chave, valor: validado, atualizadoPor: usuarioId })
        .onConflictDoUpdate({
          target: configuracoesPlataforma.chave,
          set: {
            valor: validado,
            atualizadoEm: new Date(),
            atualizadoPor: usuarioId,
          },
        }),
    db,
  );
  return validado;
}

export async function restaurarConfiguracao(
  usuarioId: string,
  chave: ChaveConfiguracao,
  db?: BancoJardis,
) {
  return salvarConfiguracao(usuarioId, chave, CONFIGURACOES[chave].padrao, db);
}

function chaveCofre() {
  return process.env.JARDIS_COFRE_CHAVE ?? "";
}

/** Grava a credencial cifrada (só proprietário, pelo RLS). Devolve só a máscara. */
export async function salvarCredencial(
  usuarioId: string,
  provedor: ProvedorComCredencial,
  texto: string,
  db?: BancoJardis,
) {
  const limpo = texto.trim();
  if (limpo.length < 8 || limpo.length > 400 || /\s/.test(limpo))
    throw new Error("Credencial em formato inválido.");
  const cifrado = cifrarCom(chaveCofre(), provedor, limpo);
  const m = mascarar(limpo);
  await comEscopo(
    escopoPlataforma(usuarioId),
    (tx) =>
      tx
        .insert(credenciaisProvedores)
        .values({ provedor, cifrado, mascara: m, atualizadoPor: usuarioId })
        .onConflictDoUpdate({
          target: credenciaisProvedores.provedor,
          set: {
            cifrado,
            mascara: m,
            atualizadoEm: new Date(),
            atualizadoPor: usuarioId,
          },
        }),
    db,
  );
  return m;
}

export async function removerCredencial(
  usuarioId: string,
  provedor: ProvedorComCredencial,
  db?: BancoJardis,
) {
  await comEscopo(
    escopoPlataforma(usuarioId),
    (tx) =>
      tx
        .delete(credenciaisProvedores)
        .where(eq(credenciaisProvedores.provedor, provedor)),
    db,
  );
}

/** Máscaras e datas (para o painel do proprietário). Outros usuários recebem lista vazia (RLS). */
export async function listarCredenciais(usuarioId: string, db?: BancoJardis) {
  return comEscopo(
    escopoPlataforma(usuarioId),
    (tx) =>
      tx
        .select({
          provedor: credenciaisProvedores.provedor,
          mascara: credenciaisProvedores.mascara,
          atualizadoEm: credenciaisProvedores.atualizadoEm,
        })
        .from(credenciaisProvedores),
    db,
  );
}

/**
 * Credencial em claro para USO no servidor (chamada ao provedor), em nome de um usuário autenticado.
 * null = não configurada. Nunca registrar, devolver ao navegador ou enviar a um modelo.
 */
export async function obterCredencial(
  usuarioId: string,
  provedor: ProvedorComCredencial,
  db?: BancoJardis,
): Promise<string | null> {
  const r = await comEscopo(
    escopoPlataforma(usuarioId),
    (tx) =>
      tx.execute<{ c: string | null }>(
        sql`select jardis_credencial_cifrada(${provedor}) as c`,
      ),
    db,
  );
  const cifrado = r.rows[0]?.c;
  if (!cifrado) return null;
  try {
    return decifrarCom(chaveCofre(), provedor, cifrado);
  } catch {
    console.error(`[cofre] credencial de ${provedor} não pôde ser decifrada`);
    return null;
  }
}

/** Estado oficial de um provedor (ex.: saldo da SerpApi), gravado por função restrita. */
export async function gravarEstadoProvedor(
  usuarioId: string,
  chave: "estado:serpapi" | "estado:vercel",
  valor: object,
  db?: BancoJardis,
) {
  await comEscopo(
    escopoPlataforma(usuarioId),
    (tx) =>
      tx.execute(
        sql`select jardis_gravar_estado_provedor(${chave}, ${JSON.stringify(valor)}::jsonb)`,
      ),
    db,
  );
}

export async function lerEstadoProvedor(
  usuarioId: string,
  chave: "estado:serpapi" | "estado:vercel",
  db?: BancoJardis,
): Promise<{ valor: unknown; atualizadoEm: Date } | null> {
  const [linha] = await comEscopo(
    escopoPlataforma(usuarioId),
    (tx) =>
      tx
        .select({
          valor: configuracoesPlataforma.valor,
          atualizadoEm: configuracoesPlataforma.atualizadoEm,
        })
        .from(configuracoesPlataforma)
        .where(eq(configuracoesPlataforma.chave, chave)),
    db,
  );
  return linha ?? null;
}
