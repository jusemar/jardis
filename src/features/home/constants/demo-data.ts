export const agents = [
  { name: 'Compras', task: 'Negociando preços', command: 'Cotar materiais', reply: 'Comparei três propostas para 20 kits de escritório. A menor cotação é de R$ 920,00, com entrega em cinco dias.' },
  { name: 'Vendas', task: 'Acompanhando pedidos', command: 'Revisar pedidos', reply: 'Organizei os pedidos por prioridade. Dois aguardam confirmação de entrega e um está pronto para faturamento.' },
  { name: 'Financeiro', task: 'Analisando informações', command: 'Resumir despesas', reply: 'Agrupei as despesas fictícias do período em materiais, serviços e logística. Materiais representam o maior grupo.' },
  { name: 'Marketing', task: 'Preparando campanha', command: 'Preparar campanha', reply: 'Preparei um rascunho de campanha para apresentar a nova coleção. O texto aguarda sua revisão.' },
  { name: 'Atendimento', task: 'Respondendo solicitações', command: 'Triar solicitações', reply: 'Separei as solicitações em entregas, trocas e dúvidas. A fila de entregas tem prioridade nesta simulação.' },
  { name: 'Operações', task: 'Organizando tarefas', command: 'Organizar tarefas', reply: 'Ordenei as tarefas do turno por dependência. A conferência de estoque precede a separação dos pedidos.' },
] as const

export const purchaseSteps = [
  ['Solicitação', 'Você', 'Preciso de uma cotação para 20 kits de escritório, com entrega em até uma semana.'],
  ['Fornecedores', 'Agente de compras', 'Identifiquei três fornecedores fictícios com o material em estoque.'],
  ['Propostas', 'Agente de compras', 'Qual o valor para 20 kits, com frete e prazo de entrega incluídos?'],
  ['Respostas', 'Ateliê Norte', 'Podemos entregar os 20 kits por R$ 980,00 em cinco dias.'],
  ['Negociação', 'Ateliê Norte', 'Para esse volume, conseguimos ajustar o total para R$ 920,00 e manter o prazo.'],
  ['Comparação', 'Agente de compras', 'Comparei o valor total e o prazo das três propostas recebidas.'],
  ['Oportunidade', 'Agente de compras', 'O Ateliê Norte oferece o menor total e atende ao prazo solicitado. Posso registrar sua aprovação?'],
  ['Autorização', 'Você', 'Cotação aprovada nesta demonstração. A jornada simulada está concluída.'],
] as const
