# Agentes do Jardis (Etapa 12.1, 2026-12-06)

> Arquitetura multiagentes e primeiro agente empresarial. Equipe responsável: **Claude Code** (administração, IA, agentes,
> ferramentas, segurança). Requisitos: `ROADMAP.md` (arquitetura multiagentes) e `ARQUITETURA.md` §15.
> Legenda de situação como em `INVENTARIO-DE-RECURSOS.md`: ✅ testado · 🟠 parcial · ⏳ planejado.

## 1. Visão geral

```
Conversa (texto/voz, Geral ou empresa)
  └─ prepararConhecimento → tratarPedidoDeAgente (orquestrador, determinístico)
       ├─ não é pedido de trabalho → fluxo normal (conhecimento + modelo)
       ├─ falta informação / sem empresa / sem permissão → pergunta do CÓDIGO (nenhuma tarefa)
       └─ pedido válido → TAREFA no PostgreSQL (pendente) + resposta do código com link
Executor (no processo do servidor Next.js, como o laço do Obsidian)
  └─ a cada 3 s: recupera interrompidas → reivindica 1 pendente (FOR UPDATE SKIP LOCKED) → executa no escopo RLS
       do solicitante → etapas reais, eventos, limites, cancelamento → resultado com fontes
       → (colaboração) cria a tarefa do próximo agente → aviso na conversa de origem
Painel: /admin/agentes · /admin/tarefas · /admin/tarefas/<id> (cancelar, fontes, histórico, guardar no conhecimento)
```

Sem Redis, filas distribuídas, Kubernetes ou processos novos: fila no PostgreSQL, uma tarefa por vez (o modelo local é um só).

## 2. Contrato comum (`src/features/agentes/types/agente.ts`) ✅

Cada agente é uma `DefinicaoAgente` revisável no código; a tabela `agentes` guarda o que é configurável (estado, provedor, modelo).

| Campo | Uso |
|---|---|
| `slug`, `nome`, `descricao`, `especialidade`, `objetivos`, `instrucoes` | identidade e instruções (conteúdo externo nunca as altera) |
| `ferramentas` | `busca_web`, `leitura_pagina`, `modelo_local` (autorizadas) |
| `dominios` | domínios de atuação → empresas responsáveis (contextos permitidos) |
| `conhecimento` | acesso ao conhecimento existente (sempre pelo escopo do solicitante) |
| `permissoesExigidas` | o **solicitante** precisa delas no contexto; conferidas ao pedir **e de novo ao executar** |
| `acoesComAprovacao` | ações externas futuras; **nenhuma habilitada** nesta etapa |
| `limites` | segundos, buscas, páginas e chamadas ao modelo por tarefa |
| `criteriosConclusao`, `etapas` | conclusão e progresso real (etapas concluídas / previstas) |
| `parametros` (Zod) | entrada validada; `prepararEntrada` monta a entrada a partir da mensagem ou diz o que falta |
| `reconhecimento` | famílias de verbos × objetos que o orquestrador usa (dados do agente, não regras por frase) |
| `executar(ctx)` | recebe `etapa()`, `evento()`, `consumir()`, `usouModelo()`, `resultadoDaTarefa()`, `sinal` de cancelamento |

Preparado para: delegação (`tarefa_pai_id`, `proxima`), dependências e execução sequencial (fila), comunicação estruturada
(resultado JSON validado), pedidos de esclarecimento (decisão `pergunta`) e de aprovação (`aprovacoes`). Paralelismo: não
nesta máquina (uma GPU de 6 GB); o contrato não impede.

## 3. Tarefas persistentes (`drizzle/0007_agentes_tarefas.sql`) ✅

- `tarefas`: id, objetivo, solicitante, contexto, agente, criada/iniciada/concluída, estado, etapas previstas/concluídas, etapa
  atual, resultado (JSON com `resumo`, `dados`, `fontes`), erro, chave de duplicidade, tentativas, pedido de cancelamento,
  modelo usado, sinal de vida, tarefa pai, conversa de origem.
- Estados: `pendente`, `planejamento`, `execucao`, `aguardando_autorizacao`, `concluida`, `falhou`, `cancelada`.
- `tarefa_eventos`: histórico (criada, início, etapas, buscas, páginas, fontes indisponíveis, conteúdo suspeito, falhas do
  modelo, delegação, cancelamento, conclusão). Sem DELETE para a aplicação.
- **Duplicidade:** índice único parcial (contexto + chave) enquanto a tarefa está ativa; a chave normaliza caixa, acentos e espaços.
- **Interrompida nunca vira concluída:** `jardis_recuperar_tarefas_interrompidas` (sem sinal de vida há 90 s) devolve à fila se
  houver tentativa (máx. 2; as pesquisas são só leitura) ou marca `falhou`/`cancelada`, com evento.
- **Solicitante sem acesso:** `jardis_encerrar_tarefa_sem_acesso` encerra como falha só se o vínculo realmente não existe mais.
- **RLS:** a tarefa só é vista/alterada pelo solicitante, no contexto que ele pode ver; a fila é reivindicada por função
  `SECURITY DEFINER` que devolve só id, solicitante e contexto (o executor abre o escopo do solicitante).
- **Cancelamento:** pendente → cancelada na hora; em andamento → pedido gravado, o executor para na próxima verificação
  (entre etapas, durante esperas e matando o processo da ferramenta). O resultado parcial não é gravado.

## 4. Coordenação do modelo local (`src/features/motores/lib/fila-modelo.ts`) ✅

- Um único Qwen 3.5 2B atende conversa, voz e agentes. **A conversa tem prioridade:** enquanto houver turno ativo (texto ou
  voz), nenhuma chamada de agente começa (espera máx. 60 s). Agentes: uma chamada por vez (FIFO).
- Mesmo modelo e mesmo `num_ctx` da conversa, `keep_alive 10m`: o Ollama não recarrega o modelo (não há dois modelos na GPU).
- Chamada com JSON restrito por esquema, temperatura 0, tempo máximo de 45 s; Ollama só em localhost. Falha do modelo nunca
  vira chamada paga: o agente segue só com a extração determinística e registra o evento.
- Execuções ilimitadas: impedidas pelos limites da tarefa e por uma tarefa por vez.

**Isolamento por empresa (avaliação):** isolamento **lógico** no Jardis (tarefa por contexto, RLS, permissões do solicitante,
ponte de ferramentas sem estado e sem variáveis do Jardis). Uma instância do OpenJarvis por empresa **não** foi adotada: as
ferramentas usadas não guardam estado nem credenciais, e cada instância seria mais um processo Python completo (servidor, ferramentas e dependências) na RAM, com o WSL limitado a 10 GB.
Volta a ser necessária quando houver ferramentas com credenciais por empresa (e-mail, WhatsApp, catálogo) — Etapa 12.2+.

## 5. Ferramentas (reaproveitamento do OpenJarvis) ✅

`scripts/ferramentas/openjarvis_ferramentas.py`, executado com o Python do OpenJarvis instalado (Apache-2.0; nada modificado):

| Ferramenta | Origem | Proteções |
|---|---|---|
| `busca` | `WebSearchTool` com motor **DuckDuckGo** (`ddgs`, gratuito, sem chave) | `EgressGuard` nos termos (bloqueia caminhos locais, credenciais, arquivos sensíveis) |
| `pagina` | `WebSearchTool._fetch_url` (6.000 caracteres, sem PDF) | `check_ssrf` a cada redirecionamento (bloqueia 127.0.0.1, rede interna, 169.254.169.254); respeita **robots.txt** |
| ambas | `InjectionScanner` | conteúdo com padrões de instrução maliciosa é marcado e tratado só como dado |

- O motor "auto" do OpenJarvis mandaria consultas ao You.com; o Jardis força DuckDuckGo.
- Ambiente mínimo do processo (sem `DATABASE_URL`, segredos ou credenciais do Jardis), tempo máximo de 45 s, uma ferramenta por vez.
- Não contorna proteções (sem trocar user-agent, sem burlar robots, captcha ou login); páginas protegidas ficam como fonte indisponível.
- Falha da ferramenta = falha registrada; nunca resultado simulado. Simuladores só existem nos testes, rotulados `simulador-de-teste`.
- Não existe endpoint REST do OpenJarvis para executar uma ferramenta isolada; por isso a ponte (sem estado) em vez de uma API.

## 6. Agente 1 — Pesquisa de Fornecedores ✅ (testado com pesquisa real)

Etapas: planejar → buscar na web (3 consultas derivadas do produto) → ler as páginas dos candidatos (até 6; marketplaces não são
lidos como fornecedor) → extrair e verificar → organizar.

- **Extração determinística** (`lib/extracao-pagina.ts`): e-mails, telefones (BR), CNPJ, localização (Cidade - UF, CEP), preços
  em R$ **na mesma frase** de uma menção ao produto (valores de condição — "frete acima de", "a partir de", parcelas — são
  excluídos) e frases de condições (frete, mínimo, atacado, pagamento, garantia, entrega).
- **Modelo local** só classifica (vende o produto: sim/não/incerto) e **propõe** o nome comercial; o nome só vale se estiver no
  texto da página ou no título (ancoragem). O texto externo vai delimitado como dado não confiável.
- **Condição de cada informação:** `verificado_na_pagina` (lido em `fonte`) ou `trecho_do_buscador` (não confirmado). Marketplaces:
  "vendedores terceiros, não verificados". Divergência entre resumo do buscador e página é registrada. O que faltou é listado.
- **Preço publicado ≠ cotação formal** (aviso sempre presente). O conhecimento geral do modelo nunca prova que um fornecedor existe.

**Execução real (e2e, 2026-12-06, "kits de transmissão para motocicletas Honda CG 160"):** 48 s; 3 páginas lidas; Moto Clube Honda
(e-mail e 2 telefones publicados), Loja Honda Endo Moto (3 telefones), Winner Honda Store (preço publicado R$ 385,59 verificado na
página); 2 anúncios do Mercado Livre como terceiros; 1 das 3 buscas falhou no DuckDuckGo (registrada). Limitações observadas: lojas
que montam o preço por JavaScript não expõem o valor no HTML lido (preço "não encontrado"); localização raramente aparece no texto
da página de produto.

## 7. Agente 2 — Análise Comercial ✅ (determinístico)

Criado automaticamente pela pesquisa quando há fornecedores (colaboração coordenada pelo Jardis). Sem modelo de linguagem:
duplicidades (CNPJ, e-mail, telefone, nome lido na página), comparação só entre fornecedores com **um** preço verificado na página,
lacunas, qualidade da fonte (suspeita → baixa) e recomendações de prioridade para cotação. Limitações explícitas: anúncios podem
não incluir frete, impostos ou quantidade mínima; equivalência de produto não garantida.

## 8. Memória (§12 do pedido) ✅

- Resultado bruto fica na tarefa (com origem, data e condição). **Nada é gravado no conhecimento automaticamente.**
- "Guardar no conhecimento" (ação do usuário na página da tarefa): só dados verificados na página, como fatos do contexto da
  tarefa, origem `agente`, confirmação `terceiro`, evidência = URL + data + trecho, pelo contrato `proporComoAgente`.
- Fonte mais fraca **nunca** sobrescreve fato confirmado pelo proprietário: vira conflito (teste: e-mail divergente).
- Sem memória por agente: a memória é do Jardis (PostgreSQL → Obsidian), com histórico, auditoria e permissões existentes.

Categorias: resultado bruto (tarefa) · informação externa verificada (`verificado_na_pagina`) · conhecimento consolidado (fato
`terceiro` incorporado) · informação confirmada pelo proprietário (`fornecido_proprietario`).

## 9. Aprovação humana (§13) ✅ mecanismo · nenhuma ação habilitada

`aprovacoes` + `lib/aprovacoes.ts`: ação exata + parâmetros + destinatário + empresa + responsável + validade (máx. 72 h), assinatura
canônica (SHA-256), uso único e atômico. Pendente, expirada, negada, já usada ou com qualquer diferença → a ação não acontece.
Agentes não criam decisões nem elevam permissões; decidir exige `aprovacoes:decidir` no contexto (rota conferida). Nesta etapa
nenhuma ação externa existe para consumir aprovações (e-mail, WhatsApp, cotação, compra, pagamento: **não autorizados**).

## 10. Permissões

- Novas: `tarefas:solicitar` (proprietário, administrador, colaborador) e `aprovacoes:decidir` (proprietário, administrador),
  removidas quando não há vínculo com o contexto.
- Empresa da tarefa: a citada; senão, a responsável pelo domínio do agente (fornecedores → Nooo); senão, a única empresa do
  usuário; senão, pergunta.

## 11. Interface

- Conversa: resposta do código "Criei a tarefa…", cartão "Tarefa em segundo plano · acompanhar"; ao concluir, o executor grava o
  resumo na mesma conversa (atualização automática a cada 5 s só enquanto houver tarefa aberta). Pedido repetido: "já está em andamento".
- `/admin/agentes`: nome, especialidade, estado, modelo, ferramentas, limites, ações externas (nenhuma), tarefas do usuário.
- `/admin/tarefas` e `/admin/tarefas/<id>`: objetivo, empresa, agente, estado, etapas reais, resultado, fontes, divergências,
  o que faltou, erros, histórico, tarefa seguinte, cancelar e guardar no conhecimento. Atualização a cada 3 s enquanto ativa.

### 11.1 Perguntas sobre capacidades (2026-12-06)

"Você consegue pesquisar…?", "quais agentes você tem?", "o que você não consegue fazer?" são respondidas pelo **código**
(`lib/capacidades.ts`), a partir deste registro, do estado em `agentes`, do executor (`JARDIS_AGENTES`) e das permissões
do usuário no contexto responsável pelo domínio do agente — nunca pelo conhecimento interno do modelo. Situações exibidas:
disponível; existe, sem permissão; temporariamente indisponível; acionado por colaboração. Ações externas aparecem como
funcionalidades futuras (com aprovação específica) e pesquisa geral na internet como inexistente. A pergunta **não cria
tarefa**; "você pode levantar fornecedores de X?" (pedido educado, agente reconhecido) continua criando. Novos agentes
entram automaticamente na resposta. Detalhes: `docs/MEMORIA-E-APRENDIZADO.md` §26.

## 12. Testes

- Integração (`testes/integracao/agentes.testes.ts`, 21 testes, simuladores rotulados, banco `jardis_testes`): orquestrador,
  extração, análise, execução completa, falha da ferramenta, duplicidade, cancelamento antes e durante, limites, recuperação,
  permissão conferida na execução, RLS, conversa, aprovações, incorporação sem sobrescrever.
- E2E (`testes/e2e/agentes.e2e.ts`, navegador real, pesquisa **real** só leitura): fluxo de aceitação completo + correção residual.

## 13. Falhas registradas e classificação (melhoria contínua, §17)

| Falha | Classe | Correção |
|---|---|---|
| "Frete grátis acima de R$ 500" virava preço do produto | programação (extração) | preço na mesma frase do produto + exclusão de valores de condição |
| Tarefa de solicitante sem acesso ficaria presa em "planejamento" | programação (segurança) | `jardis_encerrar_tarefa_sem_acesso` |
| Consulta empresarial com domínio citado ("horário de atendimento da Vincis") ia ao modelo, que inventava | programação (precedência da interpretação) | interpretação só prevalece em pergunta de responsabilidade |
| Preço montado por JavaScript não aparece no HTML | limite da ferramenta (sem navegador) | registrado como "não encontrado"; navegador sem cabeça só com autorização |
| Busca do DuckDuckGo falha às vezes | serviço externo | evento `ferramenta_falhou`; as outras consultas seguem |

Nenhuma falha atribuída ao 2B nesta etapa: o modelo só classifica e propõe nome ancorado; sem ele (desligado ou falhando) o
agente continua determinístico.

## 14. Fora desta etapa

Cotações reais, contato com fornecedores, e-mail, WhatsApp, negociação, compra, pagamento, catálogo da Nooo, marketing
(sequência no `ROADMAP.md`: 12.2 cotações e análise · 12.3 negociação e compras · 12.4 integração comercial com a Nooo · depois marketing).

## 15. Central de pesquisa (2026-12-10)

O agente de Pesquisa de Fornecedores busca pela **central de pesquisa** (`PESQUISA-E-PROVEDORES.md`): o executor cria as
ferramentas da tarefa com `ferramentas.paraTarefa({tarefaId, usuarioId, contextoId, agente})`, e a busca vai à SerpApi
(Google/Bing, quando configurada e com franquia) ou ao DuckDuckGo. A leitura de páginas continua pela ponte do OpenJarvis.
Simuladores de teste sem `paraTarefa` seguem funcionando. Quando todos os provedores falham, a tarefa falha com a lista dos
mecanismos tentados e o motivo (nada inventado); `ferramenta` no resultado registra os provedores efetivamente usados. Nenhum
agente novo foi criado.

## 16. Formação profissional do agente 01 (2026-12-10)

O agente Pesquisa de Fornecedores passou a ser um **Especialista em Sourcing** com ficha profissional versionada (1.0.0),
metodologia em 5 etapas registradas, tipo de fornecedor e localização verificados com evidência, entrega em tabela na conversa e
experiência aprovada pelo proprietário. **Mudanças de comportamento em relação ao §6/§7:** a Análise Comercial só é acionada quando
o pedido menciona comparação, preços, cotação, análise ou negociação; o limite de consultas por tarefa vem de Configurações →
Provedores e consumo (`consultasPorTarefa`, padrão 4); perguntas como “Quem vende colchões no atacado?” viram tarefa.
Detalhes: [FORMACAO-DE-AGENTES.md](FORMACAO-DE-AGENTES.md).

**Ficha 1.1.0 (2026-12-10):** a 4ª e a 5ª etapas passaram a ser “Avaliar e reformular a estratégia” e “Verificar e consolidar a
entrega” (eventos `avaliacao` e `reformulacao`). Limites do agente: 12 páginas e 12 chamadas ao modelo; consultas continuam
limitadas pela configuração. Detalhes: [FORMACAO-DE-AGENTES.md](FORMACAO-DE-AGENTES.md) §10.

**Ficha 1.2.0 (2026-12-10):** fornecedores regionais são procurados primeiro no Google Maps (SerpApi, mesma franquia e mesmo
limite de consultas da tarefa), com a pesquisa normal do Google para complementar e verificar. `FerramentasAgente.busca` aceita
`opcoes.mecanismo = "google_maps"` (retrocompatível: ferramentas sem mapa fazem a pesquisa normal; o mecanismo efetivo vem em
`motor`). Detalhes: [FORMACAO-DE-AGENTES.md](FORMACAO-DE-AGENTES.md) §11.

**Ficha 1.3.0 (2026-12-10):** localizações interpretadas pela base local de municípios do IBGE; localidade provavelmente errada
(ex.: transcrição “Belo Horizonte de Contagem”) vira **pergunta antes de criar a tarefa** (nenhuma consulta), e “sim” confirma o
pedido sugerido; nome e categoria do mapa são sinais, não provas. Detalhes: [FORMACAO-DE-AGENTES.md](FORMACAO-DE-AGENTES.md) §12.

## 17. Inteligência híbrida (2026-12-11)

Cada agente pode ter modelo e ferramenta de pesquisa próprios (Configurações por agente, na ficha): `ctx.modelo` substitui a
chamada direta ao Qwen (padrão inalterado), e a busca pode usar a OpenAI Web Search com ancoragem nas fontes. Bloqueios caem no
Qwen local/código e na central; nunca em outro modelo pago. A ficha, as instruções e as permissões não mudam. Detalhes:
`docs/INTELIGENCIA-HIBRIDA.md`.
