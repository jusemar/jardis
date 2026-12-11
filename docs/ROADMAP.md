# Roadmap do Jardis

> Atualize ao concluir cada etapa. Ordem das fases corrigida na Etapa 07 (2026-11-29); Etapas 08, 09 e 10 em 2026-11-30.
> **Metodologia permanente:** uma nova sessão de desenvolvimento para cada grande etapa, com a documentação
> deste diretório atualizada ao final, para preservar o contexto e economizar tokens.

## Prioridade estratégica permanente (Etapa 11)

**Nossa prioridade é fazer o Jardis trabalhar efetivamente para o proprietário.** Ordem obrigatória (ver `AGENTS.md` §1.1):

1. **Compras e operação comercial** (Nooo primeiro): fornecedores (aprender, pesquisar, descobrir, cadastrar), cotações,
   comparação de preços e condições, negociação, acompanhamento, apoio à decisão, compras autorizadas e atualização de
   preços/disponibilidade/informações nos catálogos — inclusive de produtos sem intenção imediata de compra.
2. **Marketing** (Netviu, para Nooo, Vincis e ela mesma): pesquisa de mercado, campanhas, conteúdo, divulgação, redes sociais
   e análise de resultados. Urgente, mas iniciado **depois** da primeira prioridade.

Funcionalidades secundárias (gestão de equipes, convites, planos comerciais, administração avançada) não podem desviar essa ordem.

## Etapas preparatórias (concluídas)

| Etapa | Entregas | Data |
|---|---|---|
| 01 | Auditoria de hardware e software (somente leitura) | 2026-11 |
| 02 | Auditoria de armazenamento, WSL e Docker; plano de ambiente | 2026-11 |
| 03 | Limpeza autorizada com backups verificados | 2026-11-29 |

## Fases do projeto (ordem oficial)

| # | Fase | Etapas | Situação |
|---|---|---|---|
| 1 | **OpenJarvis**: instalação e validação inicial | 04, 05, 06 | ✅ **Concluída** (stack reiniciada e validada na Etapa 07) |
| 2 | **Jarvis do Matheus**: instalação e avaliação | 07 | ✅ **Concluída e aprovada** (teste manual de voz do proprietário OK) |
| 3 | **Obsidian**: instalação, avaliação e integração | 08 | ✅ **Concluída** (Obsidian 1.15.1 oficial, vault fictício, conector nativo e aprendizado avaliados; `OBSIDIAN.md`). Falta o teste manual do proprietário |
| 4 | Consolidação dos recursos reaproveitáveis | 09 (proposta) | ⏳ Pendente (**próxima recomendada**). Insumos prontos: `COMPARATIVO-MOTORES.md`, `OBSIDIAN.md` §9 |
| 5 | Validação final da arquitetura híbrida (ADR-001) | 10 (proposta) | 🟠 **Parcial**: evidências da Etapa 06 (executores isolados, sem multi-tenancy nativo) e da Etapa 07 (Claude Code como segundo motor via stream-json). Faltam a PoC do adaptador com fila e os testes de isolamento |
| 6 | Fundação da plataforma própria Jardis com Next.js | 09 + 10 | ✅ **Funcional localmente** (Etapa 10): banco exclusivo com RLS, Better Auth, contextos, conversa real por texto e voz pelo painel, inicialização centralizada (`APLICACAO-WEB.md`). Falta o teste manual do proprietário |
| 7 | Construção da memória híbrida própria + conversa Geral integrada | 11 | ✅ **Concluída e aprovada pelo proprietário** (2026-12-06): PostgreSQL como fonte oficial, aprendizado validado, recuperação BM25/tsvector/grafo (pgvector pronto, desligado), Obsidian bidirecional, conversa Geral com RLS. Limitações conhecidas em "Encerramento da Etapa 11" |
| 8 | Agentes de compras, cotações, negociações, preços e catálogo da **Nooo** | 12.1–12.4 | 🟢 **12.1 implementada e testada** (2026-12-06): arquitetura multiagentes, tarefas persistentes, Pesquisa de Fornecedores e Análise Comercial (`AGENTES.md`). 12.2–12.4 só com autorização |
| 9 | Agentes de marketing da **Netviu** (para Nooo, Vincis e ela mesma) | 13 (proposta) | ⏳ Pendente |
| 10 | Demais funcionalidades pessoais e empresariais | 15+ | ⏳ Pendente |

## Detalhe das etapas concluídas

| Etapa | Entregas | Data |
|---|---|---|
| 04 | OpenJarvis oficial + Ollama 0.40.19 + qwen3.5:2b na GPU; interface original em :5710; scripts de iniciar e parar | 2026-11-29 |
| 05 | Documentação permanente (este diretório + AGENTS.md); EgressGuard; voz local (Faster-Whisper small na GPU + Kokoro PT-BR na CPU); diagnóstico de latência | 2026-11-29 |
| 06 | Investigação da memória (causa comprovada; correção por configuração), indicador de relevância, EgressGuard tolerante a variações, testes A–J, auditoria de recursos nativos, PoC de executores isolados, ADR-001 | 2026-11-29 |
| 07 | Pendências da Etapa 06 (limpeza de 459 MiB, reinício, validação); auditoria, instalação isolada e avaliação do Jarvis do Matheus com cérebro local (Claude Code → Ollama) e voz local (Whisper/Kokoro do OpenJarvis); `JARVIS-MATHEUS.md`, `COMPARATIVO-MOTORES.md` | 2026-11-29 |
| 10 | Fundação funcional: Git local; PostgreSQL exclusivo + Drizzle + RLS; Better Auth; contextos Pessoal/Nooo/Netviu/Vincis (fictícios); executor OpenJarvis do Jardis + adaptador; Conversas por texto e voz (Whisper/Kokoro, recursos do Matheus); inicialização centralizada | 2026-11-30 |
| 11 | Prioridade estratégica (compras → marketing) e ecossistema; conversa Geral do proprietário (texto e voz, autorização transversal explícita no servidor e no RLS); memória oficial no PostgreSQL com histórico, conflitos e proveniência; aprendizado automático validado (o modelo só propõe); recuperação híbrida sem contaminação; Obsidian integrado e bidirecional; contrato de conhecimento para agentes com delegação; contexto fictício Jaaa | 2026-12-03 |
| 09 | Correção e consolidação da arquitetura: protótipo Vite migrado para Next.js 15.5 (mesma stack da Nooo); aplicação única com Home pública (`/`) e estrutura do painel administrativo protegido (`/admin`); Vite proibido; regras 20–24 no AGENTS.md; `APLICACAO-WEB.md` | 2026-11-30 |
| 08 | Obsidian oficial instalado (winget, escopo do usuário); vault fictício por empresa em `C:\Users\Junior\Jardis-Vaults\Jardis`; conector Obsidian nativo testado (leitura, BM25, sincronização, lacunas); 12 testes de aprendizado; isolamento por executor; KG nativo × grafo do Obsidian; arquitetura de memória recomendada; `OBSIDIAN.md` | 2026-11-30 |

### Validação do proprietário

- [x] Etapa 05: microfone, transcrição PT-BR, resposta falada, autoplay e voz `pf_dora` **aprovados**.
- [x] Etapa 06: stack reiniciada (feito na Etapa 07); memória, campo `source` na busca e EgressGuard validados.
- [x] Etapa 06: registros fictícios do `memory.db` principal apagados na Etapa 07 (o backup da Etapa 06 foi preservado).
- [ ] Etapa 06: repetir o teste "Comercial Horizonte" pelo chat, perguntando "segundo sua memória…" (a Etapa 07 repetiu um equivalente pela API: ✅).
- [x] Etapa 07: Jarvis do Matheus testado manualmente pelo proprietário: comunicação por voz **funcionou** (aprovado na abertura da Etapa 08).
- [ ] Etapa 08: abrir o vault no Obsidian, ver o grafo e fazer uma correção manual (instruções em `OBSIDIAN.md` §11).
- [x] Etapa 09: Home e painel testados e aprovados pelo proprietário.
- [x] Etapa 10: login, texto, continuidade, histórico e isolamento aprovados pelo proprietário.
- [x] Etapa 10 (correção de voz, 2026-12-02): comunicação por voz aprovada pelo proprietário.
- [ ] Etapa 10 (ajuste final, 2026-12-02): validar o tempo de fim da fala configurável (padrão "Pausado", 2 s).
- [x] Etapa 11: teste manual do proprietário (conversa Geral, aprendizado, recuperação, Obsidian `Jardis-Conhecimento`) — encerramento aprovado em 2026-12-06.
- [ ] Etapa 11: decidir sobre o download do modelo de embeddings (recomendado: `granite-embedding:278m` na CPU; ver `MEMORIA-E-APRENDIZADO.md` §20.3/§21.6).
- [x] Etapa 11 (correções finais de 2026-12-04): validar repetição, histórico comercial completo, sem duplicidade e troca de empresa.
- [x] Etapa 11 (aprendizado generalizado, 2026-12-04): validar serviços/clientes/despesas, procedimentos, preferências, correções em
  linguagem natural, conhecimento não previsto e o botão de copiar (`MEMORIA-E-APRENDIZADO.md` §22).
- [ ] Etapa 12.1: pedir uma pesquisa de fornecedores pela conversa, acompanhar em Tarefas, conferir fontes, cancelar uma tarefa e
  testar "Guardar no conhecimento" (`AGENTES.md` §11).
- [ ] Etapa 12.1 (formação do agente 01, 2026-12-10): repetir a pesquisa de distribuidores de motopeças em BH e Contagem com a SerpApi,
  conferir a tabela na conversa, os descartados, a ausência da Análise Comercial, a ficha e uma correção aprovada
  (`FORMACAO-DE-AGENTES.md`). Pendentes: correções em linguagem natural pela conversa e um agente de qualificação aprofundada (não autorizados).
- [ ] Etapa 12.1 (aperfeiçoamento, ficha 1.1.0): repetir a pesquisa real e conferir avaliação/reformulação, nomes, contatos
  apontados e o motivo do encerramento (`FORMACAO-DE-AGENTES.md` §10). Google Maps autorizado e implementado (ficha 1.2.0,
  §11): validar na pesquisa real o mapa primeiro, o complemento pelo Google e o consumo por mecanismo no painel.
- [ ] Ficha 1.3.0 (§12): validar por voz e texto a interpretação geográfica (IBGE local), a pergunta antes de consumir créditos,
  os sinais da atividade e o histórico de conversas recolhível em /admin/conversas.

## Próximas fases em detalhe (dependem de autorização)

### Fase 3: Obsidian (concluída na Etapa 08)
- Resultado: o Obsidian serve como interface de inspeção e correção; o conector nativo só **lê** (sem remoções, sem
  links, sem filtro por empresa) e a escrita pelo modelo 2B não é confiável. Detalhes e recomendações em `OBSIDIAN.md`.
- A escrita de conhecimento passa a ser requisito da fase 7 (extração estruturada → PostgreSQL → projeção Markdown por código).

### Fase 4: Consolidação
- Decidir, item por item, o que entra no Jardis (ver `COMPARATIVO-MOTORES.md`): voz do OpenJarvis + UX de voz do Matheus,
  atalhos/pré-busca, portão de aprovações, skills em formato `SKILL.md` comum.
- Decidir o modelo de linguagem para os agentes comerciais (o 2B não basta; avaliar 4B local ou modelo externo com orçamento).

### Fase 5: Validação da arquitetura híbrida
- PoC do `JardisEngineAdapter` com fila no PostgreSQL, 2 empresas fictícias e testes de isolamento.
- Motores: OpenJarvis (API/SDK) e, opcionalmente, Claude Code (stream-json), com política de ferramentas por empresa.

### Fase 6: Fundação Next.js
- Next.js App Router + TypeScript + Tailwind + shadcn/ui + Zod + Drizzle + Better Auth + TanStack Query, em diretório novo.
- PostgreSQL **novo e exclusivo**, esquema multiempresa com RLS, contratos de serviço e delegações (marketing da Netviu).
- Home pública (`HOME-PUBLICA.md`) e modo de voz com push-to-talk, barge-in e esfera reativa.

### Fase 7: Memória híbrida própria
- PostgreSQL (fonte oficial) + pgvector + BM25 (PT-BR, stopwords) + tsvector quando conveniente + grafo de entidades.
- Vault Markdown/Obsidian como visão legível; proveniência, validade e histórico (`MEMORIA-E-APRENDIZADO.md`).
- Recuperação automática de memória (sem depender de "segundo sua memória…").

### Fases 8 a 10: Agentes comerciais e demais funcionalidades
- **Nooo:** fornecedores, contatos, cotações, comparação, negociação dentro de limites, preços, disponibilidade,
  catálogo, compras com permissão, memória das negociações.
- **Netviu (dona do marketing), por delegação a Nooo, Vincis e a si mesma:** pesquisa de mercado, planejamento,
  conteúdo, campanhas, redes sociais, métricas e aprendizado com campanhas.

### Arquitetura híbrida de IA (aprovada em 2026-12-04; ver `adr/ADR-002-arquitetura-hibrida-de-ia.md`)
- [x] Preparação: contrato comum, cliente único, política (modos local, OpenAI e automático), consumo, envio mínimo, testes com simuladores.
- [ ] **Provedores (requisito aprovado em 2026-12-06):** Ollama/modelos locais (padrão gratuito: Qwen 3.5 2B), OpenAI, Google
  Gemini, Anthropic Claude e outros compatíveis que forem aprovados — todos pelo contrato único de `src/features/motores`.
  - Seleção pela interface (por conversa e por agente/tipo de tarefa) e **pela conversa** ("use a OpenAI para esta pergunta",
    "responda usando o Qwen", "compare a resposta do Qwen com a da OpenAI", "qual IA está sendo usada agora?"). Pedir um
    provedor pago na conversa **não autoriza** o pagamento: vale a política (autorização, limites, classes de dados).
  - A resposta "qual IA está sendo usada" vem do **código** (metadado `modelo` de cada resposta, já gravado), não do modelo.
  - Memória, ferramentas, conhecimento e permissões continuam do Jardis: trocar de modelo não perde nada. Um provedor externo
    recebe só o necessário para a tarefa (`envio-minimo.ts`), nunca a memória inteira.
- [ ] **Pré-requisito de qualquer API paga — painel de modelos, consumo e custos e controles persistentes** (registrado em
  2026-12-06, ampliado no mesmo dia; disponível também no localhost; não exige contratar API para existir; ver
  `REAPROVEITAMENTO-OPENJARVIS-E-MATHEUS.md` §1 e `AVALIACAO-MODELOS-LOCAIS.md` §7):
  - tabela de consumo no PostgreSQL (esquema inspirado na telemetria do OpenJarvis): provedor, modelo, local × pago, tokens de
    entrada/saída/em cache, latência, TTFT, conversa, agente, empresa, usuário, tarefa;
  - quatro naturezas de valor **separadas**: custo **estimado** (tokens × preço autorizado), consumo **reportado** pelo provedor
    (`usage` da API), valor **faturado** (quando disponível) e processamento **local sem cobrança**;
  - limites diário e mensal em USD **persistentes**, com bloqueio de novas chamadas antes do envio (portão `autorizar()`);
  - painel em Next.js: provedor e modelo ativos (o efetivamente usado), provedores disponíveis, modelos locais × remotos,
    ativar/desativar provedores, seleção manual por conversa e por agente, comparação de respostas, custo por
    requisição/conversa/agente/empresa, consumo diário e mensal, histórico, latência e recursos locais (GPU por NVML, quando
    disponível); estimativa ao vivo durante a geração, sempre rotulada como estimativa;
  - credenciais configuradas com segurança (só no servidor/cofre; o painel mostra se existem, nunca o valor);
  - valores em **USD**, com conversão estimada em BRL opcional **identificando a taxa e a data**;
  - **tabela de preços versionada e atualizável** (com vigência e fonte); nenhuma tabela fixa no código como fonte permanente;
  - controles robustos: **reserva de orçamento** antes da chamada (chamadas simultâneas não estouram o limite), tentativas
    repetidas contadas, falhas e streaming interrompido registrados, **reconciliação** com o `usage` reportado; o limite reduz,
    mas não elimina, diferenças em relação ao faturamento externo;
  - **interruptor imediato** que desliga todos os provedores pagos;
  - os controles de orçamento do OpenJarvis **não** são reaproveitados (em memória e sem bloqueio).
  - O painel e os controles precisam estar **operacionais antes do primeiro teste real com uma API paga**.
- [ ] Ativar a OpenAI (local), **só com autorização e depois do painel acima**: credencial própria do Jardis, modelo, limites diário/mensal, classes de dados
  permitidas, tabela de consumo no PostgreSQL e roteamento por tarefa (começando por planejamento e agentes comerciais).
- [ ] Servidor remoto (etapa própria): PostgreSQL oficial central, OpenAI como provedor principal, Whisper/Kokoro em CPU
  conforme custo, sincronização do Obsidian por agente local, executor local opcional por conexão de saída.

### Avaliação do Qwen 3.5 4B quantizado — **realizada em 2026-12-06** (ver `AVALIACAO-MODELOS-LOCAIS.md`)
- [x] `qwen3.5:4b-q4_K_M` baixado (autorizado) e comparado com o 2B.
- [x] **Decisão do proprietário (2026-12-06): o Qwen 3.5 2B continua padrão.** O 4B foi removido (3.170 MiB recuperados);
  resultados preservados em `AVALIACAO-MODELOS-LOCAIS.md`. Outro modelo pode ser escolhido no futuro só por configuração.

#### Registro original (2026-12-04)
- **Objetivo:** verificar se melhora a interpretação, o raciocínio, a naturalidade em PT-BR e a precisão comercial sem comprar hardware.
- **Estimativa a confirmar:**
  - Pesos em Q4_K_M de ~2,5–3 GB, mais o cache de contexto. Com 16k tokens, ~3,5–4,5 GB de VRAM no total.
  - Cabe na GTX 1660 SUPER (6 GB) **sozinho**, mas aperta junto com o Whisper `small` na GPU. Opções: contexto de 8k, Whisper na
    CPU ou descarregar camadas para a CPU.
  - Velocidade esperada: ~1,5–2× mais lento que o 2B.
- **Medir, com dados fictícios:**
  - os mesmos testes de ponta a ponta da Etapa 11;
  - o tempo do primeiro trecho e da voz;
  - a VRAM e a RAM;
  - a qualidade comparada.
- **A evolução local não bloqueia o projeto:** pela arquitetura híbrida, tarefas exigentes podem ir à OpenAI quando autorizado.

### Arquitetura multiagentes (requisito central, registrado em 2026-12-06; ver `ARQUITETURA.md` §15)
- O Jardis é o **orquestrador central**: entende objetivos, planeja, divide em tarefas, delega, acompanha e consolida.
- Cada agente: identidade, especialidade, objetivos, instruções, ferramentas, conhecimento autorizado, permissões, modelo
  configurável, histórico, limites operacionais e financeiros, critérios de conclusão, pedidos de esclarecimento e de autorização.
- Recursos progressivos: delegação, dependências, execução sequencial (paralela quando o equipamento permitir), comunicação
  estruturada, memória compartilhada por permissão, retomada, agendamento, acompanhamento, aprovação humana, cancelamento,
  auditoria e proteção contra execuções repetidas ou descontroladas.
- **Autonomia progressiva e controlada:** autonomia não é autorização para acessar dados, enviar mensagens, comprar ou alterar
  sistemas externos. Um agente nunca tem mais permissão que o usuário responsável.
- Os agentes podem compartilhar o Qwen 2B local (uma execução por vez na GPU, com fila); não é preciso um modelo por agente.
- **Ordem:** 1º compras e pesquisa comercial da Nooo (fornecedores, produtos, cotações, comparação de preços/prazos/condições,
  negociação dentro das permissões, acompanhamento de respostas, análise de propostas, recomendações, compra mediante
  autorização, atualização de preços e disponibilidade no catálogo mesmo sem compra); 2º marketing da Netviu (pesquisa de
  mercado, campanhas, conteúdo, redes sociais, resultados); depois administração, financeiro, documentos, atendimento, vendas,
  catálogo, desenvolvimento, pesquisa e organização pessoal (possibilidades, não autorização).

### Encerramento da Etapa 11 (aprovado pelo proprietário em 2026-12-06)
- Encerrada com aprovação do proprietário. Divergência R$ 95 × R$ 92 conferida sem alterar o conhecimento: o banco do proprietário
  tem R$ 95 (o valor de R$ 92 vinha do banco de testes).
- Correção residual (Etapa 12.1): a proteção determinística de "sem registro" vale também para perguntas sobre fatos de empresas
  citadas (`perguntaSobreFatoDaEmpresa`), sem regras por assunto; conselhos, explicações e conversa geral seguem com o modelo. A
  interpretação do ecossistema só prevalece em pergunta de responsabilidade ("quem cuida do marketing?"). E2E: 8/8 consultas
  sem registro respondidas pelo código em duas rodadas.
- **Limitações conhecidas:** o 2B ainda pode errar em perguntas abertas com conhecimento parcialmente relacionado (a resposta é do
  modelo quando há registros); recuperação lexical sem embeddings (pgvector pronto e desligado); o teste manual do Obsidian
  (Etapa 08) e o tempo de fim da fala (Etapa 10) seguem pendentes de validação.

### Critérios para encerrar a Etapa 11 (2026-12-06)
- [x] Aprendizado geral, pessoal e comercial por critérios gerais; confirmação só depois de gravar.
- [x] Recuperação em outra conversa, inclusive pergunta genérica (teste 13) e atualização com histórico (testes 14–15).
- [x] Conversa de propósito geral sem regras comerciais em assuntos gerais (teste 17).
- [x] Nenhuma gravação por consulta, hipótese, resposta do modelo ou conversa; memória independente do modelo.
- [x] Decisão 2B × 4B registrada; requisitos de provedores, painel e multiagentes no ROADMAP.
- [x] **Validação manual do proprietário** dos cenários finais (aprovada em 2026-12-06).

### Etapa 12 — agentes comerciais da Nooo (sequência aprovada em 2026-12-06)
| Subetapa | Conteúdo | Situação |
|---|---|---|
| **12.1** | Arquitetura multiagentes (orquestrador, contrato comum, tarefas persistentes, fila do modelo local, aprovações), Pesquisa de Fornecedores (web pública, só leitura), Análise Comercial, painéis Agentes/Tarefas, incorporação segura ao conhecimento | 🟢 **Implementada e testada** (`AGENTES.md`); aguarda validação manual |
| 12.1 (núcleo) | Núcleo compartilhado Home/Admin: capacidades pelo registro de agentes, intenções de conteúdo, contexto empresarial seletivo, histórico em pedidos de elaboração, tabelas Markdown, texto nos eventos de áudio (`MEMORIA-E-APRENDIZADO.md` §26) | 🟢 **Implementada e testada**; aguarda validação manual junto da 12.1 |
| 12.1 (residuais) | Coerência com os registros (listagem pura pelo código, validação de negações no complemento), empresa ativa fora do prompt fixo, limite comprovado do 2B em ciência (`MEMORIA-E-APRENDIZADO.md` §27); avaliação do isolamento de builds (proposta, sem alteração) | 🟢 **Implementada e testada**; aguarda validação manual junto da 12.1 |
| 12.1 (pesquisa e provedores) | Central de pesquisa (SerpApi Google/Bing gratuita quando configurada, DuckDuckGo automático, franquia pela Account API, reservas atômicas, cache), provedores de IA pela política (Ollama padrão; OpenAI por simuladores; Gemini/Claude só contrato), telemetria e controles financeiros no PostgreSQL, cofre de credenciais, Configurações → Provedores e consumo e → Voz, dica de vocabulário na transcrição, isolamento de builds (`PESQUISA-E-PROVEDORES.md`) | 🟢 **Implementada e testada**; aguarda validação manual |
| 12.1 (inteligência híbrida) | Vercel AI Gateway e OpenAI Web Search no contrato compartilhado; modelo e pesquisa por agente; teto por tarefa; modelos verificados (Luna, Muse Ember 1.1, Kimi K2.6); metodologia de comparação (`INTELIGENCIA-HIBRIDA.md`) | 🟢 Implementada e testada só com simuladores; aguarda credenciais, autorização financeira e a avaliação do proprietário |
| 12.2 | Cotações e análise: pedido de cotação com aprovação específica, acompanhamento de respostas, comparação de propostas | ⏳ Só com autorização |
| 12.3 | Negociação e compras dentro de limites autorizados | ⏳ Só com autorização |
| 12.4 | Integração comercial com a Nooo (cadastro de fornecedores, preços e disponibilidade no catálogo) | ⏳ Só com autorização |
| depois | Marketing da Netviu (para Nooo, Vincis e ela mesma) | ⏳ |

### Preparação para a Etapa 12 (registrada antes da 12.1; itens marcados foram feitos na 12.1)
- [x] Registro de tarefas/execuções no PostgreSQL (estado, auditoria, retomada) e aprovação humana gravada no banco (12.1).
- [x] Ferramentas sob EgressGuard, SSRF e robots (ponte sem estado; isolamento lógico por empresa). Executor por empresa: só quando
  houver ferramenta com credencial por empresa (12.2+), ver `AGENTES.md` §4.
- Durante os agentes: pesquisa web de fornecedores e comparação/recomendação (12.1 ✅); cotações por e-mail (12.2); busca semântica
  (embeddings) se a recuperação lexical se mostrar insuficiente com dados reais.
- Antes da primeira API paga: o painel e os controles acima.

## Fora de escopo até autorização explícita

n8n, novos modelos de linguagem, serviços pagos (ElevenLabs, Zernio, API da Anthropic),
publicação ou exposição à internet, integração definitiva dos motores e agentes comerciais.
(A migração do protótipo para Next.js foi autorizada e feita na Etapa 09.)

## Prioridades comerciais (registradas na Etapa 10; item 1 iniciado na Etapa 12.1)

**1ª prioridade — Nooo (compras e catálogo):**
1. Pesquisa real de fornecedores e identificação de contatos — **feita na 12.1** (páginas públicas, com fontes; `AGENTES.md`).
2. Cadastro automático de fornecedores e contatos.
3. Solicitação de cotações, acompanhamento e comparação de propostas.
4. Negociação dentro de limites autorizados.
5. Atualização de preços e disponibilidade na Nooo, **inclusive de produtos vendidos sem estoque próprio** (independe de comprar).
6. Compras somente mediante autorização humana.

**Depois:** marketing da Netviu (para Nooo, Vincis e ela mesma).

**Voz — evoluções futuras da detecção de fim de turno (registradas em 2026-12-02; não iniciadas):**
1. **Detecção semântica de final de turno:** decidir se a pessoa terminou pelo conteúdo da frase (incompleta → continuar
   ouvindo), e não só pelo silêncio.
2. **Adaptação automática ao ritmo de fala individual:** aprender, por usuário, a duração típica das pausas e ajustar o
   tempo de espera dentro dos limites que ele configurou.
3. **Avaliar o LiveKit Turn Detector para execução local:** conferir licença, suporte ao português, consumo de CPU/RAM/VRAM
   no equipamento atual e latência adicional, antes de qualquer instalação (exige autorização: é um modelo novo).

**Tecnologias candidatas (só avaliação futura, sem instalação, contratação ou aprovação):** Zernio (métricas de redes sociais;
serviço externo pago, citado no Jarvis do Matheus).

**Próxima etapa sugerida (depende de autorização):** conhecimento e memória (PostgreSQL → projeção Markdown/Obsidian por
empresa, BM25/tsvector/pgvector, grafo), gestão de usuários no painel e executor por empresa antes de qualquer ferramenta.


## Escopo futuro da central de pesquisa (registrado em 2026-12-10; não implementado)
A central (`src/features/pesquisa`) servirá, cada uso com etapa autorizada: conhecimento geral, pesquisa de mercado, marketing
(Netviu), tecnologia, concorrentes, produtos e informações empresariais públicas. Hoje só o agente de Pesquisa de Fornecedores a
usa. Pendências de provedores: adaptadores Gemini e Anthropic (este pelo SDK oficial, dependência nova a coordenar), primeiro
teste real pago só com autorização (`PESQUISA-E-PROVEDORES.md` §4).
