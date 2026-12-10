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

- Modelo sugerido (revisto em §20.3): `granite-embedding:278m` multilíngue (Apache 2.0, 768 dimensões); o `nomic-embed-text` é fraco em PT-BR. **Nenhum baixado** (regra 10).
- Para ligar: autorização → `ollama pull nomic-embed-text` (no Ollama do Jardis) → `JARDIS_MODELO_EMBEDDINGS=nomic-embed-text` →
  `npm run conhecimento -- reindexar`. O caminho SQL do pgvector já é testado com um gerador determinístico (sem modelo).

### 19.7 Limitações conhecidas (honestas)

- O `qwen3.5:2b` às vezes reformula mal o que recebeu (ex.: misturar valor atual e anterior); por isso valores críticos aparecem
  em textos determinísticos e o rótulo do valor anterior é explícito. Respostas livres do modelo continuam sujeitas a erro.
- Extração: ~3–4 s por mensagem com dados comerciais (só quando há sinais); mensagens comuns não chamam o extrator.
- Atributos cobertos nesta etapa: preço, preço de venda, pedido mínimo, prazo, disponibilidade, condição de pagamento, telefone,
  e-mail, SKU, GTIN e observação. Cotações/negociações/compras têm tipos e estrutura, mas o fluxo é da Etapa 12.
- O modelo continua vendo o **histórico da própria conversa**; "sem contaminação" se refere ao que a memória injeta.

## 20. Correções finais da Etapa 11 (após o teste manual do proprietário, 2026-12-03)

### 20.1 Causas comprovadas (banco, auditoria e mensagens do teste manual)

- **"Atualizei na Nooo" em consultas:** nenhuma consulta gravou nada (`alteracoes_conhecimento` só tem os dois registros
  legítimos e a correção feita no Obsidian; as consultas têm `naoAvaliado = pergunta`). A frase foi **escrita pelo modelo**, que
  imitava as confirmações determinísticas de registro presentes no histórico enviado a ele; a resposta errada também entrou no
  histórico e reforçou o padrão.
- **"Campanha solicitada":** o bloco "Organização da solicitação: marketing → Netviu" fazia uma pergunta parecer um pedido.
- **"Prazo… a partir de 03/12/2026":** o bloco de conhecimento marcava cada valor com "(desde dd/mm/aaaa)" (data de registro), e o
  modelo a tratou como início do prazo.
- **Lentidão do aprendizado:** o extrator chamava o Ollama com `num_ctx` padrão (4096) e o motor de conversa (OpenJarvis) com
  16384; a cada troca o Ollama **recarregava o modelo** (5,5–7,6 s medidos) — no aprendizado e de novo na consulta seguinte.
- **Defeito latente:** `normalizar()` remove o "$", então "R$" nunca contava como sinal comercial (só passavam mensagens com
  palavras como "preço" ou "fornece").
- **Regra de domínio:** fornecedor de outra empresa citada explicitamente (ex.: Vincis) ia para a Nooo.

### 20.2 Correções

- **Intenção determinística por frase** (`analisarIntencao` em `interpretar.ts`): consulta, registro, atualização, correção,
  planejamento, execução, autorização, hipótese ou conversa. **Só frases de registro/atualização/correção chegam ao extrator**; as
  demais nunca gravam (nem com preços). Mensagem mista ("baixou para R$ 88. Qual o mais barato?") aprende só a frase declarativa.
  A intenção é gravada nos metadados da mensagem e da auditoria (`conhecimento.intencao`).
- **Histórico higienizado** (`higiene-resposta.ts`): confirmações do código e listagens "Pelos registros do Jardis" saem do
  histórico enviado ao modelo (o gravado e mostrado não muda). **Proteção na saída:** resposta do modelo que começa com
  "Registrei/Atualizei/Solicitei/Enviei…" tem essa frase descartada (decisão na 1ª palavra, sem atrasar a voz).
- **Prompt:** respostas naturais e diretas; o modelo nunca diz que registrou, solicitou ou executou; perguntar quem faria algo não
  é pedido; não inventar cargos/agentes; prazo é duração após o pedido. Bloco por intenção ("CONSULTA: nada foi registrado,
  alterado, solicitado ou executado") e responsáveis em frase afirmativa ("A Netviu é a empresa responsável por marketing da Nooo").
- **Execução/autorização:** resposta inteira do código quando a mensagem só pede ação ("Ainda não executo ações… Nada foi
  feito. Quando estiver habilitado, isso ficará com a Nooo (fornecedores e produtos).") — o modelo pequeno chegou a escrever
  "foi registrado no Jardis: solicitei um desconto". Em mensagem mista, o aviso vem antes e a saída do modelo é filtrada frase a
  frase (frases com alegação de ação são descartadas).
- **Quem é responsável:** pergunta do tipo "qual empresa criaria a campanha?" recebe a frase do ecossistema escrita pelo código
  ao final ("A Netviu é a responsável pelo marketing da Nooo."); o modelo responde só ao restante e frases dele sobre
  responsáveis são descartadas (o 2B trocava a Netviu pela Vincis ou pela Nooo).
- **Datas:** o bloco só mostra "registrado no Jardis em dd/mm/aaaa" e o valor anterior quando a pergunta trata de histórico/datas;
  prazos aparecem como "5 dias úteis após o pedido". Não há vigência de preço registrada: o Jardis não a presume.
- **Empresa explícita primeiro** (`contextoExplicito`): uma empresa citada recebe o fornecedor (a Vincis ou o pessoal também têm
  fornecedores), salvo quando aparece como prestadora de outro serviço ("campanha da Netviu"); várias citadas → a responsável
  por compras entre elas ou pergunta. Sem citação, vale a entidade existente ou a regra de domínio, com aviso
  "Coloquei na Nooo por ser a empresa de compras; se for de outra empresa, é só dizer." O grafo não ganhou relações novas.
- **Desempenho:** extrator com o mesmo `num_ctx` do motor (`JARVIS_NUM_CTX`, padrão 16384) — sem recarga do modelo.

### 20.3 Busca semântica: reavaliação (nenhum modelo baixado)

| Modelo (Ollama) | PT-BR | Licença | Disco (f16) | Dimensões | Observação |
|---|---|---|---|---|---|
| `nomic-embed-text` v1.5 | fraco (treino essencialmente em inglês) | Apache 2.0 | ~274 MB | 768 | recomendação anterior, **não é a melhor para PT-BR** |
| `granite-embedding:278m` (multilíngue, IBM) | bom (português entre os idiomas oficiais) | Apache 2.0 (uso comercial) | ~563 MB (q8 ~300 MB) | 768 | **recomendado**: mesma dimensão da coluna atual (sem migração); 512 tokens por texto |
| `bge-m3` (BAAI) | muito bom (100+ idiomas) | MIT (fonte secundária) | ~1,2 GB | 1024 | melhor qualidade, mas exige migração da coluna e mais memória |

Impacto: a GPU (6 GB) já usa ~4,3–5,2 GB com o `qwen3.5:2b` (16k) e a voz. Um modelo de embeddings na GPU pode **expulsar o
modelo de conversa** (recarga de 5–8 s). Recomenda-se rodar os embeddings **na CPU** (`num_gpu: 0`): textos curtos, ~0,1–0,4 s por
consulta estimados, ~0,6–1 GB de RAM. Ganho esperado: sinônimos e paráfrases ("correia" × "corrente", "frete" × "entrega") que o
BM25 não pega; o BM25/tsvector continuam como base. Para ligar (só com autorização): `ollama pull granite-embedding:278m`, ajustar
o gerador para CPU, `JARDIS_MODELO_EMBEDDINGS=granite-embedding:278m` e `npm run conhecimento -- reindexar`.

### 20.4 Limitações restantes

- O `qwen3.5:2b` ainda erra em respostas livres (ex.: conta de desconto errada numa hipótese, detalhes inventados como "em
  estoque"). Os dados comerciais registrados vêm do código; as frases do modelo não são garantidas.
- A classificação de intenção é por regras: frases muito indiretas podem cair em "conversa" (não grava nada — falha segura).
- Mensagens já gravadas com a frase errada continuam no histórico visível da conversa antiga (o modelo não as vê mais).

## 21. Repetição, histórico comercial, duplicidade e preparação híbrida (2026-12-04)

### 21.1 Causa comprovada da repetição

A causa foi encontrada no banco: conversa `408c68bf`, mensagens das 18:35 e 19:08.

- A pergunta "Jardis, qual é o preço atual do kit…?" recebeu, palavra por palavra, a resposta dada antes a "…preço atual… **e qual
  empresa seria responsável por criar uma campanha de marketing**". A resposta repetida incluía até a frase "A Netviu é a responsável
  pelo marketing da Nooo".
- Essa frase era do código na primeira resposta. Na segunda, a interpretação não envolvia marketing, então o código não a acrescentou.
  **O modelo copiou a mensagem anterior inteira.**
- O conhecimento recuperado e a intenção ("consulta") estavam certos. **Não há cache de respostas nem reaproveitamento de mensagens.**
- **Causa:** todo o histórico (até 20 mensagens) ia ao modelo em toda pergunta. Diante de uma pergunta quase igual a uma anterior,
  o 2B devolvia a resposta anterior.
- **Correção:**
  - **Histórico seletivo** (`dependeDoHistorico` + `selecionarHistorico`): a pergunta autônoma vai sozinha, e o histórico só vai
    quando a mensagem se refere a ele.
  - Regra no prompt: "responda à mensagem atual; não fale de assuntos, empresas ou limitações não mencionados".
  - Os metadados registram `historicoEnviado`.

### 21.2 Histórico comercial completo pelo código

- **No PostgreSQL**, os quatro valores estão íntegros: R$ 85 (conversa) → R$ 92 (conversa) → R$ 98 (Obsidian) → R$ 95 (conversa, atual).
  A nota do Obsidian também lista todos no "## Histórico".
- **O defeito estava na entrega:** o bloco enviado ao modelo trazia só o valor atual e o imediatamente anterior, e o modelo ainda
  disse que "ambos estão disponíveis".
- **Agora** (`historico.ts`):
  - **Quando aciona:** uma consulta que pede valores anteriores ("anteriores", "histórico", "mudou", "era", "variou"…).
  - **Busca:** todas as versões dos atributos citados (preço, prazo, pedido mínimo, disponibilidade, pagamento; se nenhum for
    citado, todos os comerciais) **das entidades citadas**.
  - **Formato:** para cada valor, a data de registro e a origem (conversa, correção no Obsidian, agente…). O valor atual vem
    destacado; os anteriores aparecem como "substituído em", com o aviso "não são condições disponíveis hoje" e "Vigência comercial: não informada".
  - **Quem responde:** se a pergunta é só isso, a resposta é inteira do código. Com outro assunto junto, o histórico é mostrado e o
    modelo responde ao restante. Por voz, sai uma frase curta ("antes R$ 85, R$ 92…; atual R$ 95").

### 21.3 Duplicidade

- O mesmo fato (preço do produto no fornecedor) aparecia no bloco do fornecedor e no do produto.
- Agora cada fato aparece **uma vez**. Quando o produto também está na lista, a condição fica no bloco do produto, e o fornecedor
  mostra "Fornece: X (condições no bloco do produto)".
- As relações no PostgreSQL e no grafo não mudaram.

### 21.4 Extrator e empresas citadas

- O 2B devolvia `[]` para "A Papelaria Aurora fornece resmas… **para a Vincis** por R$ 28…" e extraía certo sem a menção.
- A empresa é decidida pelo código (`contextoExplicito`), então o extrator agora recebe a frase sem as menções às empresas
  (`semMencaoDeEmpresas`). A validação de ancoragem continua sobre o texto original.
- Frase de registro sem nada registrável: o código responde "Não registrei nada desta mensagem…". O modelo dizia "registrado com sucesso".

### 21.5 Aprendizado leve com as correções do proprietário (avaliado; não implementado)

- **O que é:** aprendizado por memória, **não** treinamento de pesos. Vale para qualquer modelo (Qwen ou OpenAI) porque fica no PostgreSQL.
- **Proposta para a próxima etapa** (com autorização):
  - **Tabela:** `orientacoes`, com tipo (preferência de comunicação, orientação duradoura, correção de comportamento, regra
    empresarial, procedimento), escopo (geral, empresa, agente), texto, origem, `ativa` e histórico.
  - **Criação:** só por frase **explícita do proprietário** ("de agora em diante…", "prefiro…", "não faça…"), identificada pela intenção.
  - **Confirmação:** o código confirma a criação, como nos fatos.
  - **Conflitos:** uma nova orientação contraditória vira pergunta ou substitui a anterior com histórico, nunca as duas ativas.
  - **Uso:** só as orientações **relevantes** ao assunto e ao escopo vão ao modelo (no máximo 3–5, curtas). Nunca a lista inteira.
  - **Proibido:** respostas do próprio modelo nunca viram orientação nem fato (mesma regra da memória).
  - **Edição:** projeção no Obsidian (`Jardis/Orientações.md`), para o proprietário revisar.

### 21.6 Embeddings: compatibilidade e troca de modelo

- Recomendação mantida: **Granite Embedding 278M multilíngue na CPU** (§20.3). Nada foi baixado.
- **Modelos diferentes produzem vetores incompatíveis, mesmo com a mesma dimensão.** Um vetor do `nomic-embed-text` (768) não é
  comparável a um do `granite-embedding` (768).
- Para trocar de modelo:
  1. Registrar o modelo e a versão de cada vetor (coluna ou metadado `modelo_embedding`).
  2. Reindexar de forma controlada (`npm run conhecimento -- reindexar`).
  3. Não misturar modelos numa mesma busca.
  4. Desligar a busca vetorial enquanto a reindexação não termina (BM25/tsvector seguem funcionando).
- A memória continua independente do modelo de linguagem. BM25, tsvector, pgvector, grafo, Obsidian e o SQLite interno do
  OpenJarvis são preservados.

## 22. Aprendizado empresarial generalizado e correções (2026-12-04, após a validação manual)

### 22.1 Causas comprovadas das falhas dos testes 4, 5 e 6

- **Teste 4** ("a contabilidade da Vincis custa R$ 350,00 por mês e o pagamento vence todo dia 15" → fornecedor "Contabilidade" na Nooo):
  - **Contrato só comercial:** o extrator (`extrator-ollama.ts`) só tinha campos de fornecimento (fornecedor, produto, preço…).
    Reexecutado com a mesma frase, o 2B devolveu `fornecedor:"contabilidade"`, `produto:"serviço mensal de contabilidade"`
    (rejeitado: não ancorado) e preço 350 (rejeitado: "preço sem produto identificado"). Sobrou só `condicao_pagamento`.
  - **Empresa:** `contextoExplicito` tratou a Vincis citada como "presta outro serviço" (contabilidade é domínio da Vincis) e
    devolveu `{}`; `aplicarFatosPropostos` então inferiu "fornecedor → Nooo" (`contextoInferido: true` na auditoria).
- **Teste 6** ("a Vincis cobra R$ 350,00 mensais… Comercial Oliveira… vencimento dia 15" → "Não registrei nada"):
  - o extrator devolveu `[]` (não havia campos de cliente nem de serviço);
  - `semMencaoDeEmpresas` transformava "Jardis, a Vincis cobra…" em "Jardis cobra…", apagando o sujeito.
- **Teste 5** (correção): a frase foi classificada como `correcao`, mas **não existia nenhum mecanismo de correção**
  (nem de relacionamento) e o extrator não devolveu nada.

### 22.2 Solução (mesmas estruturas oficiais; sem ERP/CRM)

`src/features/conhecimento/lib/aprendizado-geral.ts`, chamado por `aprenderDaMensagem` conforme a intenção de cada frase:

| Frase | Caminho | Quem decide |
|---|---|---|
| Correção | `aplicarCorrecoes` | código; alvo = entidades citadas pelo nome ou registradas na **última resposta** (`metadados.conhecimento.registro`) |
| Orientação duradoura | `aprenderOrientacao` | código, sem modelo: preferência/comportamento → Pessoal (`aprendizado`); regra/procedimento → empresa citada (`procedimento`) |
| Dados de serviço/valor recorrente | `aprenderServicos` | modelo propõe **nomes e valores** (`extrairServicos`); **papéis, empresa, periodicidade e vencimento são do código** |
| Dados de fornecimento | caminho comercial existente | sem mudança; se o contrato de fornecimento vier vazio, a proposta de serviços é lida como fornecedor/produto/preço, com a mesma validação |
| Afirmação sem estrutura | `aprenderConhecimentoGeral` | código: entidade `conhecimento` (assunto = sujeito da frase), fato `conteudo` com a frase do proprietário; atualiza o mesmo assunto com histórico |

- **Tipos novos:** `cliente` e `servico` (migração `0006`). Atributos novos: `valor`, `periodicidade`, `vencimento`, `natureza`,
  `orientacao`, `conteudo`, `categoria`. Relação nova: `contrata` (cliente → serviço). O vocabulário é aberto: o conhecimento geral
  cobre assuntos não previstos sem código novo (teste H: reunião de planejamento).
- **Papel da empresa pelos verbos** (`papelDaEmpresa`): "<Empresa> paga/contrata/assina/usa" → cliente (despesa); "<Empresa> cobra/
  recebe/presta/vende", "paga… à <Empresa>", "prestados pela <Empresa>" → prestadora (receita). "despesa"/"receita" explícitos
  prevalecem. O 2B trocava os papéis (ex.: Netviu como prestadora em "a Netviu paga…"); o código não depende disso.
- **Natureza:** sempre "valor contratado/previsto" (`receita prevista (valor contratado, a receber)` ou `despesa prevista…`). Nunca
  "pago" ou "recebido"; regra no prompt para o modelo não afirmar pagamento. Sem contraparte nem verbo claro → registra sem natureza e
  **pergunta**.
- **Empresa:** a citada tem prioridade, com o seu papel. Sem empresa citada, vale a da contraparte já conhecida (cenário C: "a
  mensalidade da Comercial Oliveira passou…"). Várias empresas sem papel claro → pergunta. Nada é enviado à Nooo por padrão fora do
  fornecimento de produtos.
- **`semMencaoDeEmpresas`** agora só remove menções com preposição ("para a Vincis"), nunca o sujeito.

### 22.3 Correções em linguagem natural

| Tipo | Exemplo | Efeito |
|---|---|---|
| Empresa errada | "Você registrou na empresa errada. Essa informação pertence à Netviu." | `invalidarEntidade` no registro errado (fatos encerrados, relações desativadas, entidade arquivada, auditoria `entidade_invalidada`), objetos criados pelo mesmo engano também; recriação na empresa certa com os mesmos fatos |
| Atualização/valor | "O vencimento correto é dia 25." | novo valor no fato atual do alvo, com histórico |
| Invalidação | "Essa informação não é mais válida." | encerra os fatos da última resposta (ficam no histórico) |
| Natureza | "Não é despesa, é receita." | fato `natureza` corrigido |
| Sem valor novo | "Esse valor está incorreto." | pergunta qual é o valor certo; nada muda |
| Alvo ambíguo | vários registros possíveis | pergunta; nada muda |

Nada é apagado. As respostas do modelo nunca viram conhecimento: o alvo vem dos ids gravados pelo código.

### 22.4 Preferências e orientações duradouras

- `ORIENTACAO_RE` (intenção `orientacao`): "quando eu perguntar…", "de agora em diante", "a partir de agora", "nunca mais", "não
  repita/associe… novamente", "prefiro que", "é regra", "devem/precisam ser"… "Responda em tópicos." (só a tarefa atual) continua
  sendo conversa.
- Gravadas como fatos `orientacao` + `categoria` (memória do Jardis, não treinamento do modelo); orientação parecida (Jaccard ≥ 0,5)
  **atualiza** a existente.
- `preferencias.ts`: no máximo 3 preferências **relevantes à mensagem** (palavras em comum, sem as da forma "quando eu perguntar…")
  vão ao prompt. Teste G: depois da preferência, "Qual é o preço do kit…?" em outra conversa respondeu só o preço.

### 22.5 Registro incorreto real (Teste 4)

- Entidade `00e8128a-f37c-4fe6-a8ee-9f92c6c792b6` (fornecedor "Contabilidade", Nooo), fato `b0db672c…` (`condicao_pagamento`),
  origem: conversa `1900cd9a…` às 20:18:53 de 2026-12-04, `contextoInferido: true`. Nenhuma relação.
- Backup antes da correção: `~/jardes-stack/backups/etapa11-antes-invalidar-contabilidade-20261204-175145.dump`.
- Invalidada com `npm run conhecimento -- invalidar <id> <motivo>` (comando novo, auditado): fato encerrado, entidade arquivada,
  documento de busca removido, nota `Empresas/Nooo/Fornecedores/Contabilidade.md` removida pela projeção. A auditoria guarda
  criação, fato, encerramento e invalidação. Os dados da Distribuidora Horizonte ficaram intactos. A Comercial Oliveira **não**
  foi registrada no banco de desenvolvimento (só no `jardis_testes`, já limpo).

### 22.6 Limitações conhecidas

- O conhecimento geral guarda a frase inteira por assunto. Não decompõe a frase em atributos, nem relaciona assuntos entre si.
- A identificação do assunto é heurística (sujeito antes do verbo). Frases sem verbo reconhecido usam as 6 primeiras palavras.
- A relevância das preferências é por palavras em comum. Sinônimos sem palavra compartilhada não ativam a preferência.
- A correção de empresa precisa de um alvo (nome citado ou registro da última resposta); correções sobre conversas antigas sem nome
  geram pergunta.
- Com o 2B, perguntas amplas ainda podem trazer itens pouco relevantes (ex.: a reunião da Netviu numa pergunta sobre produtos da
  Nooo e campanha da Netviu).
- O limite de 20 pedidos por minuto (proteção existente) devolve erro, e a mensagem digitada não é restaurada no campo.

## 23. Conhecimento geral e pessoal (testes 10–12 da validação manual, 2026-12-06)

### 23.1 Causas comprovadas (metadados das mensagens, código e reprodução)

| Teste | Caminho real (metadados) | Causa |
|---|---|---|
| 10 — "todas as sextas-feiras, a Vincis realiza uma reunião interna…" | intenção `conversa`, `naoAvaliado: sem_sinais`, nada gravado | `ehDeclaracaoFactual` dependia de uma **lista fechada de verbos** (sem "realiza"), e a regra do sujeito inicial não aceitava frase iniciada por "todas as…". Na conversa livre, o 2B inventou data e hora |
| 11 — "o que você sabe sobre a rotina de reuniões internas da Vincis?" | intenção `consulta`, 0 resultados | **Consequência do teste 10:** nada tinha sido gravado. A recuperação não falhou |
| 12 — "todas as quartas-feiras eu estudo inteligência artificial…" | intenção `conversa`, `sem_sinais`, nada gravado | A declaração factual **exigia uma empresa do ecossistema**: a primeira pessoa nunca virava conhecimento. Além disso, o contexto Pessoal só era pesquisado quando a palavra "pessoal" era citada (`contextosAlvo`) |

- **Reprodução com o prompt real do Jardis** (versão anterior, intenção `conversa`, temperatura 0,5, 5 repetições):
  - **2B:** invenção (datas, horários, "prazo de entrega") em **4/5** no teste 10 e em 1/5 no teste 12;
  - **4B:** 0/5 nos dois testes;
  - **Prompt neutro:** nenhum dos dois inventou.
- **Conclusão:** a invenção vem da **combinação** de três fatores:
  1. a classificação errada, que mandou uma afirmação para a conversa livre;
  2. as regras comerciais do prompt presentes em toda conversa (o 2B repetia "prazo de entrega… a partir do momento");
  3. a fragilidade do 2B.
- **Banco do proprietário:** os testes 10–12 **não criaram nenhum registro**. Foi conferido por data: depois de 21:00 de
  2026-12-04 só existem os registros legítimos (Comercial Oliveira, procedimento e preferência).

### 23.2 Correções (gerais, sem regra por assunto, valem para qualquer modelo)

- **Declaração durável por critérios gramaticais** (`interpretar.ts`). A lista de verbos saiu. Uma afirmação (que não é pergunta,
  pedido ou hipótese) com uma **âncora** vira registro. Âncoras:
  - empresa do ecossistema;
  - primeira pessoa;
  - sujeito com artigo;
  - relato de conhecimento ("aprendi/descobri que…").
- **O que não vira registro:**
  - estado passageiro ("hoje", "estou", "vou"), a menos que haja marca de recorrência ("todo/toda/todas", "sempre", "cada"…);
  - vontade ("gostaria", "quero", "pretendo");
  - conversa social.
- **Obrigação × probabilidade:** "deve/precisa ser + particípio" é regra; "deve ser caro" e "acho que…" são hipótese.
- **Armazenamento** (`aprenderConhecimentoGeral`):
  - a frase do proprietário é guardada inteira (sem campos inventados): empresa citada → nela; primeira pessoa sem empresa →
    Pessoal; senão, pergunta;
  - o nome do assunto vem do sujeito, quando identificável, ou do resumo da frase, nunca de um recorte arbitrário;
  - a atualização encontra a nota pela semelhança ou pelo **assunto** contido nela; se houver mais de uma, pergunta;
  - a versão anterior fica no histórico, e o título gerado acompanha a versão atual (`renomearEntidade`, auditado).
- **Recuperação:** pergunta em primeira pessoa também pesquisa o contexto Pessoal (`contextosAlvo`).
- **Prompt:** regra geral de não acrescentar datas, horários, valores, prazos, durações ou obrigações a uma informação, nem
  transformar rotina em evento ou informação em tarefa. Fatos do proprietário só do conhecimento fornecido.
- **Confirmação:** continua escrita pelo código e só depois de gravar ("Registrei na Vincis: “…”", "Registrei no seu contexto pessoal: “…”").

## 24. Recuperação por pergunta genérica e conversa de propósito geral (testes 13 e 17, 2026-12-06)

### 24.1 Rastro e causas comprovadas (banco do proprietário, só leitura)

| Teste | Rastro (metadados) | Causa |
|---|---|---|
| 13 — "o que eu faço às quartas-feiras?" | intenção `consulta`; termos `faco`, `quartas-feira`; BM25 0, tsvector 0; nada enviado ao modelo; o 2B inventou "dia de descanso" | **Recuperação:** a nota existia e casava em `quartas-feira`, mas o filtro de texto livre (≥ 2 termos em comum, criado na etapa anterior) a descartou — `faco` (verbo genérico) contava como termo de conteúdo. O tsvector ignorava termos com hífen. **Instruções:** sem conhecimento, o bloco "nada encontrado" só falava de empresas, e o modelo tratou ausência como inexistência |
| 13.1 — pergunta específica | 4 termos em comum → recuperou | (confirma a causa acima) |
| 17 — "eu gostaria de aprender inglês" | intenção `conversa` (vontade não grava: correto); nenhum conhecimento | **Instruções:** o prompt fixo dizia "você NÃO tem ferramentas… NÃO executa ações", listava o ecossistema e as regras comerciais em toda conversa e terminava com "sem citar as empresas"; o 2B ecoou isso ("o ecossistema não inclui cursos…") |

- Classificação de intenção: correta nos dois. Validação da resposta: não se aplicava (nada a confirmar).
- **Gravações indevidas: nenhuma.** Na validação de 2026-12-06 foram criados só 3 fatos (testes 10, 12 e 14), todos legítimos; o teste 14 encerrou o fato anterior
  (`valido_ate` + `substituido_por`) e auditou `fato_atualizado` e `entidade_renomeada`.

### 24.2 Correções (gerais)

- **Termos de busca** (`termosDeBusca`): palavras compostas também contam pelas partes ("quartas-feiras" → "quarta", "feira"),
  no índice e na consulta; as chaves de identidade não mudam. Exige `npm run conhecimento -- reindexar` (só o índice).
- **Cobertura da pergunta** (`cobreAPergunta`): nota de texto livre entra com 2 termos em comum **ou** cobrindo metade dos termos
  de conteúdo da pergunta. Conjugações de verbos auxiliares/genéricos (ter, fazer, costumar, estar, ir) não são conteúdo.
- **Contextos pesquisados:** sem empresa citada, todos os autorizados, inclusive o pessoal (o português omite o sujeito:
  "Tenho algum hábito…?"). A separação continua pelo RLS e pela relevância.
- **Sem registro:** "não encontrei registro sobre isso — o que não significa que não exista"; nada de deduzir.
- **Pergunta sobre fato do próprio proprietário sem nenhum registro** (`perguntaSobreFatoDoProprietario`: pergunta em primeira
  pessoa que não seja "como…", conselho, opinião ou modal): a resposta é do **código**. Reprodução com o prompt real, 5 vezes:
  "Que esporte eu pratico às quintas?" teve invenção do 2B em **5/5** mesmo com a instrução (e em 3/5 com o aviso repetido no fim
  da mensagem). Pedidos de conselho ("Como eu faço para…") continuam com o modelo.
- **Lista das empresas fora do prompt fixo:** entra só no bloco empresarial. Com ela fixa, o 2B citava Netviu/Vincis em
  conversas gerais (inglês, podcast); sem ela, 0/5 nas mesmas mensagens.
- **Prompt de propósito geral:** parte fixa sem regras de negócio; as regras empresariais entram só em mensagem empresarial
  (`ARQUITETURA.md` §15).

### 24.3 Abrangência × precisão e busca semântica

- A recuperação continua **lexical** (BM25 + tsvector + menções exatas + grafo), com no máximo 5 entidades: nada de enviar a
  memória inteira.
- Limite conhecido: sinônimos sem palavra em comum ("meus treinos" × "eu corro") não são encontrados; o Jardis diz que não
  encontrou registro.
- **Busca semântica** é a solução para isso. O pgvector e a coluna `embedding` já existem (`embeddings.ts`, desligado). Exigiria um
  modelo multilíngue de embeddings no Ollama (ex.: da família `bge-m3`/`multilingual-e5`, a avaliar em licença, VRAM e
  qualidade em PT-BR), **só com autorização**. Recomendação: avaliar durante a Etapa 12, com dados reais de fornecedores, se a
  busca lexical se mostrar insuficiente.

### 24.4 Memória não é treinamento (melhoria contínua)

| Tipo | O que muda | Situação |
|---|---|---|
| **Aprendizado por memória** | Conhecimento pessoal e empresarial no PostgreSQL; os parâmetros do modelo não mudam | Em uso |
| **Melhoria de arquitetura** | Recuperação, classificação, contexto, validação, ferramentas e instruções | Contínua |
| **Melhoria do modelo** | Troca por outro modelo (configuração) | Avaliada (2B × 4B); 2B mantido |
| **Treinamento / fine-tuning** | Parâmetros do modelo | **Não autorizado** |

**Processo de melhoria contínua** (sem plataforma nova):
1. Uma falha relevante de uso real é identificada pela mensagem (data e frase).
2. O rastro vem dos **metadados já gravados** em cada resposta (intenção, contextos, diagnóstico da busca, entidades usadas,
   registros, modelo, tempos) e da auditoria (`alteracoes_conhecimento`, `registros_auditoria`).
3. A causa é classificada: intenção, recuperação, seleção de contexto, instruções, capacidade do modelo ou validação.
4. Reprodução com dados fictícios em `jardis_testes` e correção **geral**.
5. Teste de regressão: unidade (regra pura), integração (banco de testes) ou e2e (fluxo completo com o modelo).
6. Registro na documentação (como nesta seção).

## 25. Resultados de agentes e memória (Etapa 12.1, 2026-12-06)

- **Categorias:** resultado bruto (fica na tarefa, com origem, data e condição de cada informação) · informação externa verificada
  (`verificado_na_pagina`, com URL e trecho) · conhecimento consolidado (fato incorporado com confirmação `terceiro`) · informação
  confirmada pelo proprietário (`fornecido_proprietario`).
- **Nada é gravado automaticamente** pelo agente. "Guardar no conhecimento" é ação do usuário na página da tarefa; só dados
  verificados na página entram, pelo contrato `proporComoAgente` (origem `agente`, evidência = URL + data + trecho + id da tarefa).
- Fonte mais fraca nunca sobrescreve a do proprietário: vira conflito (teste de integração com e-mail divergente). Sem memória por
  agente nem cópia paralela: PostgreSQL → Obsidian, com histórico e auditoria existentes.
- Pedido de trabalho ("pesquise fornecedores de…") não é conhecimento: vira tarefa, sem passar pelo aprendizado.
- Correção residual da Etapa 11: "sem registro" determinístico também para fatos de empresa citada; a interpretação do ecossistema
  só prevalece em pergunta de responsabilidade (`perguntaDeResponsabilidade`). Ver `AGENTES.md` §13.


## 26. Núcleo compartilhado entre Home e Admin (consolidação da Etapa 12.1, 2026-12-06)

Ponto de partida: auditoria da equipe Codex (`docs/HOME-PUBLICA.md`, "Resultados da comparação"). A Home e o Admin
chamam o MESMO `POST /api/conversas/fluxo` → `prepararTurno` → `prepararConhecimento` → motor (Qwen 3.5 2B) com o mesmo
prompt; a diferença de interface é só de apresentação. Não há uma personalidade por interface.

### 26.1 Causas comprovadas (reproduzidas com dados fictícios no `jardis_testes`)

| Sintoma relatado | Causa comprovada | Classe |
|---|---|---|
| Home mostrou o fornecedor; o chat do Admin disse que não havia registros | No teste do Codex, "Mostre meus fornecedores." na Home é um ATALHO para o painel estruturado (`consultarPainel` → `listarFornecedores`), sem passar pelo chat; só o Admin passou pelo núcleo. No núcleo, a recuperação ENCONTRAVA o fornecedor ("consulta por tipo"), mas `ehListagem` não reconhecia o imperativo "mostre": os registros não eram exibidos pelo código antes do modelo, e o 2B, mesmo recebendo o fornecedor, respondeu que não havia registros | intenção + validação (não era permissão nem recuperação) |
| "Você consegue pesquisar informações atualizadas?" → aviso de compras e campanhas | `intencaoDaFrase` classificava "você consegue + pesquisar" como EXECUÇÃO e o código respondia com `AVISO_EXECUCAO`, cujo texto estava desatualizado desde a Etapa 12.1 ("virá com os agentes das próximas etapas") | intenção + instruções |
| "Quais agentes você tem?" → "não tenho acesso a informações externas" | Nenhuma fonte oficial de capacidades: o modelo respondia pelo próprio conhecimento, e o prompt fixo dizia "você não tem ferramentas" | instruções |
| Aviso de ausência de memória em perguntas gerais | Toda CONSULTA ("por que o céu é azul?") recebia o bloco "nada encontrado no conhecimento" e a orientação "em uma ou duas frases" | contexto |
| Enquadramento empresarial (ideia de negócio, e-mail para cliente) | Uma palavra de domínio ("vender", "cliente") tornava a mensagem empresarial: regras de negócio, "nada encontrado" e "a Nooo é a responsável por vendas" (interpretação do ecossistema) entravam no prompt; o 2B passou a inventar prazos ("5 dias úteis", exemplo das regras) e a puxar a Nooo. Hipóteses pessoais também eram empresariais | contexto |
| "Me dá um exemplo simples." → exemplo de reunião em vez de API | `dependeDoHistorico` só considerava mensagens de até 4 palavras: o histórico não foi enviado | contexto |
| "Faça uma tabela…", "Me ajude a escrever um e-mail…", "Escreva um convite…" | "faça/crie" eram sempre execução; pedidos de redação caíam em REGISTRO — "Escreva um convite para o aniversário do meu filho." era **gravado** como conhecimento pessoal (bug anterior, encontrado pelo teste inédito) | intenção |
| Explicação imprecisa sobre a cor do céu; Santos Dumont "francês" | Limitação do modelo 2B (conhecimento factual), confirmada com o prompt corrigido | modelo |

### 26.2 Correções (gerais, no núcleo; nenhuma regra por frase de teste)

- **Capacidades pelo código** (`src/features/agentes/lib/capacidades.ts` + `capacidades-texto.ts`): pergunta sobre o que o
  Jardis consegue fazer (meta-pergunta, ou "você/Jardis" + verbo de capacidade + recurso do sistema) é respondida pelo
  registro de agentes, pelo estado na tabela `agentes`, pelo executor e pelas permissões do usuário no contexto responsável.
  Situações: disponível / existe sem permissão / temporariamente indisponível / acionado por colaboração; ações externas
  como futuras (com aprovação específica); pesquisa geral e leitura de arquivos como inexistentes. Não cria tarefa e não vai
  ao modelo. "Você pode levantar fornecedores de X?" (pedido educado com agente reconhecido) continua criando a tarefa.
- **`AVISO_EXECUCAO` atualizado** e linha do prompt sobre ferramentas reescrita (agentes existem; na conversa o modelo não
  acessa a internet nem executa).
- **Listagem**: imperativos de exibição (`mostre`, `exiba`, `relacione`) e consulta por TIPO mostram os registros pelo código.
- **Contexto seletivo**: orientação de consulta e "nada encontrado" só quando a mensagem pede registros (consulta de domínio
  que não seja conselho/opinião — `pedeConselhoOuOpiniao` —, fato do proprietário ou de empresa citada). Regras de negócio
  só com consulta de domínio empresarial, conhecimento de EMPRESA recuperado (registro pessoal não conta), empresa citada,
  pedido de ação ou hipótese empresarial. A interpretação do ecossistema só com empresa citada, pergunta de
  responsabilidade ou pedido de ação/planejamento. O contexto ativo de empresa, sozinho, não traz as regras.
- **Intenção**: pedido de conteúdo (verbo de produção + artefato de texto; verbos de redação pura; "me ajude a…") é conversa;
  vem depois do planejamento ("monte um plano para negociar…" segue planejamento) e nunca grava. "Envie", "crie a campanha",
  "faça o pedido" seguem execução.
- **Histórico**: pedidos de elaboração sem assunto próprio ("pode dar outro exemplo?", "explique melhor", "resuma") enviam o
  histórico.
- **Consulta por tipo com qualificador** (`qualificadorSemRegistro`, `recuperar.ts`): "o fornecedor DE EMBALAGENS da Nooo",
  sem nenhum registro que corresponda ao qualificador, não lista todos os fornecedores (o e2e mostrou o 2B atribuindo o prazo
  da Distribuidora ao fornecedor de embalagens quando já havia um fornecedor registrado); fica a resposta de ausência do
  código. A listagem por tipo pelo código só ocorre quando TODOS os registros vieram da consulta por tipo (com entidade
  citada, como "o preço do kit da Distribuidora", segue a resposta normal e a preferência de resposta curta).
- Meta-pergunta "o que você sabe/consegue/faz" só é capacidade quando a frase termina nela ("o que você sabe **sobre** a
  rotina da Vincis?" é consulta à memória — causa encontrada no e2e).
- Vocabulário comercial: "entrega" e "frete" entram no domínio de compras ("quanto custa" não: é ambíguo com conhecimento geral).

### 26.3 Comparação das instruções com o mesmo Qwen 2B (`scripts/diagnostico/comparar-respostas.ts`)

Mesmo roteiro (31 mensagens, com perguntas subsequentes, registro e consultas), mesmo banco de testes, mesmo modelo e
parâmetros. O script troca só as instruções fixas (`JARDIS_DIAG_SISTEMA`), mantendo o restante do turno.

| Versão | Instruções | Resultado |
|---|---|---|
| A (anterior) | estilo conciso ("sem títulos, negrito ou listas quando forem poucas informações") | respostas de ~2 s, corretas nas subsequentes após as correções de código |
| B | personalidade + "no tamanho que o assunto pede; listas ou tabelas quando ajudarem" | respostas 2–4× mais longas (até 13 s), o modelo passou a recitar regras internas ("o sistema não possui registro…", "ecossistema autorizado") |
| **C (adotada)** | estilo de A + personalidade em uma linha + "tabela quando pedida" + agentes/sem ferramentas na conversa + "não fale do seu funcionamento" | concisa, sem regras recitadas, tabela quando pedida |

Exemplos reais (Qwen 3.5 2B, texto):

- "Você consegue pesquisar informações atualizadas?" — antes: *"Ainda não executo ações como negociar, comprar, enviar
  mensagens ou publicar campanhas; isso virá com os agentes das próximas etapas. Nada foi feito."* — depois (código):
  *"Sim, com um escopo definido: a pesquisa na internet do Jardis é feita pelo agente Pesquisa de Fornecedores… Pesquisa
  geral na internet (notícias, cotações do dia, outros assuntos) ainda não existe…"*.
- "O que é uma API?" → "Me dá um exemplo simples." — antes: *"imagine que você precisa organizar uma reunião de equipe…"* —
  depois: *"Um exemplo clássico e simples é a função de busca em uma biblioteca online… A API recebe essa solicitação…"*.
- "Pensei em vender capas de chuva para motoboys." (após "Quero conversar sobre uma ideia de negócio.") — antes (A, sem a
  correção de contexto): *"…linha de produtos específicos para o ecossistema, que seria a Nooo… a Nooo é a empresa
  responsável por vendas…"* — depois: *"Excelente iniciativa. O mercado de acessórios para motoboys é um nicho que ainda tem
  espaço…"* (sem empresas, sem regras).
- "Me ajude a escrever um e-mail para um cliente avisando sobre um atraso." — antes: inventava *"5 dias úteis"* e falava de
  registros — depois: modelo com espaços reservados para o motivo e o prazo, sem regras de negócio.
- "Mostre meus fornecedores." — depois: *"Pelos registros do Jardis: • [Nooo] Fornecedor: Distribuidora Horizonte
  Fictícia — Kits de transmissão para CG 160: Preço R$ 95,00"* (pelo código) e o modelo complementa.
- "Qual é o meu projeto pessoal?" (sem registro) — igual antes e depois: resposta do código "Não encontrei nenhum registro…".

Desempenho: as perguntas de capacidade passaram de ~1,7 s (modelo) a ~5 ms (código); o prompt de perguntas gerais ficou
menor (sem blocos empresariais). Limitações que permanecem no 2B: fatos históricos e científicos imprecisos, prolixidade
ocasional em pedidos abertos e variação de redação — não compensadas com regras específicas (regra 41).

## 27. Correções residuais da Etapa 12.1 (relatório do Codex, 2026-12-06)

Reproduzido pelo caminho real do núcleo (`scripts/diagnostico/reproduzir-turnos.ts`: contexto de empresa fictício com um
fornecedor, colaborador, mesmo Qwen 3.5 2B, banco `jardis_testes`, tudo removido ao final).

### 27.1 Contradição entre os registros e o complemento do modelo

- **Causa comprovada.** Em listagens, o código mostrava "Pelos registros do Jardis" e o modelo ainda gerava um complemento. O
  registro mostrado trazia "(sem dados comerciais registrados)" e o 2B, em 1 de 4 repetições, concluiu "não há dados sobre seus
  fornecedores… registrados neste sistema". Nada impedia o modelo de negar o que o código acabara de mostrar.
- **Correção geral (todos os tipos de entidade):**
  1. **Listagem pura** (só consulta, sem pedido de análise — `pedeAnalise`: comparar, recomendar, escolher, priorizar, superlativos
     "o mais/menos …", "vale a pena"…): a resposta inteira são os registros, pelo código; o modelo não é chamado
     (`metadados.conhecimento.listagem = "pura"`).
  2. **Listagem com análise** ("quais tenho e qual priorizar?", inclusive quando a intenção principal é planejamento): os
     registros saem primeiro pelo código e o modelo faz só a análise (`listagem = "com_analise"`).
  3. **Validação do complemento:** toda frase do modelo que nega de forma global a existência de registros de um tipo recuperado
     no turno ("não há registros de fornecedores", "nenhum cliente encontrado", "não tenho informações registradas") é
     descartada pelo filtro por frase (`negacaoDosRegistros` + `filtroDoTurno`, em `higiene-resposta.ts`). Lacunas específicas
     ("não há registro do prazo de entrega") continuam: são a resposta honesta. Negação de um tipo NÃO recuperado também
     continua (pode ser verdade).
  4. Um único ponto monta o filtro da saída (`filtroDoTurno`), usado pela rota (Home e Admin) e pelos diagnósticos.
- Fatos registrados × inferências: os registros vêm sempre do código; o que o modelo acrescenta é análise sobre eles.
- **Atribuição inventada por qualificador (encontrada pelo e2e com dados de outra suíte):** "Qual o prazo de entrega do
  fornecedor **de embalagens** da Nooo?" recuperava a Distribuidora Horizonte só por "prazo/entrega", e o 2B a apresentava como
  "o fornecedor de embalagens". Agora, havendo qualificador após a palavra do tipo (`qualificadoresDoTipo`: "fornecedor de X",
  "cliente de Y", "produto de Z"; nome de empresa não conta) e nenhuma menção exata, só entra o candidato que casa com o próprio
  qualificador; sem nenhum, a consulta por tipo também não lista todos. O teste de integração falha no código anterior e passa no novo.

### 27.2 Saudação citando a empresa do contexto ativo

- **Causa comprovada.** No modo contexto, o prompt FIXO trazia "Contexto ativo: empresa X". Em 3 de 4 saudações o 2B respondia
  "Como posso ajudar na **Loja X**?".
- **Correção:** a empresa ativa saiu do prompt fixo e passou ao bloco dinâmico (`descreverContextoAtivo`), que só entra em
  mensagem empresarial (o mesmo critério geral do §26: domínio empresarial, empresa citada, registro recuperado, pedido de
  ação). Os dados continuam restritos ao contexto pelo código e pelo RLS; a resposta não precisa citar a empresa para isso.
  Depois da correção: 8 de 8 saudações sem a empresa; a consulta empresarial no mesmo contexto continua recebendo a empresa.

### 27.3 Limite comprovado do Qwen 2B em conhecimento científico (sem respostas programadas)

Mesmo 2B, 6 amostras por combinação, classificação automática (espalhamento maior das ondas curtas = certa; absorção, difração,
refração, reflexão ou velocidade = erro):

| Pergunta | Prompt completo do Jardis | Sem a linha de estilo | Prompt mínimo (1 frase) |
|---|---|---|---|
| Por que o céu é azul? | 0 certas · 1 mista · 5 erradas | 0 · 2 · 4 | 1 · 4 · 1 |
| Por que o pôr do sol é avermelhado? | 1 · 0 · 5 | 0 · 0 · 6 | 0 · 1 · 5 |

Nas conversas casuais o prompt já não leva regras de negócio nem empresa (§26 e §27.2). Mesmo com o prompt mínimo e sem nenhuma
informação de negócio, o 2B continua impreciso (mistura "difração", "absorção", "velocidade"; ocasionalmente caracteres de outro
idioma). O prompt mínimo melhora parcialmente o céu azul (mais respostas mistas, porque responde mais longo e cita "Rayleigh"),
mas não o pôr do sol. **Conclusão: é limite do modelo, não do núcleo.** Não foram criadas respostas por assunto. Caminhos futuros,
só com autorização: modelo maior ou OpenAI pela política (ADR-002) e pesquisa geral na internet (capacidade futura, distinta do
agente Pesquisa de Fornecedores).

## 28. Validação manual de 2026-12-06: transcrição e afirmação falsa de memória (2026-12-10)

- "quatro anelcedores… empresa NO" (voz): nenhum registro indevido no PostgreSQL nem no Obsidian (conferido); o modelo
  afirmou falsamente ter os itens "na minha memória". Correções: dica de vocabulário contextual no Whisper (empresas
  autorizadas + termos comerciais; medido 63% → 99% dos termos-chave, sem trocas de palavras) e descarte da frase de afirmação
  de memória em turno empresarial sem registro gravado (`AFIRMACAO_DE_MEMORIA`).
- "Mostre meus fornecedores" → concursos: a mensagem de voz foi transcrita "mostre-me os seus vencedores"; a recuperação foi
  correta para o texto recebido. Mesma correção da transcrição; a listagem determinística foi mantida.
- Perguntas sobre qual IA responde são respondidas pelo código, pelo estado real dos provedores (`pergunta-provedor.ts`).
- Detalhes: `PESQUISA-E-PROVEDORES.md` §§9–11.

## 29. Experiência profissional dos agentes (2026-12-10)

Uma terceira categoria, separada do conhecimento empresarial e dos resultados temporários de pesquisa: a **experiência do agente**
(`experiencias_agentes`). Ela guarda correções do proprietário, procedimentos aprovados, estratégias úteis, falhas, conhecimento
comprovado e bons exemplos. Toda experiência nasce como proposta e só influencia o agente **depois de aprovada pelo proprietário**
(auditada, com a versão da ficha). Não há DELETE: experiências são rejeitadas ou arquivadas. Resultados de pesquisa continuam
sem virar fato permanente sozinhos (regra 44). Não há treinamento nem fine-tuning (regra 41). Detalhes: `FORMACAO-DE-AGENTES.md` §7.
