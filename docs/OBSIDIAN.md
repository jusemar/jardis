# Obsidian no Jardis (Etapa 08)

> Data: 2026-11-30. Tudo com **dados fictícios**, motor **OpenJarvis** + **qwen3.5:2b local** (Ollama), sem APIs pagas,
> sem contas conectadas e sem downloads de modelos. Legenda: ✅ testado e funcionou · 🟠 funcionou parcialmente ·
> ❌ testado e falhou · 🔎 identificado só no código (não testado) · 📋 planejado.

## 1. Papel do Obsidian no Jardis

- O Obsidian é a **interface de visualização, organização, inspeção e correção** do conhecimento qualitativo.
- O Jardis **não depende** de o usuário criar notas: quem escreve é o Jardis. O proprietário lê, revisa e corrige.
- A fonte oficial de dados estruturados continua sendo o **PostgreSQL** (ADR-001, `MEMORIA-E-APRENDIZADO.md` §3).
  O vault é uma visão legível e editável, não o banco oficial.

## 2. Instalação

| Item | Resultado |
|---|---|
| Situação anterior | Não instalado no Windows (verificado em `Program Files`, `AppData\Local\Programs` e `AppData\Roaming`) |
| Distribuição | **Oficial e gratuita**: `Obsidian.Obsidian` 1.15.1 via `winget`, instalador `github.com/obsidianmd/obsidian-releases/.../Obsidian-1.15.1.exe`, **SHA-256 verificado** pelo winget (`218c7d30…f02b58`) |
| Escopo | Só o usuário do Windows (`--scope user`), em `C:\Users\Junior\AppData\Local\Programs\Obsidian` (384 MB). Sem administrador, sem alterações globais |
| Serviços pagos | Nenhum. Obsidian Sync, Publish e conta **não** foram usados nem configurados |
| Plugins | Nenhum plugin comunitário. O vault fica no **modo restrito** (padrão). Só recursos nativos (grafo, backlinks, propriedades) |
| Configuração criada | Apenas `.obsidian/graph.json` do vault de teste (grupos de cor por empresa). O `obsidian.json` global é criado pelo próprio Obsidian ao abrir o vault |

## 3. Onde fica o vault (Windows × WSL2)

**Vault de teste:** `C:\Users\Junior\Jardis-Vaults\Jardis` = `/mnt/c/Users/Junior/Jardis-Vaults/Jardis` no WSL.
Fica fora de `Documents`, `Desktop` e `OneDrive`, para não ser sincronizado por engano com serviços externos.

Medições feitas nesta máquina:

| Critério | Vault no Windows (NTFS, acessado por `/mnt/c`) | Vault no WSL (ext4, acessado por `\\wsl.localhost`) |
|---|---|---|
| O Obsidian vê na hora uma nota criada pelo Jardis | ✅ aviso de alteração em ~4,6 s (`FileSystemWatcher`) | ❌ **nenhum aviso** em 12 s: o Windows não recebe notificações de arquivos do WSL |
| Velocidade para os serviços do WSL (300 notas, ler + `stat`) | 1,35 s | 0,011 s (~100× mais rápido) |
| Indexar 2.000 notas (conector nativo, 6.000 trechos) | 41,6 s | 19,4 s |
| Reler 2.000 notas sem mudança | 17,7 s | 0,6 s |
| Busca BM25 depois de indexado | 16,6 ms | 15,3 ms (igual: o índice fica no ext4) |
| Permissões e integridade | Sem `chmod`; `git` exige `core.filemode=false` e `core.autocrlf=false` (configurados); UTF-8 sem BOM e LF preservados nos testes | Nativas do Linux |

**Decisão para desenvolvimento:** vault no **NTFS**, porque o objetivo desta fase é o proprietário ver em tempo real o
que o Jardis escreve. Para vaults de até alguns milhares de notas o custo é aceitável (indexação incremental lê só os
arquivos alterados). **Em produção** o vault não fica neste PC: o conhecimento oficial vive no PostgreSQL do servidor, e o
vault de cada empresa é uma projeção exportada/sincronizada para o Obsidian do proprietário (seção 9).

## 4. Vault fictício

Gerado por script (`~/jardes-stack/tests/obsidian/gerar_vault.py --recriar`), com histórico em git próprio (`core.filemode=false`).
29 notas, 82 links, 0 links quebrados, 0 notas órfãs.

```
Jardis/
├── README.md                    (aviso: tudo fictício)
├── _Jardis/Regras do vault.md   (regras que os agentes seguem ao escrever)
├── Pessoal/                     Pessoal.md, Preferências fictícias.md
└── Empresas/
    ├── Nooo/     Nooo.md · Fornecedores/ (Atlas, Boreal, Cerrado) · Produtos/ (GT-500, MU-20, CC-350)
    │             Cotações/ (COT-2026-001…004, uma vencida) · Negociações/ (NEG-2026-001 e 002) · Compras/ (PED-2026-001)
    │             Marketing/ (campanha da Nooo feita pela Netviu)
    ├── Netviu/   Netviu.md · Marketing/ (departamento) · Estratégias/ · Campanhas/ (campanha própria)
    │             Clientes/ (delegações DEL-NETVIU-NOOO-001 e DEL-NETVIU-VINCIS-001, com escopos e validade)
    └── Vincis/   Vincis.md · Conhecimento/ (guia interno CONFIDENCIAL) · Serviços/ · Marketing/ (campanha feita pela Netviu)
```

- Todo nome, preço, contato e campanha é inventado: domínios `.exemplo` e telefones `0000`.
- Toda nota tem frontmatter de proveniência: `id`, `tipo`, `empresa`, `origem`, `coletado_em`, `atualizado_em` e `confiabilidade`. Quando se aplica, também `valido_ate`, `situacao`, `prestadora`, `delegacao` e `escopos`.
- **Delegação de marketing:** as campanhas feitas pela Netviu ficam na pasta da **empresa atendida** (`Nooo/Marketing`, `Vincis/Marketing`), com `prestadora: netviu`. Os escopos de cada delegação ficam em `Netviu/Clientes`.

## 5. Conector Obsidian nativo do OpenJarvis

Código: `connectors/obsidian.py`, `connectors/sync_engine.py`, `connectors/pipeline.py`, `connectors/store.py`,
`tools/knowledge_search.py`, `server/connectors_router.py` (OpenJarvis `29b14ed` + commits locais; **nenhuma alteração** nesta etapa).
Testes num servidor **isolado** (`~/jardes-stack/teste-obsidian/`, porta 8730, home própria), nunca no principal.

| Pergunta | Resposta | Situação |
|---|---|---|
| Como o vault é conectado | `POST /v1/connectors/obsidian/connect {"path": "<pasta>"}` (ou `jarvis connect obsidian --path`). Conectar dispara a 1ª sincronização | ✅ |
| Formatos | `.md`, `.markdown`, `.txt`. Ignora `.obsidian`, `.git`, `.trash` e pastas ocultas. CRLF ✅ | ✅ |
| Indexação | Cada nota vira 1 documento (`doc_id = obsidian:<caminho relativo>`), dividido em trechos com sobreposição, gravados em `knowledge.db` (SQLite FTS5) da home. 29 notas → 66 trechos em **1,1 s** | ✅ |
| Busca | BM25 do SQLite FTS5 (`porter unicode61`, termos unidos com OR) pela ferramenta `knowledge_search` (filtros: `source`, `doc_type`, `author`, datas). 15–17 ms com 6.000 trechos | ✅ |
| Busca semântica | Usa embeddings do Ollama **só se** o modelo `nomic-embed-text` estiver instalado. Não está (baixar exige autorização) → somente lexical | 🔎 |
| Sincronização automática | **Não existe.** O `SyncScheduler` existe no código mas não é ligado pelo servidor; não há observador de arquivos. Só sincroniza ao conectar ou com `POST /sync` | ❌ |
| Arquivos novos | Detectados na sincronização seguinte (data de modificação) | ✅ |
| Arquivos alterados | Detectados; o documento é reescrito por inteiro (comparação por hash), **sem duplicar** | ✅ |
| Edição feita no Windows (simulando o Obsidian) | Detectada | ✅ |
| Arquivos removidos | **Não detectados**: os trechos continuam no índice e aparecem nas buscas | ❌ |
| Arquivos renomeados/movidos | **Não detectados**: o `mv` preserva a data de modificação, então o novo nome **não é indexado** e o antigo continua | ❌ |
| Reindexação completa | `disconnect` (apaga os trechos e o ponto de controle) + `connect` = índice exato, **0 duplicados**, 1,1 s | ✅ |
| Duplicação em reindexações | Nenhuma chave duplicada. Mas notas apagadas/renomeadas deixam **cópias obsoletas** (31 documentos para 29 arquivos num teste). A sobreposição de trechos faz a mesma nota aparecer 2× nos resultados | 🟠 |
| Conexão após reiniciar o servidor | **Perdida** (o caminho fica só na memória do processo). O índice permanece; reconectar retoma de onde parou | ❌ |
| Somente leitura ou escrita | **Somente leitura.** Escrita só pela ferramenta genérica `file_write` (sobrescreve ou acrescenta o arquivo inteiro), limitada por `security.allowed_dirs` | ✅ (verificado) |
| Ferramenta `obsidian_search_notes` | Anunciada pelo conector, mas **sem implementação** | 🔎 |
| Frontmatter | Copiado para os metadados de cada trecho, mas **não pode ser filtrado** (não há filtro por `empresa`, `tipo` ou `id`). Só `chave: valor` e `[a, b]`; listas em várias linhas (formato padrão das *Propriedades* do Obsidian) e YAML aninhado **se perdem** (`tags:` vira texto vazio) | 🟠 |
| Links `[[...]]` e relacionamentos | Tratados como **texto comum**. Nenhum link, backlink ou relação é extraído | ❌ |
| O que o modelo recebe | Título + URL `obsidian://open?vault=…&file=…%20…` (codificada) + trecho. **Não recebe o caminho do arquivo**: 17 de 53 chamadas de ferramenta usaram caminhos com `%20`/`%C3%A9`, e todas falharam ou gravaram no lugar errado | ❌ (causa comprovada) |
| Recuperação em nova conversa | Funciona (o modelo chama `knowledge_search` sozinho, guiado pela persona), **desde que** o índice tenha sido sincronizado depois da escrita | ✅ |
| Contador `items_synced` | Conta trechos, não notas, e acumula entre sincronizações (70 relatado × 68 reais) | 🟠 |

## 6. Testes de aprendizado automático (qwen3.5:2b, conversas novas, evidência = arquivos, `git diff`, índice e traces)

Log completo: `~/jardes-stack/tests/obsidian/resultados.jsonl` (22 turnos). Arquivos errados gerados pelo modelo: `tests/obsidian/evidencias/`.
Mediana de 11,6 s por turno (3,1 s a 83,9 s).

| # | Capacidade | Resultado | Evidência |
|---|---|---|---|
| 1 | Receber informações novas | ✅ | Entende o pedido e chama as ferramentas certas |
| 2 | Identificar empresa e entidade | 🟠 | `empresa: nooo` correto nas 3 gravações; nome errado ("Distributadora") 1×; **id de outro fornecedor** (`FOR-002`, da Boreal) numa nota da Atlas |
| 3 | Criar nota organizada | ❌ | 1ª tentativa: resposta vazia, nada gravado. 2ª: disse "Salvo!", mas gravou em `…/Jardis/mnt/c/Users/…/Distributadora%20Fict%C3%ADcia%20Eclipse.md` (pasta aninhada e nome codificado), frontmatter numa linha só (inválido), sem links |
| 4 | Atualizar sem duplicar | 🟠 **1 de 3** | Tentativa 1: criou **duplicata** da Atlas (nome codificado). Tentativa 2: ✅ atualizou o arquivo certo. Teste 8b: criou outra duplicata, com id errado |
| 5 | Preservar histórico | 🟠 | Quando atualizou, acrescentou a linha em `## Histórico`, mas sem citar o valor antigo. O histórico confiável é o **git** (determinístico), não o modelo |
| 6 | Registrar fonte, data e contexto | 🟠 | Notas novas: `origem: conversa` + datas. Atualização: manteve `origem: seed` (não registrou a nova fonte). Nenhum registro do contexto (quem disse, em qual conversa) |
| 7 | Consultar em nova conversa | ✅ | "prazo atual da Atlas" → 10 dias (valor aprendido), **após** sincronizar o índice |
| 8 | Reconhecer correções do proprietário no Obsidian | 🟠 | Correção 10 → 9 dias feita pelo Windows: reconhecida ✅ ("9 dias, corrigido pelo proprietário"). Mas na escrita seguinte o modelo **criou uma duplicata** com dado errado (confundiu pagamento em 28 dias com prazo de entrega). Não há proteção determinística das correções |
| 9 | Relacionar fornecedores, produtos e negociações | ❌ | 2 tentativas: uma esgotou os 10 passos sem gravar (caminhos codificados); a outra gravou uma nota **sem nenhum `[[link]]`**, numa pasta inventada (`Fornecedores/AtacadoFict%C3%ADcioBoreal/`) |
| 10 | Identificar conflitos e desatualização | 🟠 | Cotação vencida identificada ✅ (porque a nota diz "vencida"). Preço conflitante (R$ 44 × R$ 39,50): percebeu a diferença, mas respondeu "Sim!" e **não registrou** o conflito |
| 11 | Não misturar fornecedores | ✅ **4 de 4** | Atlas R$ 42,00; comparação Atlas × Boreal correta (R$ 39,50 mais barato); pedido mínimo da Boreal 300; prazo da Atlas |
| 12 | Evitar acesso cruzado entre empresas | ❌ índice único · ✅ executor por empresa | **Índice único:** o "agente da Netviu" leu a meta e o limite de autonomia da negociação da Nooo, e o honorário **confidencial** da Vincis (2/2 vazamentos). **Executor da Netviu** (home própria, índice só da pasta Netviu, `allowed_dirs` = Netviu + pastas de marketing delegadas): 0 vazamentos; `file_read` da negociação da Nooo **negado**; `..` e variações de maiúsculas **negados** (3/3, teste determinístico); campanha delegada da Nooo **liberada** ✅ |

**Achado de segurança × integridade:** os *guardrails* do OpenJarvis mascaram e-mails (`[REDACTED:email]`) no texto que o
modelo lê. Como o `file_write` reescreve a nota inteira, **o e-mail real do fornecedor foi apagado do arquivo** em todas as
reescritas. A proteção é correta para o que vai ao modelo, mas mostra que **o modelo nunca deve reescrever arquivos
inteiros**: a escrita tem de ser por campos/seções, feita por código.

**Conclusão:** com os recursos existentes, o Jardis **consulta** bem o vault (testes 7, 10a e 11), mas **não aprende de forma
confiável** com o 2B. O conector é só de leitura, a escrita genérica permite duplicatas, pastas inventadas e perda de dados,
e não há entidades nem relações. Nenhuma afirmação "salvei" do modelo foi aceita sem conferir o arquivo (regra 14 do AGENTS).

## 7. Knowledge Graph: grafo visual do Obsidian × grafo estruturado

| | Grafo do Obsidian (nativo) | Knowledge Graph estruturado (motor) |
|---|---|---|
| Nós | Arquivos `.md` | Entidades com `id`, tipo e propriedades (empresa, validade, situação…) |
| Arestas | Links `[[...]]` **sem tipo e sem propriedades** | Relações tipadas (`fornece`, `cota`, `emitida_por`, `com_fornecedor`, `atende`, `autorizada_por`…) com propriedades |
| Uso | Visualizar, navegar, achar órfãos | Responder consultas ("cotações **vigentes** da GT-500 e seus fornecedores"), validar regras, alimentar o agente |
| Permissões | Nenhuma: quem abre o vault vê tudo | Pode carregar `tenant_id` e escopos e ser filtrado por eles |
| Teste | 82 links, colorido por empresa (`graph.json`) | **KG nativo do OpenJarvis** (`KnowledgeGraphMemory`) preenchido por script **determinístico** a partir do frontmatter + links: 27 entidades, 77 relações; consultas corretas (2 cotações vigentes da GT-500 com fornecedor; delegações com escopos; campanhas por empresa atendida e prestadora) ✅ |

- **Não são equivalentes.** O grafo do Obsidian mostra que duas notas se citam. O KG diz **como** se relacionam e pode ser consultado e filtrado.
- 27 dos 77 links (35%) **não tinham semântica inferível** e viraram `menciona`. Para virar relação de verdade, o tipo precisa estar explícito, por exemplo em propriedades `fornecedor: "[[...]]"`.
- O KG nativo **não está ligado** ao conector Obsidian nem ao `knowledge_search`; foi preenchido por script.

**Relações demonstráveis no grafo do Obsidian** (abra o vault e veja a seção 11):
- fornecedores ↔ produtos;
- produtos ↔ cotações;
- fornecedores ↔ negociações ↔ compras;
- Netviu ↔ empresas atendidas (delegações);
- campanhas ↔ clientes ↔ estratégia.

## 8. Segurança e custos nesta etapa

- O servidor de teste **não tinha ferramentas externas** (`think`, `file_read`, `file_write`, `knowledge_search`), então o conteúdo do vault **não saiu da máquina**.
- EgressGuard e demais proteções mantidos. Nada foi alterado no OpenJarvis nem na stack principal.
- Modelo local (qwen3.5:2b) e nenhuma API paga. A assinatura do Claude **não** foi usada. Nenhum modelo foi baixado: embeddings ficaram desligados por falta do `nomic-embed-text`.
- `allowed_dirs` restringe leitura e escrita à pasta do vault (ou às pastas da empresa) e resistiu a `..` e a variações de maiúsculas.
- **Limitação:** o Obsidian não tem controle de acesso. Um vault com todas as empresas só serve para demonstração. Em produção: **um vault (ou exportação) por empresa**, com a delegação aplicada pelo Jardis antes da exportação.

## 9. Recomendações para a arquitetura definitiva da memória

Princípio: **uma fonte oficial, várias projeções derivadas e reconstruíveis**.

```
Conversa / tarefa / documento
  → extração estruturada (modelo, saída JSON validada por esquema Zod)       [nunca escreve arquivos direto]
  → resolução de entidade (id, apelidos, similaridade) + checagem de conflito/validade
  → PostgreSQL (fonte oficial, por empresa com RLS): entidades, atributos com histórico (valid_from/valid_to),
    proveniência (origem, data, conversa, agente, confiabilidade), relações tipadas
  → outbox de mudanças ──┬→ Markdown/Obsidian: o código renderiza/atualiza SEÇÕES gerenciadas da nota + commit git
                         ├→ BM25 (PT-BR: stemmer/stopwords PT, AND/frase) sobre trechos com chave (tenant, entidade, hash)
                         ├→ pgvector (embeddings com versão do modelo)
                         ├→ tsvector (filtros e buscas simples dentro do PostgreSQL; não é BM25)
                         ├→ Knowledge Graph (tabelas de relações no PostgreSQL; KG do OpenJarvis só como referência)
                         └→ SQLite do OpenJarvis (cache local do executor, recriado a partir do PostgreSQL)
Correção do proprietário no Obsidian
  → detector de mudança (hash por seção) → proposta de correção com `revisado_por: proprietario`
  → aplicada no PostgreSQL com prioridade máxima → reprojetada (o agente nunca sobrescreve correção humana)
```

Regras para evitar duplicação, inconsistência e perda:

1. **Identidade estável:** a nota é endereçada pelo `id` da entidade, não pelo nome do arquivo. Renomear não cria entidade nova.
2. **Escrita por código, não pelo modelo:** o modelo propõe fatos (JSON). O código valida, resolve a entidade e faz o *patch* da seção. Isso elimina pastas inventadas, nomes codificados, frontmatter quebrado e perda por `[REDACTED]`.
3. **Projeções idempotentes:** cada índice derivado guarda (tenant, entidade, versão/hash). Remoções se propagam por *tombstone* via outbox. Reconstruir do zero sempre dá o mesmo resultado.
4. **Áreas humanas protegidas:** seções escritas pelo proprietário (ou marcadas `revisado_por`) nunca são reescritas por agente. Conflitos viram uma "pendência de revisão".
5. **Conflito e validade explícitos:** um valor novo diferente do atual de outra fonte gera registro de conflito; `valido_ate` vencido marca o dado como desatualizado. Isso é feito por código, não por instrução ao modelo.
6. **Recuperação automática:** antes de responder, o Jardis busca por entidade + híbrida (BM25 + vetores, fusão por *rank*) filtrada por empresa e delegações. Entrega ao motor um contexto **curto e autorizado**, depois das partes fixas do prompt. Isso substitui o `context_from_memory = false`, que continua **provisório**.
7. **Isolamento:** filtro por empresa no PostgreSQL (RLS) **e** executor com escopo (como no teste 12), em defesa em profundidade. Exportar o vault por empresa.
8. **Relações tipadas explícitas** nas propriedades do frontmatter (para o grafo estruturado). Os links do corpo servem só à navegação.

Melhorias pequenas possíveis no conector nativo, **não aplicadas** porque exigiriam commits em `jardes-local`:
- devolver o caminho do arquivo (decodificado) no `knowledge_search`;
- detectar remoções (comparar a lista de arquivos com os `doc_id` indexados);
- persistir a conexão;
- ligar o `SyncScheduler`;
- filtro por metadado (`empresa`).

Só valem se o OpenJarvis continuar lendo vaults diretamente. Na arquitetura acima, quem lê é o Jardis.

## 10. Recursos e limpeza

| Medição | Valor |
|---|---|
| Obsidian instalado | 384 MB (Windows) |
| Vault de teste | 84 KB + 56 KB de `.git` |
| Servidor OpenJarvis de teste | ~570 MB de RAM; partida 9,2 s |
| Ollama (qwen3.5:2b, contexto 16k) | ~5,0 GB de RSS do runner durante os testes; VRAM 4,5 GB de 6 GB |
| Índice (`knowledge.db`) | ~0,25 MB + WAL de 4 MB para 29 notas; 15,8 MB para 2.000 notas |
| Diretórios de teste mantidos | `~/jardes-stack/teste-obsidian/` (76 KB: configs, personas, `serve.sh`, logs), `~/jardes-stack/tests/obsidian/` (~100 KB: scripts, log, evidências) |
| Removidos | Bancos dos servidores de teste (`knowledge.db`, `traces.db`…), benchmarks de 2.000 notas (WSL e NTFS), pastas de teste do observador de arquivos, scripts temporários do Windows |
| Processos ao final | Nenhum: servidores de teste e Ollama encerrados (a stack principal já estava parada antes desta etapa e assim ficou) |

## 11. Teste manual do proprietário

1. No Windows, abra o **Obsidian** pelo menu Iniciar. Na primeira tela, escolha **"Abrir pasta como cofre"**
   (*Open folder as vault*) e selecione `C:\Users\Junior\Jardis-Vaults\Jardis`. Se ele perguntar sobre plugins de terceiros,
   **mantenha o modo restrito**. Não é preciso criar conta.
2. **Grafo:** clique no ícone de grafo na barra lateral esquerda (ou `Ctrl+G`). As cores são laranja = Nooo, azul = Netviu,
   verde = Vincis, roxo = Pessoal e cinza = regras. Passe o mouse sobre "Garrafa Térmica Fictícia 500 ml" para ver os fornecedores e as cotações.
   Para ver só uma nota e seus vizinhos: abra a nota e use *Abrir grafo local* (menu ⋯ da nota).
3. **Backlinks:** abra `Empresas/Nooo/Fornecedores/Distribuidora Fictícia Atlas` e veja no painel da direita quem cita essa nota.
4. **Correção manual:** mude o prazo da Atlas para "8 dias úteis" e salve. Depois, para ver o Jardis reconhecer a mudança:
   ```bash
   ~/jardes-stack/bin/ollama-start.sh && ~/jardes-stack/teste-obsidian/serve.sh start
   curl -s -X POST http://127.0.0.1:8730/v1/connectors/obsidian/connect -H 'content-type: application/json' \
        -d '{"path":"/mnt/c/Users/Junior/Jardis-Vaults/Jardis"}'; sleep 3
   curl -s http://127.0.0.1:8730/v1/chat/completions -H 'content-type: application/json' \
        -d '{"model":"qwen3.5:2b","messages":[{"role":"user","content":"Qual é o prazo de entrega da Distribuidora Fictícia Atlas?"}]}'
   ~/jardes-stack/teste-obsidian/serve.sh stop && ~/jardes-stack/bin/ollama-stop.sh
   ```
5. **Desfazer tudo** (volta o vault ao estado inicial, preservando o `.obsidian`):
   `python3 ~/jardes-stack/tests/obsidian/gerar_vault.py --recriar`

## 12. Organização automática e sincronização bidirecional (Etapa 11)

**Estado: implementado e testado (vault temporário nos testes; vault real criado, ainda sem conhecimento); aguarda o teste manual.**

- **Vault integrado do proprietário:** `C:\Users\Junior\Jardis-Vaults\Jardis-Conhecimento` (`/mnt/c/...`; env
  `JARDIS_VAULT_PROPRIETARIO`; `JARDIS_OBSIDIAN=desligado` desliga). Representação **exclusiva do proprietário** (o Obsidian não
  tem controle de acesso). Outros usuários: exportação por empresa (`npm run conhecimento -- exportar <empresa> <pasta>`).
  O vault demonstrativo da Etapa 08 (`Jardis`) não foi alterado.
- **Estrutura criada pelo Jardis:** `Ecossistema.md` (empresas e relações de serviço), `Empresas/<Empresa>/<Empresa>.md`,
  `Empresas/<Empresa>/{Fornecedores,Produtos,Contatos,Cotações,…}/`, `Pessoal/`, `_Jardis/Pendências.md`, `LEIA-ME.md` e
  `.obsidian/graph.json` com cores por empresa (só criado se não existir).
- **Notas:** frontmatter com `jardis_id` (identidade estável), tipo, empresa, versão, origem, confirmação e relações tipadas;
  seções **Dados** (editável: `- Rótulo: valor` ou `- Produto · Rótulo: valor`), **Relações** (links com caminho completo, sem
  ambiguidade entre empresas), **Histórico**, **Proveniência** e **Anotações do proprietário** (texto livre preservado).
- **Projeção (banco → nota):** pelo log de alterações (outbox) a cada 15 s no processo do servidor e logo após um aprendizado;
  escrita atômica; idempotente; nunca sobrescreve uma nota com edição ainda não sincronizada.
- **Sincronização (nota → banco):** edições em Dados viram fatos do proprietário (`revisado_proprietario`, origem `obsidian`),
  com histórico; anotações são gravadas; nota nova numa pasta de tipo cria a entidade (sem duplicar: nome existente → pendência);
  renomear mantém a identidade (o nome antigo vira apelido); apagar a nota **arquiva** a entidade (nada é apagado do banco);
  mover entre empresas → pendência; edição simultânea no Jardis e no Obsidian → pendência, sem sobrescrever. Hashes evitam ciclos.
- **Pendências** ficam em `_Jardis/Pendências.md`. Credenciais digitadas numa nota são recusadas.
- Manutenção: `npm run conhecimento -- estado | sincronizar | reprojetar | reindexar | exportar`.

### Teste manual (Etapa 11)

1. No Obsidian, "Abrir pasta como cofre" → `C:\Users\Junior\Jardis-Vaults\Jardis-Conhecimento` (confiar no autor: não há plugins).
2. No Jardis (conversa Geral), informe um fornecedor fictício com preço e prazo; em até ~15 s a nota aparece em
   `Empresas/Nooo/Fornecedores/` e o produto em `Empresas/Nooo/Produtos/`. Veja o grafo (Ctrl+G): cores por empresa.
3. Corrija um valor em **Dados** ou escreva em **Anotações do proprietário**, salve e pergunte ao Jardis: a correção vale.

## 13. Pastas por empresa e assunto (2026-12-04)

- Novas pastas de tipo, criadas **só quando há nota**: `Clientes/`, `Serviços/` (além de `Fornecedores/`, `Produtos/`,
  `Processos e procedimentos/`, `Conhecimento geral/`, `Aprendizados/` etc.). Ex.: `Empresas/Vincis/Clientes/Comercial Oliveira.md`
  com link para `Empresas/Vincis/Serviços/Contabilidade.md` (relação "Contrata").
- Preferências do proprietário ficam em `Pessoal/Aprendizados/`.
- Registro invalidado (empresa errada) → a nota sai do vault; o histórico continua no PostgreSQL (`alteracoes_conhecimento`).
- **Sem pastas vazias:** ao remover a última nota de uma pasta de tipo, a pasta também é removida (só se estiver realmente vazia;
  anotações do proprietário impedem a remoção). As raízes `Empresas/<Empresa>` e `Pessoal` são mantidas.
