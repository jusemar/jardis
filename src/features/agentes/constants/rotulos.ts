// Rótulos em português para estados e situações (painel e conversa).
export const ROTULO_ESTADO: Record<string, string> = {
  pendente: "Pendente",
  planejamento: "Planejamento",
  execucao: "Em execução",
  aguardando_autorizacao: "Aguardando autorização",
  concluida: "Concluída",
  falhou: "Falhou",
  cancelada: "Cancelada",
};

export const ESTADOS_EM_ANDAMENTO = new Set([
  "pendente",
  "planejamento",
  "execucao",
  "aguardando_autorizacao",
]);

export const ROTULO_FONTE: Record<string, string> = {
  lida: "lida",
  robots: "não lida (robots.txt não permite)",
  erro: "indisponível",
  bloqueada: "bloqueada (segurança)",
  suspeita: "lida, com conteúdo suspeito ignorado",
  nao_lida: "não lida",
};

export const ROTULO_CONDICAO: Record<string, string> = {
  verificado_na_pagina: "verificado na página",
  trecho_do_buscador: "só no resumo do buscador (não confirmado)",
};

export const ROTULO_AGENTE: Record<string, string> = {
  "pesquisa-fornecedores": "Pesquisa de Fornecedores",
  "analise-comercial": "Análise Comercial",
};
