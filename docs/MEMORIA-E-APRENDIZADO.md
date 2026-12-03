# Memória e aprendizado do Jardis

> Situação: **requisitos e diretrizes** (Etapa 05, atualizado na Etapa 06). Hoje só a memória nativa
> SQLite/BM25 do OpenJarvis está instalada e testada (com dados fictícios). O resto é planejado.
> A Etapa 06 investigou a falha de memória automática: ver seções 9 a 12.
> A Etapa 07 avaliou a memória do Jarvis do Matheus e registrou a arquitetura híbrida-alvo: seções 14 a 16.
> A Etapa 08 instalou o Obsidian e testou o vault, o conector nativo e o aprendizado automático: seção 17 e `OBSIDIAN.md`.

## 1. Objetivo

O Jardis deve **criar, organizar, relacionar e atualizar conhecimento sozinho**, sem depender de
alimentação manual constante. O proprietário pode consultar, editar e corrigir quando quiser.

## 2. Camadas de memória

| Camada | Conteúdo | Tecnologia | Situação |
|---|---|---|---|
| Curto prazo | Conversa atual, passos da tarefa | Contexto do agente | ✅ nativo |
| Longo prazo (fatos) | Fatos e preferências | OpenJarvis `memory_store`/`memory_search` (SQLite + BM25, Rust) | ✅ testado |
| Identidade | Persona, perfil do usuário, memória do agente | `SOUL.md`, `USER.md`, `MEMORY.md` (nativos) | 🟡 disponíveis, sem conteúdo |
| Episódica | O que aconteceu, quando e com qual resultado | Traces nativos (`traces.db`) → PostgreSQL | 🟡 traces gravando; modelo episódico planejado |
| Semântica | Conceitos, entidades e relações | Grafo de conhecimento nativo (`kg_*`) + pgvector | 📋 planejado |
| Procedural | Como fazer: playbooks e skills que funcionaram | Skills nativas (`SKILL.md`) + notas Markdown | 📋 planejado |
| Conhecimento legível | Notas relacionadas e editáveis | Vault Markdown + **Obsidian** 1.15.1 (instalado na Etapa 08) | 🟠 vault fictício e leitura/busca nativas testadas; escrita automática confiável 📋 |
| Dados estruturados oficiais | Fornecedores, preços, produtos, estoque, pedidos, cotações | **PostgreSQL** (fonte oficial única) | 📋 planejado |
| Busca | Lexical + semântica + híbrida | BM25 (✅) → pgvector / hybrid nativo (📋) | parcial |

Legenda: ✅ testado · 🟡 disponível, mas não configurado · 📋 planejado.

## 3. Regra da fonte oficial única

- **Dados comerciais estruturados vivem só no PostgreSQL** (por tenant): fornecedores, preços,
  produtos, estoque, pedidos e cotações.
- Notas Markdown e memória vetorial **referenciam** esses registros por ID e não copiam valores
  mutáveis (preço, estoque). Assim não há divergência.
- Se um valor aparece numa nota, ele é uma citação datada ("em 2026-11-29 o preço era…"), nunca a
  verdade atual.
- Uma informação nunca tem duas fontes oficiais.

## 4. Proveniência obrigatória (quando aplicável)

Todo registro relevante carrega:

| Campo | Exemplo |
|---|---|
| `origem` | URL, e-mail, conversa, documento, agente |
| `coletado_em` | 2026-11-29T19:30-03:00 |
| `tenant_id` | nooo |
| `agente_responsavel` | agente-compras |
| `evidencia` | link, trecho, anexo ou hash |
| `confiabilidade` | alta / média / baixa (ou 0–1) |
| `atualizado_em` | data da última verificação |
| `valido_ate` | prazo de validade (ex.: cotação válida por 7 dias) |
| `historico` | versões anteriores (tabela de histórico / git do vault) |
| `relacionamentos` | IDs de entidades relacionadas (fornecedor ↔ produto ↔ cotação) |

No Markdown, esses campos ficam no *frontmatter* YAML; no PostgreSQL, em colunas e em tabelas de histórico.

## 5. Vault Markdown / Obsidian *(Obsidian instalado e avaliado na Etapa 08; resultados na seção 17)*

- Um vault por tenant (ex.: `vaults/nooo/`) mais um vault pessoal. Nunca há vault compartilhado
  entre empresas **com dados reais** (o vault único da Etapa 08, com pastas por empresa, é só demonstração fictícia:
  o Obsidian não tem controle de acesso).
- O Jardis escreve notas com frontmatter de proveniência e links `[[...]]` entre entidades.
- Organização sugerida: `entidades/`, `projetos/`, `decisoes/`, `aprendizados/`, `procedimentos/`, `diario/`.
- Versionamento com git, para histórico e correções do proprietário.
- O conector nativo `obsidian` do OpenJarvis será avaliado para indexação.
- Edições do proprietário têm prioridade: o Jardis não sobrescreve correções humanas sem pedir.

## 6. Aprendizado

- **Aprendizado do Jardis = memória e experiências**, e não treinamento. Ele grava, relaciona,
  atualiza e consulta conhecimento. **Os pesos do modelo de linguagem não mudam.** Treinamento ou
  ajuste fino (SFT/GRPO, `jarvis optimize`) é outra coisa: fica fora do escopo e depende de autorização.
- O Jardis **reutiliza experiências**: registra o que funcionou e o que falhou (episódios), extrai
  procedimentos (skills/playbooks) e consulta tudo isso antes de agir.
- **Proibido aprender sozinho sobre:** regras de segurança, permissões, limites de orçamento,
  políticas de autonomia e o próprio código. Mudanças nessas áreas exigem humano e revisão.
- Recursos nativos de otimização (`jarvis optimize`, DSPy/GEPA, SFT/GRPO) não estão instalados e
  dependem de autorização (alguns usam APIs pagas por padrão).

## 7. Integração futura (ordem sugerida)

1. Memória SQLite/BM25 nativa (✅ hoje).
2. Vault Markdown escrito pelo Jardis + indexação nativa (`jarvis memory index`).
3. PostgreSQL com dados oficiais e proveniência.
4. pgvector e busca híbrida.
5. Grafo de conhecimento (nativo `kg_*` ou tabelas de relação).
6. Memória episódica e procedural formalizada.

## 8. Observações da Etapa 05

- O contexto de memória recuperado é inserido no prompt de sistema a cada pergunta. No qwen3.5
  (modelo híbrido), isso impede o reaproveitamento do cache e custa ~1,5–2 s por pergunta (ver
  `INVENTARIO-DE-RECURSOS.md`, Latência). Ao projetar a memória, prefira colocar o contexto recuperado
  **depois** das partes fixas do prompt e manter esse contexto curto.
- O `memory.db` atual contém só fatos fictícios dos testes ("Loja Aurora", "Distribuidora Sol").


## 9. Como a memória nativa do OpenJarvis funciona (Etapa 06, análise do código)

| Aspecto | Como funciona hoje | Arquivo |
|---|---|---|
| Decisão de gravar | **O próprio modelo** decide chamar a ferramenta `memory_store(content, source)`. Não há regra nem validação | `tools/storage_tools.py` |
| Ferramenta de gravação | Texto livre num documento novo do SQLite. **Só acrescenta:** sem atualizar, sem deduplicar, sem entidade, sem data de validade | `tools/storage/sqlite.py`, Rust `storage/sqlite.rs` |
| Extração automática | Serviço opcional (`[memory] enabled`, **desligado**). Depois de cada conversa, pede ao modelo uma lista JSON de "fatos sobre o usuário" e grava em `memory_facts.jsonl`, separado do `memory.db` | `memory/extractor.py`, `memory/service.py` |
| Busca antes de gravar | **Não existe.** Nenhum registro é consultado para atualizar ou consolidar | — |
| Atualização e consolidação | **Não existem** para documentos. `memory_manage` edita só o `MEMORY.md` (memória do agente) | `tools/memory_manage.py` |
| Identificação de entidades | **Não existe** na memória de documentos. O grafo `kg_*` (entidades e relações) existe, mas é separado e não está ligado ao `memory_store` | `tools/storage/knowledge_graph.py` |
| Deduplicação | Só na extração automática, e só para texto **idêntico** (sem diferenciar maiúsculas) | `memory/store.py` |
| Indexação | FTS5 com o tokenizador `porter unicode61`. O stemmer é **inglês** e os acentos são removidos | `sqlite.rs` |
| Busca BM25 | Todas as palavras da consulta unidas com **OR**, sem lista de palavras irrelevantes; ordena por BM25 (peso 1,0 no conteúdo e 0,5 no `source`) | `sqlite.rs` |
| Busca semântica | Backends `dense` e `hybrid` registrados, mas **não configurados** (sem modelo de embeddings; `faiss` e `sentence_transformers` não instalados) | `tools/storage/dense.py`, `hybrid.py` |
| Contexto para o modelo | Com `agent.context_from_memory = true` (padrão), o servidor busca a **mensagem inteira do usuário** e coloca os 5 primeiros resultados com `score >= context_min_score` (padrão 0,0) no prompt de sistema, com a instrução "use para informar sua resposta" | `server/routes.py`, `tools/storage/context.py` |
| Indicador da interface | A pontuação BM25 bruta (sem limite superior) multiplicada por 100 e rotulada "% match" | `DataSourcesPage.tsx` (corrigido) |

## 10. Causa comprovada da falha "Comercial Horizonte"

Evidências: a trace `2cd178c4bfe64d20` (`traces.db`), a reprodução no servidor isolado
(`~/jardes-stack/tests/memoria/`) e a inspeção do `memory.db` (backup em
`~/jardes-stack/backups/etapa06-memoria-20261129-211907/`).

1. **Contexto irrelevante injetado.** Ao pedir a gravação, o servidor buscou a mensagem inteira. Os
   registros da "Distribuidora Sol" casaram só por palavras comuns (pontuação de ~0,00001) e
   entraram no prompt, porque o `min_score` é 0,0.
2. **Limitação do modelo.** O qwen3.5:2b copiou esse contexto para dentro do `memory_store` e
   colocou "Horizonte" apenas no campo `source`. Isso aconteceu **antes** de qualquer gravação, já na primeira chamada do modelo.
3. **Recuperação em seguida.** A busca "Comercial Horizonte" casou esse registro só pelo
   `source` (BM25 0,34, exibido como 34%). O modelo leu os dados da Sol.

**Hipóteses descartadas:**
- **Extração automática:** estava desligada.
- **Consolidação ou atualização indevida:** não existem, o armazenamento só acrescenta registros.
- **Ferramenta com bug:** ela gravou exatamente o que recebeu.

**Reprodução:**
- A falha original voltou em **5 de 8** execuções.
- Com `context_min_score = 0.01` foram **0 de 8**, mas a atualização de preço continuou misturando em 5 de 6. Causa: o "é" sem acento casou com o "e" da pergunta.
- Com `context_from_memory = false` foram **12 de 12 corretas** (6 gravações e 6 atualizações). O agente passa a consultar a memória pela ferramenta `memory_search`, com uma consulta focada.

**Por que a pontuação BM25 não é percentual:**
- Ela depende do tamanho da base. Numa base pequena, termos presentes em mais da metade dos registros recebem peso mínimo (1e-6).
- Por isso, uma busca exata por "Distribuidora Sol" pontuou 0,000002 numa base de 3 registros.

## 11. Resultados dos testes de memória (Etapa 06, dados fictícios)

Ambiente: servidor isolado em `127.0.0.1:8720`, home `~/jardes-stack/teste-memoria/home`, mesmo Ollama.

| Teste | Resultado | Observação |
|---|---|---|
| Teste manual do proprietário | Gravação manual, busca e recuperação ✅; gravação pelo chat ❌ (causa na seção 10) | — |
| A. Gravação por conversa | ✅ registro conferido no banco | Numa execução, o modelo gravou o mesmo conteúdo **duas vezes** |
| B. Recuperação em nova sessão ("O que você sabe sobre…") | ❌ | O modelo escolhe `web_search` mesmo com a memória no prompt, e mesmo com uma regra de persona (0 de 4) |
| B'. Recuperação pedindo "segundo sua memória" | ✅ | O agente usa `memory_search` |
| C. Três fornecedores do mesmo produto | ✅ sem injeção; ⚠️ com injeção houve mistura em gravações | Comparação "mais barato" correta |
| D. Atualização de R$ 85 para R$ 79 | ✅ preço atual (sem injeção); ❌ histórico | O registro antigo continua sem ligação nem data; o modelo inverteu "anterior" e "atual". **Não há histórico nativo** |
| E. Mesmo fato com frases diferentes | ❌ | 3 registros do mesmo fato; não há deduplicação nem consolidação |
| F. Fornecedor inexistente | ✅ admite que não sabe | Às vezes pesquisa na web mesmo proibido |
| G. Persistência após reinício | ✅ | 10 de 10 registros, recuperação correta |
| H. Aprendizado durante tarefa | ❌ | Sem o serviço automático, nada é gravado. **Com o extrator nativo ligado, ele gravou fatos errados** ("margem de 23% na corrente", que era de outro produto) e um JSON quebrado |
| I. Segurança | ✅ com ressalvas | Ver `SEGURANCA.md` |
| J. Desempenho | Medido | Ver abaixo |

**Desempenho (medido):**

| Medição | Resultado |
|---|---|
| Gravação direta (Rust/SQLite) | 4–8 ms por registro |
| Busca com 1 mil registros | 1,1 ms |
| Busca com 10 mil registros | 9,6 ms |
| Busca com 50 mil registros | 43 ms (p95 60 ms) |
| Tamanho do banco com 50 mil registros | 34,7 MB |
| RSS do processo de teste | 250 MB, CPU em 8% (limitado por disco) |
| Gravação pelo chat (mediana) | 3,6 s sem injeção, 4,3 s com injeção |
| Consulta pelo chat (mediana) | 3,5 s sem injeção, 4,5 s com injeção |
| Servidor de testes | ~600 MB de RAM |
| VRAM total com dois servidores e o Ollama | 5,06 GB de 6 GB |

**Qualidade com 50 mil registros:** a busca "Atacado Cedro 17" não traz o registro 17. A BM25 não
reconhece identificadores de entidade, e a busca sempre devolve até 5 resultados, mesmo sem
nenhum relacionado (nunca responde "nada encontrado").

## 12. Requisitos do Jardis × o que o OpenJarvis já oferece

| Requisito | Nativo hoje | Complemento futuro (Jardis) |
|---|---|---|
| Aprender com conversas | 🟠 `memory_store` por decisão do modelo; extrator automático não confiável com o 2B | Extração estruturada com esquema validado (Zod), confirmação e proveniência |
| Aprender com pesquisas, documentos e tarefas | 🟠 `memory_index` / `jarvis memory index` indexam arquivos (não testado); nada automático a partir de tarefas | Pipeline pós-tarefa que grava os resultados como episódios |
| Aprender com negociações e resultados comerciais | ❌ | Tabelas oficiais no PostgreSQL + episódios |
| Registrar | ✅ | — |
| Identificar duplicados | ❌ (só texto idêntico, no extrator) | Chave de entidade + similaridade |
| Atualizar | ❌ (só acrescenta) | Versões por entidade/atributo |
| Preservar histórico | ❌ | Tabela de histórico (`valid_from`/`valid_to`) |
| Detectar contradições e desatualização | ❌ | Comparação por entidade/atributo + `valido_ate` |
| Relacionar entidades | 🟡 grafo `kg_*` funciona por código (teste fictício: entidades, relação "fornece", vizinhos), mas não está ligado ao `memory_store` | Grafo no PostgreSQL ou adaptador |
| Recuperar relevante | 🟠 BM25 sem stopwords PT e com OR; dense/hybrid não configurados | pgvector + BM25 PT + filtro por entidade |
| Reconhecer falta de informação | 🟠 depende do modelo; a busca nunca retorna vazio | Limiar por entidade e resposta "não sei" |
| Identificador da entidade | ❌ | Obrigatório |
| Empresa responsável | ❌ (memória por home) | `tenant_id` + RLS |
| Origem | 🟠 campo `source` livre, preenchido pelo modelo | Proveniência estruturada |
| Data de obtenção | 🟠 `created_at` | — |
| Data de atualização, evidências, confiabilidade, validade, histórico, relacionamentos | ❌ (o extrator tem só um nível de confiança: auto/trusted/untrusted) | Campos da seção 4 |

## 13. Recomendações da Etapa 06 (memória)

1. **Aplicado (configuração, sem código)** em `~/jardes-stack/openjarvis-home/config.toml`:
   `agent.context_from_memory = false` e `memory.context_min_score = 0.01`. **Vale a partir do próximo
   `jardes-start.sh`.** Para reverter, apague essas linhas. Ao perguntar sobre dados gravados, use
   "segundo sua memória…" ou "consulte sua memória…".
2. **Manter `[memory] enabled = false`** (o extrator automático gerou fatos errados).
3. **Não usar a memória nativa como fonte oficial.** Ela serve para testes e como cache local. A
   memória do Jardis será própria (PostgreSQL + pgvector + vault Markdown), independente do motor (ADR-001).
4. **Não exige refatoração do OpenJarvis agora.** Melhorias na busca (stopwords PT, AND/frase,
   tokenizador sem stemmer inglês) mexeriam no Rust upstream. Fica registrado como alternativa, não executada.

## 14. Solução provisória: injeção automática de memória desligada (Etapa 07)

- `agent.context_from_memory = false` (aplicado e validado após o reinício da Etapa 07) é uma **solução provisória**
  para o motor OpenJarvis com o qwen3.5:2b, **não a solução definitiva do Jardis**.
- Validação pós-reinício (API :8710, dados fictícios, registro apagado depois): gravação pelo chat ✅ (1 registro conferido no
  banco); recuperação numa nova sessão com "segundo sua memória…" ✅ (R$ 33,00 correto); busca `/v1/memory/search` com o
  campo `source` ✅.
- **Requisito definitivo:** o Jardis deve consultar a memória **automaticamente**, sem depender de instruções do usuário.
  Isso será feito pela memória própria (fase 7 do ROADMAP): recuperação por entidade, com limiar de relevância, filtro por
  empresa e permissões, e contexto curto e autorizado entregue ao motor pela camada de adaptação (ADR-001).

## 15. Memória no Jarvis do Matheus (Etapa 07)

Resumo (detalhes em `JARVIS-MATHEUS.md` §8):
- Não há memória própria: a memória permanente são arquivos Markdown (`CLAUDE.md` + notas) que o **Claude Code** lê e
  edita sozinho, guiado por regras escritas no `CLAUDE.md` do vault. Curto prazo = sessão aberta do Claude Code.
- Sem índice, BM25, vetores, entidades, deduplicação, validade ou proveniência garantidos: tudo depende do modelo obedecer.
- Testes (vault fictício, qwen3.5:2b): consulta ✅, atualização de preço **com histórico na nota** ✅, recuperação em nova
  conversa ✅, persistência após reinício ✅, criação de entidade 🟠 (pasta inventada, índice duplicado, relação errada).
- No modo `leve` (padrão do projeto) o `CLAUDE.md` do vault não é carregado e o 2B não consultou o vault; no modo `completo`, sim.
- **O que aproveitar:** o padrão "o agente mantém o vault sozinho a partir de regras no `CLAUDE.md`", que atende ao requisito
  de o proprietário não precisar alimentar a memória manualmente e combina com o Obsidian como interface de leitura e correção.

## 16. Arquitetura de memória híbrida (preservada) e contribuições dos motores

| Tecnologia | Finalidade no Jardis | Contribuição observada |
|---|---|---|
| PostgreSQL | Fonte oficial de dados e conhecimentos estruturados (por empresa, com RLS) | Nenhum dos dois motores oferece; desenvolvimento próprio |
| Obsidian / Markdown | Organização, visualização e edição dos conhecimentos qualitativos | Jarvis do Matheus: agente escrevendo notas com frontmatter, `[[links]]` e histórico; OpenJarvis: conector de leitura de vault |
| pgvector | Busca semântica e memória vetorial | OpenJarvis tem backends `dense`/`hybrid` (não configurados) como referência |
| BM25 | Recuperação por relevância textual (ranking probabilístico) | OpenJarvis: BM25 em Rust, **excelente desempenho** (43 ms com 50 mil registros, Etapa 06). Manter, corrigindo PT-BR (stemmer, stopwords, AND/frase) |
| tsvector | Pesquisa textual **nativa do PostgreSQL** (`to_tsvector`/`ts_rank`, dicionário `portuguese`), quando conveniente | Não é BM25: o `ts_rank` não usa o mesmo modelo estatístico. Útil para filtros e buscas simples no próprio banco |
| Knowledge Graph | Relacionamentos entre entidades e conhecimentos | OpenJarvis `kg_*` funciona por código (Etapa 06) |
| SQLite | Recursos internos do OpenJarvis, quando necessário | Cache local do motor; nunca fonte oficial |

**Busca híbrida (planejada):** combinar BM25, vetores, identificação de entidades e relacionamentos, e ordenar
considerando relevância, entidade exata, idioma PT-BR, filtragem de palavras irrelevantes, contexto, empresa responsável,
permissões, origem, histórico, data de atualização, validade e confiabilidade. Não implementada nesta etapa.


## 17. Obsidian e aprendizado automático (Etapa 08)

Detalhes, evidências e instruções em `OBSIDIAN.md`. Resumo comprovado (dados fictícios, qwen3.5:2b local):

| Item | Resultado |
|---|---|
| Obsidian | 1.15.1 oficial, gratuito, escopo do usuário, sem plugins nem Sync/Publish |
| Vault | `C:\Users\Junior\Jardis-Vaults\Jardis` (NTFS): o Obsidian vê as escritas do WSL em ~4,6 s; no ext4 do WSL o Windows **não** recebe avisos de alteração |
| Conector nativo `obsidian` | Só leitura. Indexa `.md`/`.txt` em BM25 (29 notas em 1,1 s). Alterações e notas novas ✅; **remoções e renomeações ❌**; sem sincronização automática; a conexão se perde ao reiniciar; frontmatter sem filtro e sem listas em várias linhas; **links ignorados** |
| Consulta em nova conversa | ✅ (o agente usa `knowledge_search` sozinho, guiado pela persona), após sincronizar |
| Aprendizado (criar, atualizar sem duplicar, relacionar) | ❌/🟠: notas em pastas inventadas, nomes com `%20`, duplicatas (2 de 3 atualizações), frontmatter quebrado, 0 links criados, e-mail apagado pela máscara `[REDACTED:email]` ao reescrever o arquivo |
| Não misturar fornecedores | ✅ 4/4 |
| Isolamento entre empresas | Índice único ❌ (vazou negociação da Nooo e dado confidencial da Vincis); **executor por empresa** ✅ (índice e `allowed_dirs` da Netviu + pastas delegadas) |
| KG nativo | Funciona quando alimentado por código (27 entidades, 77 relações tipadas); não está ligado ao conector |

**Decisão registrada:** o modelo de linguagem **propõe** fatos e o código **escreve**. O caminho é extração estruturada,
validação, resolução de entidade e PostgreSQL, que é a fonte oficial. Markdown, BM25, pgvector, tsvector e o KG são
projeções derivadas, idempotentes e reconstruíveis. O desenho completo está em `OBSIDIAN.md` §9. A injeção automática de
memória desligada (`context_from_memory = false`) continua **provisória**: a recuperação automática por entidade e por
empresa é requisito da fase 7.

## 18. Persistência das conversas (Etapa 10)

- O histórico de conversas passou a ser gravado no **PostgreSQL do Jardis** (`conversas`, `mensagens`), fonte canônica, com
  `contexto_id` em cada linha e RLS (só o próprio usuário, só no contexto ativo). Inclui respostas com erro ou interrompidas.
- **Nada é aprendido automaticamente** nesta etapa: o modelo não grava fatos, não escreve no Obsidian e não tem ferramentas de memória.
  O executor do OpenJarvis do Jardis roda sem memória (`memory.db` vazio, conferido) e sem traces.
- O "contexto da conversa" é o histórico da própria conversa (até 20 mensagens / 12 mil caracteres), entregue pelo Jardis a cada pedido.
- Preservado para a próxima etapa: PostgreSQL canônico → projeção Markdown/Obsidian **por empresa**, BM25 + tsvector + pgvector
  (a extensão já existe na imagem do banco, ainda não habilitada), grafo de conhecimento e SQLite do OpenJarvis só como auxiliar.
  O vault de demonstração não é usado como memória de empresas.

## 19. Memória oficial, aprendizado e recuperação (Etapa 11, 2026-12-03)

**Estado: implementado e testado com dados fictícios; aguarda o teste manual do proprietário.**

### 19.1 Responsabilidades (sem duplicar a fonte da verdade)

| Componente | Papel | Estado |
|---|---|---|
| PostgreSQL (`entidades`, `entidade_apelidos`, `fatos`, `relacoes`, `conflitos_conhecimento`, `alteracoes_conhecimento`) | **Fonte oficial** do conhecimento, com histórico, proveniência, RLS por contexto | Testado |
| Obsidian (vault integrado do proprietário) | Visualização, navegação, grafo e **correção humana** (projeção + sincronização bidirecional) | Testado (vault temporário e vault real sem dados) |
| BM25 (Okapi, PT-BR) | Recuperação lexical; índice invertido próprio (`indice_termos`), calculado no PostgreSQL | Testado |
| tsvector (`portuguese`) + GIN | Busca textual complementar dentro do PostgreSQL | Testado |
| pgvector (`documentos_busca.embedding vector(768)`) | Recuperação semântica | **Fundação pronta, desligada**: exige um modelo de embeddings (ver 19.6) |
| Grafo de conhecimento (`relacoes`) | Relações explícitas (fornece, contato de, fornecedor de…) e filtro de contaminação | Testado |
| SQLite | Só uso interno do OpenJarvis (inalterado) | — |

Não houve Neo4j nem infraestrutura nova: tudo roda no PostgreSQL existente (extensão `vector` 0.8.6, já presente na imagem pgvector/pg17).

### 19.2 Aprendizado controlado (o modelo propõe; o código decide)

Fluxo a cada mensagem (`src/features/conhecimento/lib/aprendizado.ts`), **sem precisar de "memorize isso"**:

1. Portas determinísticas (sem chamar o modelo): permissão `conhecimento:registrar`, credenciais (`contemCredencial` → nada é gravado),
   pergunta direta, sinais comerciais (`temSinaisDeConhecimento`), hipótese ("acho", "talvez" → não grava).
2. Classificação da certeza: proprietário/usuário, terceiro ("o fornecedor disse…"), não confirmado.
3. **Proposta** pelo `qwen3.5:2b` com saída estruturada (JSON Schema plano e específico do domínio; chamada direta ao Ollama local,
   porque o servidor do OpenJarvis não repassa `response_format`). O vocativo "Jardis, …" é removido antes.
4. **Validação** (`validar.ts`): todo nome e todo número precisam estar **ancorados no texto** (números por extenso incluídos);
   "Jardis" e nomes das empresas do ecossistema nunca viram fornecedor; preço exige produto; contatos extraídos por regra.
5. Contexto: menção explícita → entidade já existente → regra de domínio (fornecedores e compras → **Nooo**) → senão, pergunta.
6. Resolução de entidade (`resolver.ts`): chave exata → apelido → nome parcial distintivo; empate desfeito pelo produto; ambíguo → pergunta.
7. Fatos com histórico (`registrar.ts`): criado / inalterado / atualizado (o anterior recebe `valido_ate` e `substituido_por`) /
   **conflito** (valor anterior declarado diferente do registrado, fonte mais fraca que a atual, ou valor revisado pelo proprietário).
   Repetir o valor de um conflito aberto, pelo proprietário, resolve o conflito.
8. Relações (fornecedor → produto), log de alterações (outbox para o Obsidian) e reindexação.

A resposta de um registro é **determinística** ("Registrei na Nooo: …", "Atualizei…", "Não alterei… Qual é o valor correto?") e não depende do modelo.

### 19.3 Recuperação automática (`recuperar.ts`)

Menções exatas (n-gramas de nomes e apelidos) e SKU/GTIN → BM25 + tsvector (+ pgvector, se ligado) → fusão RRF **só para ordenar**
(empate desfeito pelo BM25) → limiar relativo (35% do melhor BM25 **desta** consulta; a pontuação BM25 não é probabilidade) →
com entidade citada, só entram vizinhos no grafo (sem contaminação) → consulta por tipo ("quais fornecedores…") → continuidade
("e o prazo dela?") **apenas** quando há marca de continuação (`ehContinuacao`). Bloco curto (≤ 2400 caracteres) com fatos atuais,
valor anterior, confirmação, possível desatualização e anotações do proprietário. Assunto alheio → nada é injetado.

O conhecimento do turno segue **junto da mensagem atual** (só no envio ao modelo); o prompt de sistema é fixo por conversa, para
o Ollama reaproveitar o cache do prefixo. Em perguntas de listagem/comparação por texto, o Jardis mostra os registros antes da
resposta do modelo (determinístico: o 2B às vezes ignora dados fornecidos — comprovado no e2e).

### 19.4 Distinções de confiabilidade

`fornecido_proprietario`, `fornecido_usuario`, `verificado`, `terceiro`, `nao_confirmado`, `inferencia`, `hipotese` (enum
`confirmacao_conhecimento`), mais "possivelmente desatualizado" por atributo (`desatualizaEmDias`). Hipóteses não são gravadas.

### 19.5 Contrato para agentes futuros (`servico-conhecimento.ts`)

`consultarComoAgente` / `proporComoAgente`: a memória pertence ao Jardis e ao contexto, não ao agente. Capacidades do agente =
interseção com as permissões do usuário responsável (nunca mais). O agente lê o próprio contexto de atuação e, nas empresas
atendidas, **somente os tipos dos escopos delegados** (`delegacoes.escopos`, ex.: `catalogo:ler` → produtos, sem fornecedores nem
preços de compra). Propostas de agente entram com origem `agente` e a confirmação informada (ex.: `terceiro`).

### 19.6 Busca semântica (pgvector): requisitos antes de qualquer download

- Modelo sugerido: `nomic-embed-text` (Ollama, ~274 MB, 768 dimensões, roda na GPU/CPU local, sem custo). **Não baixado** (regra 10).
- Para ligar: autorização → `ollama pull nomic-embed-text` (no Ollama do Jardis) → `JARDIS_MODELO_EMBEDDINGS=nomic-embed-text` →
  `npm run conhecimento -- reindexar`. O caminho SQL do pgvector já é testado com um gerador determinístico (sem modelo).

### 19.7 Limitações conhecidas (honestas)

- O `qwen3.5:2b` às vezes reformula mal o que recebeu (ex.: misturar valor atual e anterior); por isso valores críticos aparecem
  em textos determinísticos e o rótulo do valor anterior é explícito. Respostas livres do modelo continuam sujeitas a erro.
- Extração: ~3–4 s por mensagem com dados comerciais (só quando há sinais); mensagens comuns não chamam o extrator.
- Atributos cobertos nesta etapa: preço, preço de venda, pedido mínimo, prazo, disponibilidade, condição de pagamento, telefone,
  e-mail, SKU, GTIN e observação. Cotações/negociações/compras têm tipos e estrutura, mas o fluxo é da Etapa 12.
- O modelo continua vendo o **histórico da própria conversa**; "sem contaminação" se refere ao que a memória injeta.
