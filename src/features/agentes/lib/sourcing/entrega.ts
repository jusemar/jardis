// Entrega ao proprietário (contrato de saída, fichas 1.1.0 e 1.2.0): escrita pelo CÓDIGO a partir do resultado
// estruturado. A resposta principal traz a lista organizada (nome, tipo, cidade, telefone, WhatsApp,
// site); evidências, fontes e histórico ficam na página da tarefa. Puro: testável sem banco.
import { descreverPedido, ROTULO_TIPO } from "./interpretacao";
import type { FornecedorEncontrado, ResultadoPesquisa } from "./tipos";

const NAO = "não encontrado";

function celula(s: string) {
  return s.replace(/\|/g, "/").replace(/\s+/g, " ").trim();
}

function siteCurto(f: FornecedorEncontrado) {
  if (f.semSiteProprio)
    return f.tipoFonte === "perfil_social"
      ? `sem site (perfil: ${f.dominio})`
      : f.tipoFonte === "local_empresa"
        ? "sem site (mapa)"
        : `sem site (ficha: ${f.dominio})`;
  return f.dominio;
}

function tipoCurto(f: FornecedorEncontrado) {
  if (!f.tipo || f.tipo === "indeterminado") return "a confirmar";
  return ROTULO_TIPO[f.tipo];
}

export function linhaTabela(f: FornecedorEncontrado) {
  const tel = f.contatos.telefones[0]?.valor ?? NAO;
  const zap = f.whatsapp?.[0]?.valor ?? NAO;
  return `| ${celula(f.nome)} | ${celula(tipoCurto(f))} | ${celula(f.cidade ?? "não confirmada")} | ${tel} | ${zap} | ${celula(siteCurto(f))} | ${celula(f.mecanismo ?? "—")} |`;
}

/** Resumo para a conversa (Markdown com tabela GFM, já suportada pelo renderizador compartilhado). */
export function resumoDaPesquisa(
  d: ResultadoPesquisa,
  linkTarefa: string,
): string {
  const i = d.interpretacao;
  const titulo = i ? descreverPedido(i) : `fornecedores de ${d.produto}`;
  const confirmados = d.fornecedores.filter((f) => f.situacao !== "provavel");
  const provaveis = d.fornecedores.filter((f) => f.situacao === "provavel");
  const descartados = d.descartados ?? [];
  const partes: string[] = [];
  partes.push(
    `**Pesquisa de ${titulo}** — ${confirmados.length} confirmado(s), ${provaveis.length} a verificar, ${descartados.length} descartado(s).`,
  );
  if (confirmados.length) {
    partes.push(
      [
        "| Fornecedor | Tipo | Cidade | Telefone | WhatsApp | Site | Encontrado em |",
        "| --- | --- | --- | --- | --- | --- | --- |",
        ...confirmados.map(linhaTabela),
      ].join("\n"),
    );
    const terceiros = confirmados.filter(
      (f) => f.confirmacao === "fonte_terceiros",
    );
    if (terceiros.length)
      partes.push(
        `Confirmados por fonte de terceiros (guia ou mapa, com o tipo no próprio nome da empresa — a categoria do mapa sozinha não basta): ${terceiros.map((f) => f.nome).join(", ")}.`,
      );
  } else {
    partes.push("Nenhum fornecedor foi confirmado com evidência suficiente.");
  }
  if (provaveis.length)
    partes.push(
      [
        "**A verificar** (evidência incompleta):",
        ...provaveis.map((f) => {
          const tel = f.contatos.telefones[0]?.valor;
          const zap = f.whatsapp?.[0]?.valor;
          const contato =
            [tel && `tel. ${tel}`, zap && `WhatsApp ${zap}`]
              .filter(Boolean)
              .join(" · ") || "contato não encontrado";
          return `- ${f.nome} — ${f.cidade ?? "cidade não confirmada"} · ${tipoCurto(f)} · ${contato} · ${siteCurto(f)}${f.mecanismo ? ` · encontrado em: ${f.mecanismo}` : ""}${f.pendencias?.length ? ` · falta: ${f.pendencias.join("; ")}` : ""}`;
        }),
      ].join("\n"),
    );
  if (descartados.length)
    partes.push(
      `**Descartados:** ${descartados
        .slice(0, 6)
        .map((x) => `${x.nome} (${x.motivo})`)
        .join(
          "; ",
        )}${descartados.length > 6 ? `; e mais ${descartados.length - 6}` : ""}.`,
    );
  const semCobertura = (d.cobertura ?? [])
    .filter((c) => !c.confirmados && !c.provaveis)
    .map((c) => c.localizacao);
  if (semCobertura.length)
    partes.push(
      `Sem fornecedor compatível encontrado em: ${semCobertura.join(", ")}.`,
    );
  // Avaliação do próprio trabalho: o que foi tentado além do plano e por que a pesquisa terminou.
  if (d.estrategias?.length)
    partes.push(
      `Reformulações: ${d.estrategias.map((e) => `“${e.consulta}”${e.mecanismo ? ` [${e.mecanismo}]` : ""} (${e.motivo}; ${e.novos} candidato(s) novo(s))`).join("; ")}.`,
    );
  if (d.encerramento) partes.push(`Encerramento: ${d.encerramento}`);
  if (i?.premissas.length) partes.push(`Premissas: ${i.premissas.join(" ")}`);
  if (d.consumo)
    partes.push(
      `Consultas: ${d.consumo.consultas} de ${d.consumo.limite} permitidas${d.buscas?.length ? ` (${d.buscas.map((b) => `“${b.consulta}” — ${b.mecanismo}`).join("; ")})` : d.consumo.provedores.length ? ` (${d.consumo.provedores.join(", ")})` : ""}${d.consumo.doCache ? `, ${d.consumo.doCache} do cache` : ""} · ${d.consumo.paginasLidas} página(s) lida(s). Contatos são os publicados nas fontes; nada foi contatado.`,
    );
  partes.push(
    `[Ver evidências, fontes e histórico da pesquisa](${linkTarefa})`,
  );
  return partes.join("\n\n");
}
