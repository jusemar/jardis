# Arquitetura do Jardis

> Situação: **documento de diretrizes** (Etapa 05, atualizado nas Etapas 06, 07, 08, 09 e 10). Descreve a arquitetura-alvo e o que existe hoje.
> **Direção preferencial em validação:** Proposta C, ver [ADR-001](adr/ADR-001-proposta-c-arquitetura-hibrida.md).
> Itens marcados como *planejado* ainda não existem.

## 0. Prioridade estratégica e ecossistema (Etapa 11)

- **Prioridade permanente:** 1º compras e operação comercial (fornecedores, cotações, negociação, compras autorizadas,
  catálogo da Nooo); 2º marketing da Netviu. Toda decisão de arquitetura serve primeiro a essa ordem (`AGENTS.md` §1.1).
- **Ecossistema integrado:** Nooo, Netviu, Vincis, Jaaa, futuras empresas e o contexto pessoal são **contextos** separados
  para organização, rastreabilidade e permissões. O proprietário usa uma **conversa Geral** que atravessa os contextos
  autorizados, sem trocar de empresa; a separação nunca limita a inteligência nem as tarefas autorizadas (§10).

## 1. Princípios

1. **Modular e substituível.** Cada camada (interface, API, orquestração, modelos, memória, filas)
   tem fronteiras claras e pode ser trocada sem reescrever as outras.
2. **Simples primeiro.** Um monólito modular com um banco PostgreSQL e workers no mesmo código-base
   atende o MVP. Microserviços, Kubernetes e filas distribuídas só entram quando a medição mostrar
   necessidade.
3. **Nativo primeiro, sem dependência.** O OpenJarvis é um **motor de execução** e fornecedor de
   recursos (agentes, ferramentas, skills, MCP, voz), acessado por uma camada de adaptação. O Jardis é
   dono de usuários, empresas, permissões, memória permanente, dados oficiais, orçamento e regras
   comerciais, e pode usar outros motores no futuro (ADR-001).
4. **Segurança por construção.** Isolamento por empresa no banco, credenciais em cofre, bloqueios
   determinísticos de saída (EgressGuard) e autorização humana para ações irreversíveis.
5. **Tarefas independem do navegador.** Todo trabalho longo roda no servidor, com estado persistido.

## 2. Visão em camadas

```
┌──────────────────────────────────────────────────────────────────────┐
│ Interfaces                                                           │
│  • Plataforma Jardis (Next.js) — Home pública + painel com login e   │
│    Conversas (texto e voz) [testado local, Etapa 10]; demais [plan.]  │
│  • Interface original do OpenJarvis (React/Vite, :5710)  [instalado] │
│  • Jarvis do Matheus: esfera + voz push-to-talk (:8790)   [avaliado] │
│  • Voz: navegador → STT → agente → TTS                [testado local]│
├──────────────────────────────────────────────────────────────────────┤
│ API Jardis (Next.js route handlers / servidor Node)        [planejado]│
│  Better Auth · Zod · RBAC por empresa · orçamento · auditoria        │
├──────────────────────────────────────────────────────────────────────┤
│ Orquestração e execução                                              │
│  • OpenJarvis (agentes, ferramentas, scheduler, memória) [instalado] │
│  • Claude Code (via Jarvis do Matheus; stream-json)       [avaliado] │
│  • Fila de tarefas + workers (estado no PostgreSQL)        [planejado]│
│  • Roteador de modelos (local ↔ externo, por custo/tarefa) [planejado]│
├──────────────────────────────────────────────────────────────────────┤
│ Dados                                                                │
│  • PostgreSQL + Drizzle: dados estruturados oficiais,      [planejado]│
│    tenants, usuários, tarefas, auditoria; pgvector         [planejado]│
│  • SQLite/BM25 do OpenJarvis (memória local de testes)   [testado]   │
│  • Markdown/Obsidian (inspeção e correção; vault fictício)  [testado]│
│    escrita automática via PostgreSQL → projeção Markdown   [planejado]│
├──────────────────────────────────────────────────────────────────────┤
│ Modelos                                                              │
│  • Ollama + qwen3.5:2b (local, dev)                      [testado]   │
│  • Faster-Whisper small (STT) · Kokoro (TTS)             [testado]   │
│  • Modelos maiores/externos em produção          [planejado/depende] │
└──────────────────────────────────────────────────────────────────────┘
```

## 3. Multiempresa (multi-tenant)

**Modelo:** uma infraestrutura compartilhada, com isolamento lógico.

- Tenants iniciais: `pessoal`, `nooo`, `netviu`, `vincis`. Criar um tenant é inserir registros,
  sem duplicar a infraestrutura.
- Toda tabela de negócio tem `tenant_id` (NOT NULL) e é protegida por **Row-Level Security** no
  PostgreSQL, além do filtro na aplicação (defesa em profundidade).
- Cada tenant tem: identidade, usuários e papéis, agentes habilitados, configurações, credenciais
  (cofre, chave por tenant), base de conhecimento, memória operacional, histórico de atividades,
  políticas de autonomia, limites de orçamento, integrações, estratégias e objetivos.
- **Agentes e ferramentas são reutilizáveis** (código compartilhado), mas cada execução carrega o
  contexto de um único tenant: memória, credenciais e dados nunca se misturam.
- **Papéis:** administrador geral (acesso conforme permissão explícita e auditado), administrador do
  tenant, membro, visitante público.
- **Visitante público:** só conversa controlada na Home. Sem memória privada, sem credenciais, sem
  ferramentas privilegiadas e sem dados empresariais. Usa um agente próprio com ferramentas mínimas
  e limite de taxa.
- **Testes de isolamento entre empresas** são obrigatórios antes de qualquer dado real: tentar ler,
  buscar e citar dados de outro tenant por API, por agente e por memória.

### Como o OpenJarvis se encaixa (validado na Etapa 06)

Fatos comprovados no código e em provas de conceito (detalhes no ADR-001):

- O OpenJarvis **não tem multi-tenancy**. O estado é global **por processo/home** (`OPENJARVIS_HOME`
  resolvido na importação; auditoria, telemetria, persona, política do EgressGuard e barramento de eventos).
- Memória, pasta permitida e banco podem ser configurados **por executor** (`[tools.storage] db_path`,
  `security.allowed_dirs`). Dois executores no mesmo processo não misturaram memória (PoC).
- Executores podem ser criados sob demanda (SDK em ~0,1 s; processo novo em ~7 s) e compartilham o mesmo Ollama.

**Direção (Proposta C, em validação):** executores isolados sob demanda, com um pool de workers fixado
por empresa ou nível de sensibilidade, atrás de uma fila persistente no PostgreSQL. Instâncias
dedicadas só quando justificadas. Isso **substitui** a recomendação provisória da Etapa 05
("uma instância por empresa"), que continua aceitável só como solução temporária.

### Organização das empresas e delegação de serviços

| Organização | Natureza | Responsabilidades |
|---|---|---|
| **Nooo** | Comércio eletrônico | Produtos, catálogo, fornecedores, cotações, compras, negociações, monitoramento de preços, disponibilidade, vendas |
| **Netviu** | Tecnologia, desenvolvimento e serviços | Desenvolvimento de software, tecnologia, **marketing** (departamento próprio) e prestação de serviços a outras empresas |
| **Vincis** | Contabilidade e consultoria empresarial | Serviços contábeis e de consultoria |
| **Jardis** | Plataforma de IA | Coordena agentes, conhecimento, ferramentas e atividades autorizadas; atende também contextos pessoais |

**Relação correta:**
- O **departamento de marketing pertence à Netviu**.
- Nooo, Vincis e a própria Netviu **contratam ou autorizam** serviços da Netviu. No futuro, outras empresas poderão contratar também.
- Os agentes de marketing da Netviu trabalham **para a empresa atendida**, dentro de uma
  **delegação explícita** (escopo, período, orçamento, aprovações).
- Campanhas, estratégias, identidade visual, conteúdos e resultados ficam **associados à empresa atendida** (`tenant_id` da cliente), com a Netviu registrada como prestadora (`provider_tenant_id`).
- A delegação de marketing **não concede** acesso a finanças, fornecedores, negociações ou outros
  conhecimentos privados da empresa atendida. Cada recurso exige escopo próprio.

Modelo de dados sugerido (planejado):
- `tenants`.
- `service_contracts`: prestadora, cliente, serviço, status, período.
- `delegations`: contrato, escopos permitidos, como `marketing:campaigns`, `marketing:brand`, `catalog:read`.
- Toda leitura de agente de prestadora passa por `delegations`.

Essa regra vale para banco, memória, vault Obsidian, grafo, agentes, permissões, integrações e interface.

## 4. Escalabilidade e execução de tarefas *(planejado)*

| Requisito | Abordagem inicial |
|---|---|
| Tarefas independentes do navegador | Tabela `tasks` no PostgreSQL + worker(s) do mesmo código-base |
| Filas e assincronia | Fila sobre PostgreSQL (`SELECT … FOR UPDATE SKIP LOCKED`). Redis/BullMQ só se a carga exigir |
| Agendamento | Agendamento próprio no worker do Jardis (o `jarvis scheduler` nativo executou apenas em simulação nos testes da Etapa 06) |
| Persistência e retomada | Estado e passos da tarefa persistidos; checkpoints por passo |
| Tentativas controladas | `attempts`, `max_attempts` e backoff exponencial por tarefa |
| Idempotência | `idempotency_key` por ação externa; nenhuma ação repetida após retomada |
| Cancelar e pausar | Campo de estado verificado entre passos; ação em andamento termina ou é abortada com segurança |
| Concorrência | Limites por tenant, por agente e por modelo (a GPU local suporta 1 inferência por vez) |
| Distribuição de carga | Mais workers; modelos externos para picos |
| Roteamento de modelos | Regras por tarefa, custo, privacidade e latência (local quando o dado é sensível) |
| Custos | Orçamento por tenant, custo registrado por chamada, bloqueio ao atingir o limite |
| Observabilidade | Traces e telemetria nativos do OpenJarvis + logs estruturados + métricas por tenant |
| Auditoria | Registro imutável de ações, autorizações e acessos (o audit nativo usa Merkle) |
| Backup e recuperação | `pg_dump` agendado, backup do vault Markdown e teste periódico de restauração |

## 5. Plataforma web própria *(fundação funcional na Etapa 10; ver `APLICACAO-WEB.md`)*

- Stack obrigatória: Next.js App Router, React, TypeScript, Tailwind CSS, shadcn/ui, Zod,
  PostgreSQL, Drizzle ORM, Better Auth e TanStack Query.
- Áreas separadas: **Home pública**, **Área pessoal**, **Área empresarial**, **Central de comando**
  (tarefas, agentes, aprovações, custos) e **Administração geral**.
- A plataforma conversa com o OpenJarvis pela API compatível com OpenAI (`/v1/chat/completions`) e
  pelas rotas de voz (`/v1/speech/*`), sempre pelo servidor e nunca direto do navegador.
- A interface original do OpenJarvis continua disponível para testes e administração técnica.
- **Etapa 09:** o protótipo Vite foi migrado para uma aplicação Next.js única (stack e organização da Nooo), na raiz de
  `/home/junior/jardis`: Home pública em `/` e painel administrativo protegido em `/admin` (só estrutura, módulos não operacionais).
- **Vite é proibido na aplicação própria do Jardis, inclusive para prototipação.**
- **Etapa 10:** toda a stack obrigatória em uso (PostgreSQL exclusivo em Docker + Drizzle + RLS, Better Auth, TanStack Query).
  Camada própria de motores (`features/motores`) com adaptador OpenJarvis para um **executor do Jardis** (home própria, sem
  ferramentas). A voz usa o Whisper/Kokoro desse executor. Detalhes: `APLICACAO-WEB.md` §4–§8.

## 6. Voz *(testado localmente; ver INVENTARIO)*

```
Navegador (MediaRecorder WebM/Opus) → POST /v1/speech/transcribe (Faster-Whisper, GPU)
 → /v1/chat/completions (agente orchestrator + qwen3.5:2b, GPU)
 → POST /v1/speech/synthesize (Kokoro pf_dora, CPU) → <audio> no navegador
```

Medições da Etapa 05 (6 turnos seguidos pela API, mediana): STT ~1,0 s, resposta ~3,1–4,2 s,
TTS ~0,6 s por segundo de áudio. Total ~6 s em respostas curtas e ~12 s em respostas médias.

Evoluções planejadas:
- síntese por frase, para tocar a primeira frase enquanto o resto é gerado;
- respostas curtas no modo voz;
- agente de voz com menos ferramentas;
- interrupção ao falar por cima (barge-in) na plataforma própria.

## 7. Motores de execução avaliados (Etapa 07)

| Motor | Como o Jardis falaria com ele | Situação |
|---|---|---|
| OpenJarvis | API OpenAI-compatível (`/v1/chat/completions`), SDK `Jarvis(...)`, rotas de voz | ✅ testado (Etapas 04–07) |
| Claude Code | Processo `claude -p --input-format stream-json --output-format stream-json`, hooks `PreToolUse`, `CLAUDE_CONFIG_DIR` por executor | ✅ testado na Etapa 07 com o Ollama local (via Jarvis do Matheus) |

- O Claude Code aceita qualquer endpoint compatível com a API da Anthropic. Com o Ollama, rodou o qwen3.5:2b **sem custo**
  (exige contexto ≥ 16k; usamos um alias de 32k). Com modelos Claude, exige **API paga** para atender usuários: a assinatura
  pessoal não é infraestrutura do Jardis.
- Um executor Claude Code = um processo (100–212 MB de RAM) com configuração, sessão e pasta próprias: encaixa no modelo de
  executores isolados da Proposta C, com o `JardisEngineAdapter` traduzindo tarefas, contexto autorizado e política de ferramentas.
- O Jarvis do Matheus em si **não** é motor: é uma camada de voz/interface. Seus recursos de experiência de voz serão
  reimplementados na interface Next.js (ver `COMPARATIVO-MOTORES.md`).

## 8. Conhecimento e Obsidian (Etapa 08)

- **Fluxo-alvo:** o modelo **propõe** fatos (JSON validado); o código resolve a entidade e grava no **PostgreSQL** (fonte
  oficial, com histórico e proveniência). O Markdown/Obsidian, o BM25, o pgvector, o tsvector, o KG e o SQLite do motor
  são **projeções** derivadas e reconstruíveis via *outbox*. Desenho completo em `OBSIDIAN.md` §9.
- **Correções do proprietário** no Obsidian voltam ao PostgreSQL com prioridade (`revisado_por: proprietario`).
- **Isolamento:** o Obsidian não tem controle de acesso. Em produção, um vault (ou exportação) por empresa. O teste da
  Etapa 08 confirmou que o isolamento só é confiável com **executor por empresa** (índice e `allowed_dirs` próprios).
- **Local (desenvolvimento):** vault no NTFS (`C:\Users\Junior\Jardis-Vaults\`), porque o Windows não recebe avisos
  de alteração de arquivos do ext4 do WSL. A leitura pelo WSL fica ~100× mais lenta, o que é aceitável para vaults pequenos.

## 9. Ambientes

| Ambiente | Onde | Uso |
|---|---|---|
| Desenvolvimento e testes | Este PC (WSL2 Ubuntu 20.04, GTX 1660 SUPER 6 GB) | Somente local, `127.0.0.1` |
| Produção | Hospedagem externa (a definir) | Não criada. Exige etapa e autorização próprias |

## 10. Conversa Geral e memória integrada (Etapa 11)

*(Implementado e testado com dados fictícios; aguarda o teste manual.)*

- **Um chat ("Geral")** para o proprietário, por texto ou voz, sem escolher empresa: `contexto_id` nulo em conversas/mensagens,
  `app.modo = geral` no `comEscopo`, RLS por `jardis_pode_ver_contexto`. As conversas por empresa continuam disponíveis.
- **Interpretação** (`interpretar.ts`): empresas citadas + domínios (compras, fornecedores, catálogo → Nooo; marketing e tecnologia
  → Netviu, "para" a empresa atendida; atendimento → Jaaa). Ambiguidade relevante → pergunta.
- **Memória oficial no PostgreSQL** com projeção para o Obsidian e recuperação híbrida (BM25 + tsvector + pgvector opcional + grafo).
  Detalhes: `MEMORIA-E-APRENDIZADO.md` §19 e `OBSIDIAN.md` §12.
- **Contratos para agentes** (`servico-conhecimento.ts`): consulta e proposta no escopo do agente, nunca acima do usuário,
  com delegação por escopo. Base para os agentes de fornecedores, cotações e compras (Etapa 12, primeira prioridade).
- Laço do conhecimento no próprio processo Next.js (`instrumentation.ts`, a cada 15 s): sem filas distribuídas (§4).

## 11. Arquitetura híbrida de IA (decisão aprovada em 2026-12-04)

*(A preparação técnica está implementada e testada com simuladores. A OpenAI **não** está ativa e nenhuma chamada externa foi feita.)*

- O **modelo de linguagem é substituível**. Memória, conhecimento, regras, agentes, tarefas e permissões pertencem ao Jardis.
- **Local:**
  - Ollama com o Qwen 3.5 2B, que é o **modelo ativo**.
  - Modelos locais melhores no futuro.
  - A OpenAI só para tarefas complexas, com autorização.
- **Remoto (futuro):** a OpenAI via API é o provedor principal, sem Ollama nem GPU obrigatórios, independente do PC pessoal.
- **Camada de motores** (`src/features/motores`):
  - Contrato comum.
  - Cliente único compatível com OpenAI (OpenJarvis e OpenAI são configurações dele).
  - Política com os modos local, OpenAI e automático.
  - Consumo por tarefa, agente e empresa.
  - Envio mínimo.
- **Regra de custo:** uma falha do local nunca vira chamada paga automática.
- **Voz:** continua independente do provedor (Whisper → qualquer modelo → Kokoro).
- Detalhes, estratégia local × remoto e memória compartilhada: [ADR-002](adr/ADR-002-arquitetura-hibrida-de-ia.md).

## 12. Contexto enviado ao modelo (correções finais da Etapa 11)

- **Histórico seletivo:**
  - Pergunta autônoma → vai só a mensagem atual.
  - Referência ("isso", "a segunda", "explique melhor") ou pergunta curta ("e o preço?") → vão as últimas 6 mensagens, limpas.
  - O histórico gravado e o exibido não mudam. A continuação também reaproveita as entidades da resposta anterior.
- **Conhecimento sem duplicidade:** cada fato aparece uma vez (pelo id). A condição de um produto num fornecedor fica no bloco do produto quando ele também é citado.
- **Respostas determinísticas do código:**
  - confirmações de registro;
  - aviso de execução;
  - responsável por área;
  - histórico comercial completo.

## 13. Aprendizado generalizado (2026-12-04)

O aprendizado deixou de ser só de fornecimento sem criar sistemas paralelos. As mesmas tabelas (entidades, fatos com histórico,
relações, auditoria, busca e projeção) recebem os tipos `cliente` e `servico` e o conhecimento geral. Há também orientações e
preferências (memória do Jardis) e correções em linguagem natural. O modelo propõe nomes e valores; papéis, empresa, natureza e
alvo das correções são decididos por código. Detalhes: `MEMORIA-E-APRENDIZADO.md` §22.

## 14. Desenvolvimento paralelo: equipes Codex e Claude Code (2026-12-06)

Um único projeto (`/home/junior/jardis`, Next.js obrigatório), duas equipes trabalhando ao mesmo tempo:

| Equipe | Responsável por | Arquivos típicos |
|---|---|---|
| **Codex** | Home pública: interface, experiência visual, animações, representação visual da IA, navegação pública, componentes da Home, consumo dos serviços por contratos definidos | `src/app/(publico)/`, `src/app/(demonstracao)/`, `src/features/home/`, `public/`, `docs/HOME-PUBLICA.md`, `testes/*/home.*` |
| **Claude Code** | Área administrativa, conversas, IA, modelos e provedores, memória e conhecimento, PostgreSQL e Obsidian, APIs internas, agentes e orquestração, ferramentas e integrações, segurança e permissões, monitoramento e custos, automação empresarial | `src/app/admin/`, `src/app/api/`, `src/features/{conversas,conhecimento,motores,…}`, `src/db/`, `scripts/` |

- **Contratos compartilhados** (ex.: `src/features/home/contratos.ts` consumindo APIs do painel) mudam só com avaliação do
  impacto nas duas equipes; o mesmo vale para dependências, configurações globais, autenticação e infraestrutura.
- Cada equipe confere o `git status` antes de começar, não altera, reverte ou sobrescreve o trabalho da outra, não usa limpeza
  ou restauração global do repositório e só inclui nos seus commits os próprios arquivos.
- O build de produção e o servidor em :5720 são compartilhados: reconstruir ou reiniciar inclui o trabalho em andamento da
  outra equipe; se o build falhar por arquivos da outra equipe, avisar o proprietário em vez de "consertar".
- Conflito real de responsabilidade: preservar o trabalho existente e informar o proprietário.

## 15. Inteligência de propósito geral e modos de execução (2026-12-06)

O Jardis é uma plataforma de IA de **propósito geral** (empresas, segmentos, profissões e assuntos pessoais), não um sistema
só de compras. Os modos abaixo são **responsabilidades dentro do mesmo fluxo** (`conhecimento-turno.ts`), não aplicações separadas:

| Modo | Quem decide | Comportamento |
|---|---|---|
| **Conversação natural** | intenção `conversa`/`planejamento` | Capacidade geral do modelo (ensinar, explicar, planejar, discutir ideias). Sem regras de negócio no contexto; a falta de ferramentas não impede conversar |
| **Consulta de conhecimento** | intenção `consulta` + recuperação | Fatos do proprietário e das empresas só do conhecimento recuperado; sem registro → "não encontrei registro" (ausência ≠ inexistência) |
| **Aprendizado** | intenções `registro`/`atualizacao`/`correcao` (código) | Código valida, grava com histórico e confirma só depois de persistir |
| **Execução de tarefas** | intenções `execucao`/`autorizacao` | Hoje: aviso do código de que nada foi feito. Futuro: ferramentas, permissões e autorização gravada |
| **Orquestração de agentes** | futuro (§16) | Planejar, delegar, acompanhar e consolidar |

- As **regras de negócio** (lista das empresas, valores contratados, prazo de entrega, ações não habilitadas) entram no contexto
  só quando a mensagem é empresarial: empresa citada, conhecimento recuperado, domínio comercial, responsabilidade de área ou
  pedido de ação.
- Pergunta sobre fato do próprio proprietário sem nenhum registro: "não encontrei registro" dito pelo **código** (o 2B inventava).
- Segurança limita **ações**, não conversas legítimas. O modelo nunca diz que pesquisou, consultou ou executou algo.
- Distinção de fontes: fato informado pelo proprietário (memória) × inferência × conhecimento geral do modelo.

## 16. Arquitetura multiagentes e provedores (requisitos de 2026-12-06; base implementada na Etapa 12.1)

- **Orquestrador central (Jardis)** → tarefas com dependências → **agentes** (identidade, especialidade, instruções, ferramentas,
  conhecimento autorizado, permissões, modelo configurável, limites operacionais e financeiros, critérios de conclusão).
- **Base que já existe e será reaproveitada:** contextos e RLS (`comEscopo`), `delegacoes` (Netviu → Nooo/Vincis), serviço de
  conhecimento para agentes (`servico-conhecimento.ts`, nunca mais que o usuário), contrato de motores e política de IA,
  auditoria (`registros_auditoria`, `alteracoes_conhecimento`), executor OpenJarvis (agentes e ferramentas nativos, ADR-001).
- **Falta antes dos primeiros agentes:** tabela de tarefas/execuções (estado, tentativas, retomada, cancelamento), aprovação humana
  gravada, executor por empresa com ferramentas sob EgressGuard e fila de uso da GPU (um modelo local por vez).
  **Feito na Etapa 12.1** (detalhes em `AGENTES.md`): `tarefas`, `tarefa_eventos`, `aprovacoes` e `agentes` com RLS
  (`drizzle/0007`); executor no processo do servidor (fila no PostgreSQL, uma tarefa por vez, sinal de vida, recuperação,
  cancelamento, limites); coordenação do modelo local com prioridade da conversa (`fila-modelo.ts`); orquestrador determinístico
  a partir do contrato dos agentes; ferramentas do OpenJarvis por uma ponte sem estado (isolamento **lógico** por empresa — o
  executor OpenJarvis por empresa fica para quando houver ferramentas com credenciais, 12.2+).
- **Agentes reais (12.1):** Pesquisa de Fornecedores (web pública, só leitura, modelo local só classifica) e Análise Comercial
  (determinística), em colaboração coordenada pelo Jardis. Nenhuma ação externa habilitada.
- **Provedores:** Ollama (padrão), OpenAI, Gemini, Claude e outros aprovados pelo mesmo contrato; seleção por interface, por
  conversa ("use a OpenAI…") e por agente/tarefa, sempre submetida à política de autorização, limites e envio mínimo
  (`SEGURANCA.md` §3.9). Painel de consumo e custos: `ROADMAP.md`.

## 17. Central de pesquisa, provedores e consumo (2026-12-10)

- `src/features/pesquisa`: central independente do modelo (SerpApi → DuckDuckGo, cache, franquia, telemetria), usada pelos
  agentes por `ferramentasJardis.paraTarefa()` (a tarefa identifica quem pede, empresa e agente).
- `src/features/conversas/lib`: uma decisão por turno (`interpretar-turno.ts`) e uma ordem de execução (`conduzir-resposta.ts`),
  iguais para texto e voz. Na conversa a central nunca usa o DuckDuckGo. Detalhes: `docs/INTELIGENCIA-HIBRIDA.md` §24.
- `src/features/plataforma`: configurações persistentes (`configuracoes_plataforma`), cofre (`credenciais_provedores`),
  telemetria (`consumo_servicos`), cache de pesquisas (`cache_pesquisas`) — migração `drizzle/0008` com RLS e funções
  SECURITY DEFINER de reserva (`jardis_reservar_pesquisa`, `jardis_reservar_orcamento`).
- Seleção do motor por turno (`escolherMotorConversa`): local por padrão; externo só pela política completa. O contrato de
  motores ganhou campos opcionais (`aoUso`, `UsoTokens.cache`, `caminhoChat`, `usoNoFluxo`), retrocompatíveis.
- Builds isolados por equipe (`.next` × `.next-home`): `APLICACAO-WEB.md`, "Isolamento de builds".
- Detalhes e testes: `PESQUISA-E-PROVEDORES.md`.
