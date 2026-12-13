// O estado que cada resposta grava para o turno seguinte (metadados `estadoConversa`). Vale também quando a
// pesquisa falhou ou não foi feita: a continuidade não depende do resultado. `null` = assunto encerrado.
// Sem "server-only": função pura, testada sem rede.
import type {
  BuscaAnterior,
  EstadoConversa,
  EstadoDaPesquisa,
} from "./busca-conversa";
import { type DecisaoTurno, juntarLugares } from "./interpretar-turno";

export function proximoEstado(
  d: DecisaoTurno,
  anterior: BuscaAnterior | undefined,
  execucao: EstadoDaPesquisa = "nao_iniciada",
): EstadoConversa | null {
  if (d.acao === "pesquisa")
    return {
      busca: d.busca,
      lugaresCitados: juntarLugares(anterior, d.busca),
      execucao,
      idade: 0,
    };
  if (d.acao === "esclarecer")
    return {
      busca: anterior?.busca ?? d.pendente.busca,
      lugaresCitados: anterior
        ? juntarLugares(anterior, anterior.busca)
        : d.pendente.busca.lugares,
      execucao: anterior?.execucao ?? "nao_iniciada",
      pendente: d.pendente,
      idade: 0,
    };
  if (!anterior || d.acao === "tarefa" || d.relacao === "nova") return null;
  return {
    busca: anterior.busca,
    lugaresCitados: juntarLugares(anterior, anterior.busca),
    execucao: anterior.execucao ?? "concluida",
    idade: d.relacao === "reuso" ? 0 : (anterior.idade ?? 0) + 1,
  };
}
