"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { definicaoDoAgente } from "@/features/agentes/lib/registro";
import { registrarAuditoria } from "@/features/auditoria/lib/registrar-auditoria";
import {
  consultarCreditosGateway,
  consultarGeracaoGateway,
} from "@/features/motores/lib/gateway-vercel";
import { contaSerpApiAtual } from "@/features/pesquisa/lib/central";
import { ErroVoz, sintetizar } from "@/features/voz/lib/servico-voz";
import { listarVozesLocais } from "@/features/voz/lib/vozes";

import {
  CONFIGURACOES,
  esquemaAgenteIA,
  esquemaPreco,
  PROVEDORES_COM_CREDENCIAL,
} from "../constants/configuracoes";
import { exigirConfigurador } from "../lib/acesso-configuracoes";
import {
  linhasSemCustoOficial,
  registrarCustoOficial,
} from "../lib/chamada-externa";
import {
  gravarEstadoProvedor,
  lerConfiguracao,
  obterCredencial,
  removerCredencial,
  restaurarConfiguracao,
  salvarConfiguracao,
  salvarCredencial,
} from "../lib/configuracoes-servidor";

// Ações das Configurações. Todas: só quem tem `motores:configurar` (servidor + RLS), entrada validada,
// auditoria SEM valores secretos. Credencial: escrita aqui e nunca devolvida (só a máscara).

export type ResultadoAcao =
  { ok: true; mensagem?: string } | { ok: false; erro: string };

const PAINEL = "/admin/configuracoes/provedores";

async function auditar(
  usuarioId: string,
  acao: string,
  detalhes: Record<string, unknown>,
  resultado: "permitido" | "negado" = "permitido",
) {
  await registrarAuditoria({
    usuarioId,
    contextoId: null,
    acao,
    resultado,
    detalhes,
  });
}

const SEM_PERMISSAO: ResultadoAcao = {
  ok: false,
  erro: "Sem permissão para alterar as configurações.",
};

export async function salvarCredencialAcao(
  provedor: string,
  dados: FormData,
): Promise<ResultadoAcao> {
  const acesso = await exigirConfigurador();
  if (!acesso) return SEM_PERMISSAO;
  const p = z.enum(PROVEDORES_COM_CREDENCIAL).safeParse(provedor);
  if (!p.success) return { ok: false, erro: "Provedor inválido." };
  const texto = String(dados.get("credencial") ?? "").trim();
  try {
    const mascara = await salvarCredencial(acesso.usuario.id, p.data, texto);
    await auditar(acesso.usuario.id, "credencial.salvar", {
      provedor: p.data,
      mascara,
    });
    revalidatePath(PAINEL);
    return { ok: true, mensagem: `Credencial salva (${mascara}).` };
  } catch {
    // Mensagem genérica: nada do valor digitado volta ao navegador nem vai ao log.
    return {
      ok: false,
      erro: "Credencial inválida (8 a 400 caracteres, sem espaços) ou cofre indisponível.",
    };
  }
}

export async function removerCredencialAcao(
  provedor: string,
): Promise<ResultadoAcao> {
  const acesso = await exigirConfigurador();
  if (!acesso) return SEM_PERMISSAO;
  const p = z.enum(PROVEDORES_COM_CREDENCIAL).safeParse(provedor);
  if (!p.success) return { ok: false, erro: "Provedor inválido." };
  await removerCredencial(acesso.usuario.id, p.data);
  await auditar(acesso.usuario.id, "credencial.remover", { provedor: p.data });
  revalidatePath(PAINEL);
  return { ok: true, mensagem: "Credencial removida." };
}

/** Salva uma seção (orcamento, pesquisa, ia, voz) validada pelo esquema oficial. */
export async function salvarConfiguracaoAcao(
  chave: "orcamento" | "pesquisa" | "ia" | "voz",
  valor: unknown,
): Promise<ResultadoAcao> {
  const acesso = await exigirConfigurador();
  if (!acesso) return SEM_PERMISSAO;
  if (!(chave in CONFIGURACOES))
    return { ok: false, erro: "Configuração inválida." };
  const validado = CONFIGURACOES[chave].esquema.safeParse(valor);
  if (!validado.success)
    return { ok: false, erro: "Valores inválidos: confira os campos." };
  if (chave === "voz") {
    const v = validado.data as { vozId: string };
    if (!listarVozesLocais().some((x) => x.id === v.vozId))
      return { ok: false, erro: "Essa voz não está instalada." };
  }
  await salvarConfiguracao(acesso.usuario.id, chave, validado.data);
  await auditar(acesso.usuario.id, `configuracao.${chave}`, {
    valor: validado.data,
  });
  revalidatePath("/admin/configuracoes", "layout");
  return { ok: true, mensagem: "Configuração salva." };
}

export async function restaurarConfiguracaoAcao(
  chave: "orcamento" | "pesquisa" | "ia" | "voz",
): Promise<ResultadoAcao> {
  const acesso = await exigirConfigurador();
  if (!acesso) return SEM_PERMISSAO;
  await restaurarConfiguracao(acesso.usuario.id, chave);
  await auditar(acesso.usuario.id, `configuracao.${chave}.restaurar`, {});
  revalidatePath("/admin/configuracoes", "layout");
  return { ok: true, mensagem: "Padrão restaurado." };
}

/** Registra/atualiza o preço de um modelo (com fonte, versão e data). Sem preço não há uso pago. */
export async function salvarPrecoAcao(valor: unknown): Promise<ResultadoAcao> {
  const acesso = await exigirConfigurador();
  if (!acesso) return SEM_PERMISSAO;
  const preco = esquemaPreco.safeParse(valor);
  if (!preco.success)
    return {
      ok: false,
      erro: "Preço inválido: informe valores, fonte (URL), versão e data.",
    };
  const ia = await lerConfiguracao(acesso.usuario.id, "ia");
  const precos = [
    ...ia.precos.filter(
      (p) =>
        !(p.provedor === preco.data.provedor && p.modelo === preco.data.modelo),
    ),
    preco.data,
  ];
  await salvarConfiguracao(acesso.usuario.id, "ia", { ...ia, precos });
  await auditar(acesso.usuario.id, "configuracao.ia.preco", {
    preco: preco.data,
  });
  revalidatePath(PAINEL);
  return { ok: true, mensagem: "Preço registrado." };
}

export async function removerPrecoAcao(
  provedor: string,
  modelo: string,
): Promise<ResultadoAcao> {
  const acesso = await exigirConfigurador();
  if (!acesso) return SEM_PERMISSAO;
  const ia = await lerConfiguracao(acesso.usuario.id, "ia");
  await salvarConfiguracao(acesso.usuario.id, "ia", {
    ...ia,
    precos: ia.precos.filter(
      (p) => !(p.provedor === provedor && p.modelo === modelo),
    ),
  });
  await auditar(acesso.usuario.id, "configuracao.ia.preco.remover", {
    provedor,
    modelo,
  });
  revalidatePath(PAINEL);
  return { ok: true, mensagem: "Preço removido." };
}

/** Atualiza o saldo pela Account API da SerpApi (gratuita: não consome pesquisas). */
export async function sincronizarSerpApiAcao(): Promise<ResultadoAcao> {
  const acesso = await exigirConfigurador();
  if (!acesso) return SEM_PERMISSAO;
  const chave = await obterCredencial(acesso.usuario.id, "serpapi");
  if (!chave) return { ok: false, erro: "SerpApi não configurada." };
  const r = await contaSerpApiAtual(acesso.usuario.id, chave, {}, true);
  await auditar(acesso.usuario.id, "serpapi.sincronizar", {
    ok: !!r.conta,
    erro: r.erro ?? null,
  });
  revalidatePath(PAINEL);
  return r.conta
    ? { ok: true, mensagem: "Saldo atualizado pela conta da SerpApi." }
    : {
        ok: false,
        erro: `Não foi possível consultar a conta (${r.erro ?? "erro"}).`,
      };
}

/**
 * Vercel AI Gateway: saldo (GET /v1/credits) e custo OFICIAL das gerações recentes (GET /v1/generation).
 * Consultas de conta: não geram inferência nem custo. O custo oficial SUBSTITUI o estimado na mesma linha
 * (nunca é somado de novo) e fica registrado como “informado pelo provedor”.
 */
export async function sincronizarGatewayAcao(): Promise<ResultadoAcao> {
  const acesso = await exigirConfigurador();
  if (!acesso) return SEM_PERMISSAO;
  const chave = await obterCredencial(acesso.usuario.id, "vercel");
  if (!chave) return { ok: false, erro: "Vercel AI Gateway não configurado." };
  const r = await consultarCreditosGateway(chave);
  if (!r.ok) {
    await auditar(acesso.usuario.id, "vercel.sincronizar", {
      ok: false,
      erro: r.erro,
    });
    return {
      ok: false,
      erro: `Não foi possível consultar o saldo (${r.erro}).`,
    };
  }
  await gravarEstadoProvedor(acesso.usuario.id, "estado:vercel", r.conta);
  const pendentes = await linhasSemCustoOficial(acesso.usuario.id);
  let conciliadas = 0;
  for (const l of pendentes) {
    const g = await consultarGeracaoGateway(chave, l.idExterno);
    if (!g || g.custoUSD == null) continue;
    await registrarCustoOficial(acesso.usuario.id, l.id, g);
    conciliadas++;
  }
  await auditar(acesso.usuario.id, "vercel.sincronizar", {
    ok: true,
    conciliadas,
  });
  revalidatePath(PAINEL);
  return {
    ok: true,
    mensagem: `Saldo atualizado${pendentes.length ? `; ${conciliadas} de ${pendentes.length} chamada(s) com custo oficial` : ""}.`,
  };
}

/** Modelo e ferramenta de pesquisa de um agente (escolher modelo pago NÃO autoriza gasto). */
export async function salvarAgenteIAAcao(
  slug: string,
  valor: unknown,
): Promise<ResultadoAcao> {
  const acesso = await exigirConfigurador();
  if (!acesso) return SEM_PERMISSAO;
  if (!definicaoDoAgente(slug))
    return { ok: false, erro: "Agente inexistente." };
  const v = esquemaAgenteIA.safeParse(valor);
  if (!v.success)
    return { ok: false, erro: "Valores inválidos: confira os campos." };
  const atual = await lerConfiguracao(acesso.usuario.id, "agentes");
  await salvarConfiguracao(acesso.usuario.id, "agentes", {
    ...atual,
    [slug]: v.data,
  });
  await auditar(acesso.usuario.id, "configuracao.agentes", {
    agente: slug,
    valor: v.data,
  });
  revalidatePath(`/admin/agentes/${slug}`);
  return { ok: true, mensagem: "Inteligência do agente salva." };
}

const FRASE_PREVIA =
  "Olá! Eu sou o Jardis. Esta é uma prévia da voz escolhida para as minhas respostas.";

/** Prévia de uma voz instalada (síntese local; nada é salvo). Devolve o WAV em base64. */
export async function previaVozAcao(
  vozId: string,
  velocidade: number,
): Promise<{ ok: true; wav: string } | { ok: false; erro: string }> {
  const acesso = await exigirConfigurador();
  if (!acesso) return SEM_PERMISSAO as { ok: false; erro: string };
  const v = CONFIGURACOES.voz.esquema.safeParse({ vozId, velocidade });
  if (!v.success || !listarVozesLocais().some((x) => x.id === vozId))
    return { ok: false, erro: "Voz não instalada ou velocidade inválida." };
  try {
    const audio = await sintetizar(FRASE_PREVIA, undefined, v.data);
    return { ok: true, wav: Buffer.from(audio).toString("base64") };
  } catch (erro) {
    return {
      ok: false,
      erro:
        erro instanceof ErroVoz
          ? "Serviço de voz indisponível."
          : "Falha na prévia.",
    };
  }
}
