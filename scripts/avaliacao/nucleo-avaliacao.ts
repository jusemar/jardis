// Núcleo da avaliação OFFLINE da conversa (2026-12-13): lê cenários com o comportamento esperado por turno,
// executa cada conversa num adaptador e conta os acertos por categoria. Nenhuma rede, banco ou modelo.
import { readFileSync } from "node:fs";

export type Esperado = {
  /**
   * pesquisa = busca na própria conversa; conversa = responde sem buscar; esclarecer = pergunta curta antes
   * de agir; tarefa = segundo plano; nao_tarefa = qualquer coisa menos criar tarefa.
   */
  acao: "pesquisa" | "conversa" | "esclarecer" | "tarefa" | "nao_tarefa";
  /** Cada grupo precisa de ao menos uma alternativa na consulta enviada. */
  contem?: string[][];
  naoContem?: string[];
};
export type Cenario = {
  id: string;
  categoria: string;
  assunto: string;
  turnos: { texto: string; simula?: "falha"; espera: Esperado }[];
};
export type Observado = {
  acao: "pesquisa" | "conversa" | "esclarecer" | "tarefa";
  consulta?: string;
  /** Foi ao modelo com a conversa e com a opção de pedir a pesquisa. */
  podePedirPesquisa?: boolean;
};
/** Uma conversa nova: recebe os turnos em ordem e guarda o próprio estado. */
export type Conversa = (texto: string, simula?: "falha") => Observado;

export const lerCenarios = (arquivo: string) =>
  JSON.parse(readFileSync(arquivo, "utf8")) as Cenario[];

const dobrar = (t: string) =>
  t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function conferir(e: Esperado, o: Observado): string[] {
  const erros: string[] = [];
  if (e.acao === "nao_tarefa") {
    if (o.acao === "tarefa") erros.push("criou tarefa indevida");
  } else if (e.acao !== o.acao)
    erros.push(`ação: esperada ${e.acao}, obtida ${o.acao}`);
  if (e.acao === "pesquisa" && o.acao === "pesquisa") {
    const c = dobrar(o.consulta ?? "");
    for (const grupo of e.contem ?? [])
      if (!grupo.some((x) => c.includes(dobrar(x))))
        erros.push(`faltou “${grupo.join("/")}”`);
    for (const x of e.naoContem ?? [])
      if (c.includes(dobrar(x))) erros.push(`sobrou “${x}”`);
  }
  return erros;
}

export function avaliar(cenarios: Cenario[], nova: () => Conversa) {
  const porCategoria: Record<string, { turnos: number; certos: number }> = {};
  const criticos = {
    tarefasIndevidas: 0,
    buscasIndevidas: 0,
    /** Nenhuma busca e o modelo nem pode pedi-la. */
    buscasNaoFeitas: 0,
    produtoOuCidadePerdidos: 0,
  };
  const falhas: {
    id: string;
    categoria: string;
    turno: number;
    texto: string;
    consulta?: string;
    erros: string[];
  }[] = [];
  let inteiros = 0;
  /** Esperava pesquisa e o código deixou a decisão para o modelo: nem certo nem errado aqui. */
  let entregues = 0;
  for (const c of cenarios) {
    const conversa = nova();
    const cat = (porCategoria[c.categoria] ??= { turnos: 0, certos: 0 });
    let ok = true;
    c.turnos.forEach((t, i) => {
      const o = conversa(t.texto, t.simula);
      const erros = conferir(t.espera, o);
      cat.turnos++;
      if (!erros.length) cat.certos++;
      else {
        ok = false;
        falhas.push({
          id: c.id,
          categoria: c.categoria,
          turno: i + 1,
          texto: t.texto,
          consulta: o.consulta,
          erros,
        });
        if (o.acao === "tarefa") criticos.tarefasIndevidas++;
        else if (o.acao === "pesquisa" && t.espera.acao !== "pesquisa")
          criticos.buscasIndevidas++;
        else if (t.espera.acao === "pesquisa" && o.acao !== "pesquisa") {
          if (o.podePedirPesquisa) entregues++;
          else criticos.buscasNaoFeitas++;
        } else if (erros.some((e) => e.startsWith("faltou")))
          criticos.produtoOuCidadePerdidos++;
      }
    });
    if (ok) inteiros++;
  }
  const turnos = Object.values(porCategoria).reduce((s, c) => s + c.turnos, 0);
  const certos = Object.values(porCategoria).reduce((s, c) => s + c.certos, 0);
  return {
    cenarios: cenarios.length,
    inteiros,
    turnos,
    certos,
    entregues,
    porCategoria,
    criticos,
    falhas,
  };
}

export function relatorio(
  nome: string,
  r: ReturnType<typeof avaliar>,
  comFalhas: boolean,
) {
  const pct = (a: number, b: number) =>
    b ? `${Math.round((100 * a) / b)}%` : "—";
  const linhas = [
    `\n${nome}: ${r.certos}/${r.turnos} turnos (${pct(r.certos, r.turnos)}) decididos certo pelo código, ${r.entregues} entregues ao modelo, ${r.turnos - r.certos - r.entregues} errados; ${r.inteiros}/${r.cenarios} conversas inteiras`,
    ...Object.entries(r.porCategoria)
      .sort()
      .map(
        ([k, v]) =>
          `  ${k.padEnd(20)} ${v.certos}/${v.turnos} (${pct(v.certos, v.turnos)})`,
      ),
    `  críticos: ${JSON.stringify(r.criticos)}`,
  ];
  if (comFalhas)
    for (const f of r.falhas)
      linhas.push(
        `  ✗ ${f.id}#${f.turno} “${f.texto}” → ${f.erros.join("; ")}${f.consulta ? ` [consulta: ${f.consulta}]` : ""}`,
      );
  return linhas.join("\n");
}
