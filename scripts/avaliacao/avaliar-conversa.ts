// Avaliação OFFLINE da interpretação da conversa (regressões sem bateria manual de perguntas).
// Uso: npm run avaliar:conversa [-- arquivo.json ... --falhas]. Sem rede, banco, modelo ou crédito.
import { buscaEmAndamento } from "@/features/conversas/lib/busca-conversa";
import { proximoEstado } from "@/features/conversas/lib/estado-turno";
import { interpretarTurno } from "@/features/conversas/lib/interpretar-turno";

import {
  avaliar,
  type Conversa,
  lerCenarios,
  relatorio,
} from "./nucleo-avaliacao";

export const novaConversa = (): Conversa => {
  const respostas: { papel: string; conteudo: string; metadados: unknown }[] =
    [];
  return (texto, simula) => {
    const anterior = buscaEmAndamento(respostas);
    const d = interpretarTurno(texto, anterior);
    const execucao = simula === "falha" ? "indisponivel" : "concluida";
    respostas.unshift({
      papel: "assistente",
      conteudo: "Resposta simulada.",
      metadados:
        d.acao === "tarefa"
          ? { modo: "tarefa", motor: "codigo" }
          : {
              motor: "simulado",
              estadoConversa: proximoEstado(d, anterior, execucao),
            },
    });
    if (d.acao === "pesquisa")
      return { acao: "pesquisa", consulta: d.consulta };
    return d.acao === "modelo"
      ? { acao: "conversa", podePedirPesquisa: d.podePedirPesquisa }
      : { acao: d.acao };
  };
};

if (process.argv[1]?.endsWith("avaliar-conversa.ts")) {
  const args = process.argv.slice(2);
  const falhas = args.includes("--falhas");
  const arquivos = args.filter((a) => !a.startsWith("--"));
  let erros = 0;
  for (const a of arquivos.length
    ? arquivos
    : ["testes/avaliacao/cenarios.json"]) {
    const r = avaliar(lerCenarios(a), novaConversa);
    erros += r.falhas.length;
    console.log(relatorio(a.split("/").slice(-2).join("/"), r, falhas));
  }
  process.exitCode = erros ? 1 : 0;
}
