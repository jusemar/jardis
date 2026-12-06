# Levantamento de reaproveitamento: OpenJarvis original e Jarvis do Matheus (2026-12-06)

Levantamento só de leitura, confirmado no código instalado. Nada foi modificado nos dois projetos. Complementa
[COMPARATIVO-MOTORES.md](COMPARATIVO-MOTORES.md) (Etapa 07). **Nada daqui foi implementado nesta etapa.**

Legenda: ✅ já aproveitado · ♻️ reutilizável direto · 🔧 exige adaptação · 🖥️ depende da interface original · ⛔ incompatível.

## 1. OpenJarvis (instalado em `~/jardes-stack/OpenJarvis`)

- **Origem:** branch local `jardes-local` sobre o upstream (`29b14ed2`). Licença **Apache-2.0**: permite reutilizar e
  adaptar, mantendo o aviso de licença e o NOTICE, e indicando as alterações.
- **Interface original:** React 19 + **Vite** + Tauri, preservada em :5710. Vite é proibido na aplicação do Jardis (regra 24),
  então a interface **não é copiada**: só conceitos e trechos de lógica são reaproveitáveis.

| Recurso | Onde está (confirmado) | Situação no Jardis | Classificação |
|---|---|---|---|
| Conversa compatível com OpenAI, streaming | `server/routes.py` `/v1/chat/completions` | Usado pelo executor (:8740) | ✅ |
| Voz: Faster-Whisper + Kokoro | `/v1/speech/transcribe`, `/v1/speech/synthesize` | Usado (voz aprovada) | ✅ |
| EgressGuard e segurança | `security/egress_guard.py`, `ssrf.py`, `credential_stripper.py`, `injection_scanner.py`, `rate_limiter.py` | EgressGuard corrigido na Etapa 05; demais ainda não usados | ✅ / ♻️ |
| **Telemetria por requisição** | `telemetry/store.py`: tabela SQLite `telemetry` com modelo, motor, agente, tokens de entrada/saída, latência, TTFT, `cost_usd`, energia, potência, uso/memória/temperatura da GPU, tokens/s, prefill/decode | **Desligada** no executor (`[telemetry] enabled = false`, para não guardar dados de várias empresas no motor) | 🔧 o **esquema** é a referência para a tabela de consumo do Jardis |
| Energia e GPU (NVIDIA) | `telemetry/energy_nvidia.py`, `gpu_monitor.py` (NVML/`pynvml`) | Não usado | 🔧 dá para medir a GPU local no painel (lido no servidor, nunca no navegador) |
| Custo estimado por chamada | `engine/cloud.py` `estimate_cost()`: tabela de preços **fixa no código**, entrada + saída; **não considera tokens em cache** nem o valor faturado | Não usado | 🔧 só a fórmula; os preços no Jardis vêm da autorização (`consumo.ts`), não de uma tabela embutida |
| "Economia" vs. nuvem | `server/savings.py` `CLOUD_PRICING`, `/v1/savings`, `CostComparison.tsx` | Não usado | 🔧 é uma comparação hipotética (quanto custaria na nuvem), não um consumo real; se usada, deve ser rotulada assim |
| Painel "System Overview" | `DashboardPage.tsx`: `EnergyDashboard`, `CostComparison`, `TraceDebugger` | Não usado | 🖥️ conceito visual; refazer em Next.js/shadcn |
| Estatísticas agregadas | `/v1/telemetry/stats`, `/v1/telemetry/energy`, `/metrics` (Prometheus) | Não usado | ♻️ conceito de agregação por período/modelo |
| **Limites de orçamento** | `/v1/budget/limits`: tokens/dia e pedidos/hora **em memória**; o código **só guarda e devolve, não bloqueia** chamadas | Não usado | ⛔ como controle; o Jardis precisa de limites persistentes em USD, com bloqueio (`politica-ia.ts` já tem o portão) |
| Rastros (traces) | `/v1/traces`, `TraceDebugger.tsx` | Desligado no executor | 🔧 útil para depurar agentes, com isolamento por empresa |
| Agentes gerenciados | `agents/` (simple, orchestrator, native_react, deep_research, morning_digest, monitor, proactive…), `/v1/managed-agents`, `AgentsPage.tsx` (tarefas, mensagens, rastros, estado) | Só o `simple` (sem ferramentas) | 🔧 motor de execução para os agentes comerciais (ADR-001), um executor por empresa |
| Ferramentas | `tools/`: `web_search`, `http_request`, `browser`, `pdf_tool`, `file_read/write`, `db_query`, `shell_exec`, `code_interpreter`, `calculator`, `knowledge_*`… | Desligadas | 🔧 `web_search`, `http_request`, `pdf_tool` e `browser` interessam à pesquisa de fornecedores, sob EgressGuard e com executor por empresa |
| Aprovações | `/v1/approvals/pending`, `approve`, `deny`, `ApprovalBell.tsx` | Não usado | 🔧 conceito para "comprar mediante autorização" (o Jardis já tem a intenção `autorizacao`) |
| Agendador e workflows | `scheduler/`, `workflow/`, `skills/`, `mcp/` | Não usado | 🔧 base para tarefas que continuam com o navegador fechado |
| Conectores | `connectors/`: gmail/imap, gcalendar, gdrive, notion, obsidian, slack, whatsapp, outlook… | Obsidian testado na Etapa 08 (o Jardis tem projeção própria) | 🔧 e-mail/WhatsApp serão úteis para cotações; credenciais por empresa |
| Canais | `channels/`: telegram, whatsapp, e-mail, slack, teams, webhook… | Não usado | 🔧 futuro (falar com fornecedores) |
| Modelos | `/v1/models`, `/v1/models/pull`, `/v1/recommended-model` | Não usado (a escolha é do Jardis) | ⛔ download pela interface; contraria a regra de downloads só autorizados |

## 2. Jarvis do Matheus (instalado em `~/jardes-stack/jarvis-matheus/src`)

- **Origem:** branch local `jardis-local`. Licença **MIT** (© 2026 Matheus Tilli): permite reutilizar e adaptar, mantendo o aviso.
- **Dependências:** só a biblioteca padrão do Python. Mas o cérebro é o **Claude Code** (assinatura pessoal, proibida como
  infraestrutura pela regra 17) e a voz original é o **ElevenLabs** (pago). Na Etapa 07 ele foi adaptado para Ollama e para
  a voz local.
- **O que ele é:** um assistente de voz de **um único agente**. Não tem multiempresa, permissões, banco de dados, fila de
  tarefas nem agendador.

| Recurso | Onde está | Situação no Jardis | Classificação |
|---|---|---|---|
| Push-to-talk, interrupção imediata | `web/index.html`, `server.py` `interromper()` | Inspirou a conversa por voz (Etapa 10) | ✅ |
| Aviso falado durante buscas ("Um instante") | `server.py` (`Aviso`, `aviso_apos`) | Não usado | ♻️ útil quando os agentes demorarem (pesquisa de fornecedores) |
| **Trava de confirmação** | `hooks/trava.py` + `eh_confirmacao()`: ações que criam, enviam, apagam ou publicam só passam depois de "confirma", e valem só para aquele pedido | Conceito alinhado à intenção `autorizacao` | 🔧 referência de experiência para compras e envios; a autorização do Jardis deve ser registrada no banco e auditada, não por palavra solta |
| Atalhos e pré-busca | `atalhos/*.py`, `gatilhos.json`, `prebusca()` | O Jardis já responde valores e histórico pelo código | ♻️ conceito para consultas frequentes (preço, estoque) |
| Log por pedido, com tempos | `.estado/` (`log()`) | Metadados das mensagens (`preparoMs`, `primeiroTokenMs`…) | ✅ (conceito) |
| Persona | `persona.md` | Prompt de sistema próprio | ✅ (conceito) |
| Interface "esfera" | `web/index.html` (canvas) | Referência para o modo voz (`HOME-PUBLICA.md`) | 🖥️ |
| Agentes, delegação, planejamento, acompanhamento de tarefas | Delegados ao Claude Code (subagentes) | — | ⛔ dependem do Claude Code; não há implementação própria a reaproveitar |
| Memória e Obsidian | `CLAUDE.md` e notas escritas pelo modelo | O Jardis grava por código (regra 18) | ⛔ como mecanismo (o modelo reescreve notas) |
| Integrações | As do Claude Code (MCP) + `atalhos/redes_resumo.py` (Zernio, pago) | — | ⛔ / 🔧 |

## 3. O que reaproveitar primeiro (só registro; sem implementação nesta etapa)

1. **Painel de consumo** (pré-requisito da OpenAI):
   - esquema da telemetria do OpenJarvis como referência para a tabela de consumo do Jardis;
   - leitura da GPU por NVML para o processamento local;
   - fórmula de custo estimado, com preços da autorização.
2. **Ferramentas de pesquisa do OpenJarvis** (`web_search`, `http_request`, `pdf_tool`), com um executor por empresa, para os
   agentes de fornecedores (1ª prioridade).
3. **Aprovações** (OpenJarvis) + **trava de confirmação** (Matheus) como referência para compras com autorização.
4. **Aviso falado** durante tarefas longas (Matheus).

## 4. Reaproveitado na Etapa 12.1 (2026-12-06)

- **OpenJarvis (Apache-2.0, sem modificação):** `WebSearchTool` (motor DuckDuckGo via `ddgs`), `_fetch_url` com `check_ssrf`,
  `EgressGuard` e `InjectionScanner`, chamados por uma ponte sem estado (`scripts/ferramentas/openjarvis_ferramentas.py`) com o
  Python do próprio OpenJarvis. Motivo da ponte: não há endpoint REST para executar uma ferramenta isolada, e o agente/servidor do
  OpenJarvis traria memória, traces e ferramentas padrão que o Jardis mantém desligados (regra 25).
- **Não usados agora:** `http_request` (a leitura de página já tem SSRF), `pdf_tool` (PDF fora da 12.1), aprovações do OpenJarvis (o
  Jardis precisa da aprovação no PostgreSQL com RLS e assinatura da ação exata; o conceito foi a referência).
- **Jarvis do Matheus (MIT):** a trava de confirmação serviu de referência de UX para a aprovação específica; o aviso falado em
  tarefas longas fica para a integração com a voz (a conversa já recebe o aviso de conclusão por texto).

