# Inventário de recursos do Jardis

> Atualizado nas Etapas 06, 07 (2026-11-29), 08, 09 e 10 (2026-11-30). **Regra:** nunca marque como ✅ algo que não foi testado.

## Legenda

| Símbolo | Significado |
|---|---|
| ✅ | **Testado**: instalado e validado nesta máquina |
| 🟢 | **Instalado**, mas sem teste completo |
| 🟠 | **Parcialmente funcional** (limitação conhecida descrita) |
| 🟡 | **Disponível no OpenJarvis**, mas não configurado |
| 🌐 | **Depende de serviço externo** (🆓 gratuito/chave grátis · 💲 pago) |
| 🛠️ | **Exige desenvolvimento próprio** |
| 📋 | **Planejado**: não existe ainda |

## 1. Infraestrutura local

| Recurso | Situação | Detalhes |
|---|---|---|
| OpenJarvis (clone oficial, commit `29b14ed` + 5 commits locais em `jardes-local`) | ✅ | `~/jardes-stack/OpenJarvis` |
| Python 3.12 isolado (uv) + extensão Rust `openjarvis_rust` | ✅ | `.venv` com 2,0 GB (inclui voz) |
| Ollama 0.40.19 (sem systemd, 127.0.0.1:11434) | ✅ | |
| qwen3.5:2b (Q8_0, 2,7 GB, 100% GPU) | ✅ | ~3,3 GB de VRAM com contexto de 16k |
| Interface original do OpenJarvis (Vite, :5710) | ✅ | Resposta HTTP testada; visual pendente no navegador |
| API OpenAI-compatível (:8710 e proxy :5710) | ✅ | |
| Scripts `jardes-start/status/stop.sh` | ✅ | |
| Node 22.23.5 isolado (nvm próprio) | ✅ | O Node padrão dos outros projetos continua v22.17.1 ✅ |
| Rust 1.89 isolado | ✅ | |

## 2. Voz (Etapa 05)

| Recurso | Situação | Detalhes |
|---|---|---|
| Extras `speech` + `voice` (faster-whisper 1.2.1, ctranslate2 4.9.1, kokoro 0.9.4, misaki 0.9.4, torch 2.15.0+cpu, espeakng-loader 0.2.4) | ✅ | Instalados com `uv pip --torch-backend cpu` no `.venv` isolado |
| espeak-ng | ✅ | Vem embutido via `espeakng-loader`; não precisou de apt/sudo |
| STT Faster-Whisper `small` (GPU, int8_float16) | ✅ | ~0,9–1,1 s por fala de 2–4 s; ~0,4 GB de VRAM. Usa a `libcublas` do Ollama (sem CUDA Toolkit) |
| STT Faster-Whisper `base` | ✅ (testado, em cache) | Na GPU ~0,6 s; na CPU ~2,8 s por 10 s de áudio; qualidade inferior |
| STT na CPU (`small` int8) | ✅ (testado) | ~6 s por 10 s de áudio, lento demais para conversa |
| TTS Kokoro-82M, vozes PT-BR `pf_dora` (padrão), `pm_alex`, `pm_santa` | ✅ **aprovado** | CPU, ~0,55–0,65 s por segundo de áudio. **Voz feminina Dora aprovada pelo proprietário (Etapa 06); não alterar** |
| Rotas `/v1/speech/transcribe`, `/synthesize`, `/health`, `/tts/health` | ✅ | |
| Idioma da transcrição pelo config (`speech.language = "pt"`) | ✅ | Correção local `e5d1626e` (a interface não envia idioma) |
| Microfone no navegador (MediaRecorder) + botão de microfone na interface original | ✅ **aprovado** | Testado pelo proprietário (Etapa 06): microfone, reconhecimento PT-BR, transcrição, resposta falada e tempo de resposta satisfatórios |
| Leitura automática das respostas (autoplay) | ✅ **aprovado** | Ativada pelo proprietário em Configurações |
| Interromper a fala | 🟠 | Nativo: clicar no botão de alto-falante da mensagem para a reprodução. **Não há** barge-in (falar por cima) |
| Conversa por voz contínua sem mãos na interface web | 🟠 | É preciso parar a gravação e enviar manualmente; conversa contínua e interrupção natural ficam para a interface própria do Jardis |
| Voz contínua na CLI (`sounddevice`) | 🟡 | Exige PortAudio no Ubuntu (apt/sudo) e áudio do WSLg; não instalado |
| Kokoro na GPU | 📋 | Exigiria torch com CUDA (~2+ GB) e ~0,5–1 GB de VRAM; a folga atual é ~1,1 GB |
| Síntese por frase / streaming de áudio | 🛠️ | Para reduzir o tempo até a primeira palavra falada |
| Vozes pagas (ElevenLabs, Cartesia, Deepgram, OpenAI) | 🌐💲 | Não usadas |

## 3. Segurança

| Recurso | Situação |
|---|---|
| EgressGuard (Jardis), ver `SEGURANCA.md` | ✅ testado (unitário, suíte e ponta a ponta) |
| Sandbox de arquivos (`allowed_dirs`) | ✅ |
| Taint nativo, SSRF, rate limit, scanner de injection | ✅ nativos ativos |
| BoundaryGuard nativo | 🟠 existe, mas não é instanciado nesta revisão |
| Cofre de credenciais (`jarvis vault`) | 🟡 |
| RBAC/capabilities nativos | 🟡 |
| Multiempresa (RLS, credenciais por tenant) | 📋🛠️ |

## 4. Agentes, ferramentas e memória (OpenJarvis)

| Recurso | Situação |
|---|---|
| Agentes `orchestrator` (padrão) e `simple` | ✅ |
| Outros 20 agentes (deep_research, monitor_operative, morning_digest, conductor…) | 🟡 |
| Ferramentas think, calculator, file_read, file_write, memory_store, memory_search | ✅ |
| web_search (You.com sem chave → DuckDuckGo) | ✅🌐🆓 (sob EgressGuard) |
| get_weather | 🌐🆓 precisa de chave OpenWeatherMap (não configurada) |
| shell_exec, code_interpreter, apply_patch, repl | 🟡 **desligados de propósito** |
| Memória SQLite + BM25 | 🟠 grava e busca ✅; sem entidades, deduplicação, atualização ou histórico; injeção automática causou mistura (ver `MEMORIA-E-APRENDIZADO.md`) |
| Memória híbrida, densa, grafo, ingestão de pastas | 🟡 |
| Conector Obsidian | 🟠 testado na Etapa 08: leitura e BM25 ✅; remoções, renomeações, links, filtro por empresa e sincronização automática ❌ (`OBSIDIAN.md`) |
| Scheduler, workflows, operators, MCP | 🟡 |
| Canais (Telegram, Discord, WhatsApp…) | 🌐 (🆓/💲 conforme o canal), não configurados |
| `jarvis tunnel` | ⛔ proibido (expõe à internet) |
| `jarvis mine` / `pearl` | ⛔ proibido (mineração de criptomoeda) |

## 5. Plataforma Jardis própria

| Recurso | Situação |
|---|---|
| Next.js + Tailwind + shadcn/ui + TanStack Query + Drizzle + Better Auth + PostgreSQL | ✅ Etapa 10 (ver §13) |
| Home pública (esfera 3D, voz) | 📋🛠️ ver `HOME-PUBLICA.md` |
| Painel: login, Conversas (texto e voz) por contexto | ✅ Etapa 10 · demais módulos 📋 |
| Áreas pessoal e empresarial, central de comando | 📋🛠️ |
| Fila de tarefas, workers, retomada | 📋🛠️ |
| Agentes comerciais Nooo / Netviu | 📋🛠️ (não iniciados) |
| Protótipo visual Vite em `/home/junior/jardis` | Migrado para Next.js e removido na Etapa 09 (backup em `~/jardes-stack/backups/etapa09-prototipo-vite-20261130-192330/`) |
| Aplicação web própria Next.js (`/home/junior/jardis`, :5720) | ✅ instalada e testada (build, rotas, responsividade, bloqueio do `/admin`); módulos do painel 📋 planejados |

## 6. Desempenho medido (Etapa 05)

### Latência por etapa da voz (6 turnos seguidos pela API, via proxy :5710)

| Etapa | Mediana | Faixa |
|---|---|---|
| Transcrição (Whisper small, GPU) | 0,9–1,0 s | 0,8–1,7 s |
| Resposta do agente (orchestrator + qwen3.5:2b) | 3,1–4,2 s | 2,3–7,7 s (12 s com o modelo frio) |
| Síntese (Kokoro, CPU) | 5,7–6,8 s | 1,5 s (resposta curta) a 26 s (resposta de 40 s de áudio) |
| **Total** | **10–12,5 s** | **4,9 s (curta) a 34 s (longa)** |

### Por que o OpenJarvis demorava 5–14 s (diagnóstico)

Medição com um proxy de diagnóstico entre o OpenJarvis e o Ollama (`tests/latencia/`):

1. **Inicialização da CLI (~3–5 s por comando):** cada `jarvis ask` importa o pacote (~2,9 s) e
   monta o agente. Pela **API do servidor** esse custo some: perguntas simples respondem em
   **0,5–4,6 s**. As medições da Etapa 04 foram feitas pela CLI.
2. **Prompt grande:** system (~950 caracteres) + 8 ferramentas (3.838 caracteres de schema) +
   memória recuperada dão ~1.450 tokens por chamada; com 2 ferramentas, cai para ~630 tokens.
3. **Cache limitado no qwen3.5 (modelo híbrido):** o llama.cpp só restaura checkpoints (~428
   tokens). O contexto de memória e o horário inseridos no prompt de sistema mudam a cada pergunta,
   o que força reprocessar ~1.000 tokens (**~1,8 s**). Uma pergunta repetida leva 0,16 s.
4. **Duas ou mais chamadas ao modelo por pergunta:** o agente decide usar uma ferramenta e depois
   responde. Uma pesquisa web desnecessária ("capital da França") acrescenta ~2,5 s e às vezes
   leva a resposta para o inglês.
5. A geração em si é rápida (65–77 tokens/s); o thinking já vem desligado pelo engine nativo.

Otimizações recomendadas (**nenhuma aplicada**, para não remover recursos):

| Otimização | Ganho estimado | Custo |
|---|---|---|
| Usar sempre a API do servidor, nunca a CLI, na plataforma | −3 a −5 s | nenhum |
| Agente de voz com ferramentas mínimas (ex.: think, calculator, memory_search) | −0,7 a −1 s por chamada | menos ferramentas nesse agente |
| Contexto de memória curto e posicionado depois das partes fixas | até −1,5 s | ajuste de prompt |
| Respostas curtas no modo voz (instrução de persona) | TTS proporcionalmente menor | — |
| Síntese por frase (tocar a 1ª frase já gerada) | primeira fala em ~1–2 s | desenvolvimento próprio |

### Memória (com voz carregada)

| Item | Valor |
|---|---|
| VRAM: Windows sozinho | ~1,4–1,6 GB |
| VRAM: + qwen3.5:2b (16k) | ~4,4 GB |
| VRAM: + Whisper small | **~4,84–4,89 GB de 6 GB** (folga ~1,1 GB) |
| RAM da API OpenJarvis (com Whisper e Kokoro carregados) | 1,55 → 2,1 GB ao longo de 6 turnos |
| RAM do Ollama + modelo | ~1,2–1,5 GB |
| RAM da interface Vite | ~0,65 GB |

## 7. Disco (Etapa 05)

| Item | Tamanho |
|---|---|
| `.venv` (antes 421 MB) | 2,0 GB |
| `voice-models/hf` (Whisper small + base + Kokoro-82M) | 932 MB |
| `~/jardes-stack` total | ~13 GB (era 9,6 GB) |
| Windows C: livre | 517,7 → 509,9 GiB (o `ext4.vhdx` cresceu de 131,2 para 136,4 GiB e não encolhe sozinho: inclui ~2,8 GB de datasets baixados por engano pelos testes e já apagados) |

## 8. Auditoria dos recursos nativos do OpenJarvis (Etapa 06)

Classificação pedida:
1. Existente e testado.
2. Existente, mas não configurado.
3. Existente, mas parcialmente funcional.
4. Dependente de configuração externa.
5. Dependente de serviço pago.
6. Não existente.
7. Não foi possível validar.

**Regra:** "testado" significa executado nesta máquina com dados fictícios. Um botão ou classe registrada não conta como teste.

Números do registro nativo (`jarvis registry list`): 22 agentes, 56 ferramentas, 30 canais,
5 backends de memória, 15 engines e 0 políticas de roteamento registradas.

| Recurso | Classe | Evidência / observação | Útil para |
|---|---|---|---|
| Agentes `orchestrator`, `simple` | 1 | Usados em todos os testes | Base |
| Outros agentes nativos (`native_react`, `deep_research`, `monitor_operative`, `operative`, `morning_digest`, `conductor`, `advisors`, `minions`, `archon`, `rlm`…) | 2 / 7 | Presentes no registro; não executados | `deep_research`/`monitor_operative`: cotações e monitoramento de preço (Nooo); pesquisa de mercado (Netviu) |
| Agentes `claude_code`, `opencode`, `openhands`, `baseline_cloud` | 5 | Dependem de serviços/CLIs externos | — |
| Agentes personalizados / persistentes (`jarvis agents`, `agents.db`, `AgentScheduler`) | 2 / 7 | Código e banco presentes; o servidor anuncia "Scheduler: active"; não exercitado | Agentes recorrentes por empresa |
| Orquestração de agentes (orchestrator chamando ferramentas) | 1 | Testes A–J | Base |
| Comunicação entre agentes (A2A: `a2a/` client/server/tool) | 2 / 7 | Código presente; não testado | Delegação Netviu → cliente |
| Ferramentas think, calculator, file_read, file_write, memory_store, memory_search | 1 | Etapas 04–06 | Base |
| `web_search` (DuckDuckGo via `ddgs`) | 1 | Sob EgressGuard | Fornecedores, mercado |
| Pesquisa aprofundada (`deep_research`, `jarvis research`) | 7 | Não executada (indexa fontes locais; avaliar privacidade) | Pesquisa de fornecedores e mercado |
| Navegação automatizada (`browser_*`) | 2 | `playwright` não instalado | Catálogos e preços de concorrentes |
| `http_request` | 2 | Não habilitada | APIs de fornecedores e e-commerce |
| Memória SQLite/BM25 | 3 | Ver `MEMORIA-E-APRENDIZADO.md` §11 | Cache local |
| Memória `dense`/`hybrid` (embeddings) | 2 | `faiss`/`sentence_transformers` não instalados | Busca semântica |
| Bases de conhecimento (`knowledge_search`, `knowledge_sql`, `memory_index`, `jarvis memory index`) | 2 / 7 | Não testadas | Catálogo e documentos |
| Grafo de conhecimento (`kg_add_entity`, `kg_add_relation`, `kg_query`, `kg_neighbors`) | 1 (por código) / 2 (como ferramenta) | Teste fictício: Horizonte →fornece→ Kit CG 160 com propriedades (preço atual/anterior); vizinhos corretos e sem mistura com outra entidade | Fornecedor ↔ produto ↔ cotação |
| Extração automática de fatos (`[memory] enabled`) | 3 | Teste H: fatos **errados** e JSON quebrado com o qwen3.5:2b | Não usar com o 2B |
| Integração com arquivos (`file_read`/`file_write`, sandbox `allowed_dirs`) | 1 | O modelo às vezes usa caminho relativo e falha | Planilhas de cotação |
| PDF (`pdf_extract`) | 7 | Não testado | Propostas de fornecedores |
| Skills (20 modelos nativos: `topic-research`, `web-summarize`, `knowledge-extract`, `data-analyze`, `email-draft`…; `jarvis skill`) | 2 | Arquivos em `skills/data`; `SkillRegistry` vazio até instalar | Rotinas de compras e marketing · **Auditadas em 2026-12-13: nenhuma instalada, integrada ou executada pelo Jardis** (`INTELIGENCIA-HIBRIDA.md` §24) |
| Operators (`researcher`, `news_digest`, `knowledge_curator`, `system_monitor`) | 2 / 7 | Não executados | Monitoramento contínuo |
| Workflows (`jarvis workflow`) | 2 / 7 | Não executados | Fluxos de cotação |
| MCP (cliente/servidor, `jarvis add`) | 2 | Pacote `mcp` não instalado; nenhum servidor configurado | Integrações futuras |
| Agendamento (`jarvis scheduler`) | 3 | Testado: a tarefa rodou em **simulação** ("Would execute") tanto pelo comando avulso quanto com o servidor | Usar agendamento próprio do Jardis |
| Execução em segundo plano (daemon `jarvis start`, agentes persistentes) | 1 (daemon) / 7 (agentes) | O daemon é o modo atual da API | — |
| Monitoramento contínuo (`monitor_operative`, operators) | 7 | Não executado | Preço e disponibilidade (Nooo) |
| E-mail (Gmail/Outlook/IMAP, canal `email`) | 4 | Exige contas e credenciais reais: **não conectado** (proibido nesta etapa) | Contato com fornecedores |
| WhatsApp (canais `whatsapp`, `whatsapp_baileys`; conector) | 4 / 5 | Conta e API externas; não conectado | Atendimento e fornecedores |
| Calendários (Google Calendar, Apple, `calendar_*`) | 4 | Exige OAuth; não conectado | Agenda comercial |
| Obsidian (conector `obsidian`, lê um vault local) | 3 | Testado na Etapa 08 com vault fictício: só leitura; lacunas em `OBSIDIAN.md` §5 | Vault de conhecimento (inspeção/correção) |
| Permissões (capabilities/RBAC, `allowed_dirs`, perfis de segurança) | 1 (`allowed_dirs`) / 2 (RBAC) | — | Base |
| Aprovações humanas (`queue_action`, `get_pending_actions`, `record_decision`, `approvals.db`) | 2 / 7 | Ferramentas presentes; não habilitadas | Aprovar compras e publicações |
| Auditoria (`audit.db` encadeado, traces, `egress_audit.jsonl`) | 1 | Traces usados na investigação; auditoria de saída testada | Base |
| Controle de custos por empresa | 6 | Só existe "savings" (economia local × nuvem) e orçamento interno do otimizador; **não há orçamento por empresa** | Jardis próprio |
| Roteamento de modelos (`learning/routing`: heurístico e aprendido) | 2 | Nenhuma política registrada/configurada | Local × externo por custo |
| Execução simultânea | 3 | Funciona por processo/servidor; a GPU local faz uma inferência por vez | Pool de workers |
| Recuperação após interrupção | 3 / 7 | O gerenciador de agentes limpa execuções presas ao subir; não há retomada de tarefas por passo | Fila própria do Jardis |
| Multi-tenancy | 6 | Não existe (ADR-001) | Jardis próprio |
| Voz (STT/TTS locais) | 1 | Aprovada | Home e atendimento |
| Canais pagos/externos (Telegram, Slack, Discord, Twilio…) | 4 / 5 | Não configurados | Marketing (Netviu), com autorização |
| `jarvis tunnel`, `mine`/`pearl` | ⛔ | Proibidos | — |

### Recursos gratuitos e locais aproveitáveis
Agentes orchestrator/simple/native_react/deep_research, ferramentas locais, grafo de conhecimento,
skills e operators nativos, workflows, voz (Whisper + Kokoro), web_search via DuckDuckGo, auditoria e traces, EgressGuard.

### Dependentes de serviço externo ou pago
E-mail, WhatsApp, calendários, Slack/Telegram/Discord e outros canais (contas e credenciais);
vozes pagas; agentes `claude_code`/`openhands`/`baseline_cloud`; modelos em nuvem;
otimização `jarvis optimize` (APIs pagas por padrão).

### Para Nooo e Netviu (reaproveitamento previsto)
- **Nooo:**
  - grafo de conhecimento para fornecedor ↔ produto ↔ cotação;
  - `deep_research`/`web_search` para pesquisa de fornecedores;
  - `monitor_operative`/operators para preço e disponibilidade;
  - aprovações humanas para compras;
  - `pdf_extract` para propostas.
- **Netviu (marketing para clientes):**
  - `topic-research`, `web-summarize` e `email-draft` (skills);
  - agentes de pesquisa;
  - canais sociais, só com autorização e conta da empresa atendida;
  - geração de imagem (externa/paga);
  - aprovações antes de publicar.

## 9. Etapa 06: arquivos e alterações

| Item | Situação |
|---|---|
| `4256e2ab` indicador de relevância (BM25 bruto + relativo; `source` na API) | ✅ testes da interface e tsc |
| `9f9af304` EgressGuard: termos privados tolerantes | ✅ 29 testes; 2.418 testes das suítes security/tools/server |
| `openjarvis-home/config.toml`: `context_from_memory = false`, `[memory] context_min_score = 0.01`, `enabled = false` | ✅ aplicado; vale após reiniciar a API. Voz inalterada |
| Testes e reproduções | `~/jardes-stack/tests/memoria/` |
| Ambiente isolado de testes | `~/jardes-stack/teste-memoria/` (home própria; servidor :8720 parado) |
| Backup da memória antes das alterações | `~/jardes-stack/backups/etapa06-memoria-20261129-211907/` |

## 10. Jarvis do Matheus (Etapa 07)

Instalado em `~/jardes-stack/jarvis-matheus/` (revisão `9736f3b`, MIT; branch local `jardis-local` com o commit `365de29`).
Detalhes: `JARVIS-MATHEUS.md`. Comparação: `COMPARATIVO-MOTORES.md`.

Classificação pedida na Etapa 07:
1. Existente e testado · 2. Existente, mas não testado · 3. Existente, mas necessita configuração ·
4. Parcialmente funcional · 5. Dependente de serviço externo · 6. Dependente de serviço pago · 7. Não disponível no repositório.

| Recurso | Classe | Evidência / observação |
|---|---|---|
| Servidor local (127.0.0.1:8790), início e encerramento por scripts próprios | 1 | Início 1,1 s; parada encerra o grupo de processos |
| Cérebro Claude Code via Ollama + qwen3.5:2b (alias de 32k) | 1 | Sem custo; prompt ~12,6 mil tokens |
| Cérebro Claude Code com assinatura ou API da Anthropic (modo original) | 6 | Não usado (limites da assinatura / API paga) |
| Comunicação por texto (tecla T, `/api/texto`) | 1 | Respostas de 1,8 s a 132 s |
| Português brasileiro | 4 | Persona PT-BR; o 2B às vezes usa PT-PT |
| STT pelo Faster-Whisper do OpenJarvis (adaptação local) | 1 | WAV fictício transcrito corretamente (exceto o nome inventado) |
| STT whisper.cpp local | 3 | Exige ffmpeg e baixar o modelo (~1,6 GB): não autorizado |
| STT ElevenLabs Scribe / TTS ElevenLabs (8 vozes) | 6 | Sem chave |
| TTS Kokoro `pf_dora` do OpenJarvis (adaptação local) | 1 | WAV servido pela interface |
| Microfone no navegador (segurar espaço) | 2 | Teste manual pendente do proprietário |
| Detecção do final da fala (VAD) | 7 | Não existe; push-to-talk |
| Interrupção (barge-in) | 4 | Interrompe, mas o turno seguinte recebeu a resposta antiga |
| Aviso rápido falado e frases prontas | 1 | "Um instante, Senhor." 0,3 s após a 1ª ferramenta |
| Resposta progressiva (fala no `end_turn`) | 1 / 4 | Sem síntese por frase |
| Conversa contínua (sessão aberta) | 1 | |
| Esfera animada (canvas, reage ao microfone e à voz) | 2 | Código lido; visual a confirmar no navegador |
| Histórico de conversas na interface | 7 | Só log técnico (`.estado/log.jsonl`) e transcrições do Claude Code |
| Configurações de voz (engrenagem) | 4 | No modo local, só a velocidade tem efeito |
| Memória em Markdown (`CLAUDE.md` + notas, modo `completo`) | 1 / 4 | Consulta, atualização com histórico, nova sessão e reinício ✅; criação de entidade com desvios |
| Integração com o aplicativo Obsidian | 7 | Só compatível por formato |
| Trava de confirmação (`PreToolUse`) | 4 | Bloqueia a lista negra; contornável; confirmação vale para o turno inteiro |
| Atalho `mercado.py` (moedas e bolsas) | 5 (🆓) | Não executado (sairia sem EgressGuard) |
| Atalhos `redes_resumo.py`, `isca_resumo.py` (Instagram, TikTok, YouTube) | 6 + 7 | Exigem Zernio (pago) e a skill `publicar-agendar-posts`, não publicada |
| Pré-busca por palavras (`gatilhos.json`) | 2 | Gatilhos de exemplo dependem dos atalhos acima |
| App de Mac (`app/`) | 7 nesta plataforma | Exclusivo do macOS |
| Pesquisa na internet (`WebSearch`/`WebFetch` do Claude Code) | 5 | `WebSearch` exige a API da Anthropic; bloqueados nos testes |
| Pesquisa aprofundada, navegação automatizada | 7 | Só via skills/MCP do usuário |
| Desenvolvimento de software, criação e análise de documentos | 2 | Capacidades do Claude Code; não avaliadas com o 2B |
| MCP, skills, subagentes | 3 | Nativos do Claude Code; nenhum incluído no repositório; desligados na config isolada |
| E-mail, agenda, Drive (conectores do claude.ai) | 5 + 7 | Só rótulos no código; dependem da conta do autor |
| GeraCorte, GeraGrupos, Panda Video, Supabase, TaskNotes | 7 | Rótulos de serviços pessoais do autor |
| WhatsApp, compras, cotações, negociação, fornecedores, monitoramento de preços, agendamento, workflows, comunicação entre agentes | 7 | Não existem no repositório |
| Aprovações humanas | 4 | Só a trava por voz |
| Multiusuário, multiempresa, autenticação, fila | 7 | — |

**Recursos gratuitos e locais:** servidor, interface, esfera, push-to-talk, interrupção, aviso rápido, trava, atalhos
locais, Claude Code com Ollama, voz pelo OpenJarvis.
**Pagos ou externos:** ElevenLabs (TTS e STT), assinatura ou API da Anthropic, Zernio, conectores do claude.ai, APIs de mercado (grátis, externas).
**Aproveitáveis para Nooo:** pré-busca/atalhos para respostas instantâneas de preço e estoque; padrão de vault de
fornecedores mantido pelo agente; portão de aprovação antes de ações (compras, mensagens). Nada de compras existe no repositório.
**Aproveitáveis para Netviu:** modelo de atalho de métricas de redes (`redes_resumo.py`) como referência de formato,
dependente de um provedor de dados autorizado pela empresa atendida; persona de voz configurável.

## 11. Etapa 07: arquivos, alterações e limpeza

| Item | Situação |
|---|---|
| Pendências da Etapa 06 | Reinício ✅ (stack sobe em ~20 s); portas 5710/8710/11434 ✅; voz `available` (Whisper e Kokoro `pf_dora`) ✅; memória ✅; campo `source` ✅; EgressGuard 4/4 bloqueios ✅ |
| `memory.db` principal | 5 registros fictícios (Loja Aurora, Distribuidora Sol, Comercial Horizonte, "Diga apenas: pronto.") apagados; o backup da Etapa 06 foi mantido como evidência |
| 50 mil registros do teste de desempenho | Já não existiam (`perf_*.db` não encontrados em nenhum lugar do disco); o script `tests/memoria/desempenho.py` recria quando necessário |
| `teste-memoria/` | Bancos de testes apagados; mantidos `serve.sh`, `config.toml`, `egress_policy.toml`, `egress_audit.jsonl` e logs (evidência) |
| `/tmp` | Homes temporárias dos testes pytest do OpenJarvis (incluindo 303 MB de caches de benchmark), `pytest-of-junior` e cópias temporárias do `libespeak-ng.so` apagados |
| Espaço recuperado | **459 MiB** dentro do WSL (o `ext4.vhdx` do Windows não encolhe sozinho) |
| Não apagado (não é dado de teste) | `~/jardes-stack/downloads/` (~1,6 GB de instaladores; o README permite apagar, mas exige decisão do proprietário) |
| Jarvis do Matheus | `~/jardes-stack/jarvis-matheus/` (2,6 MB), alias Ollama `jardis-jm-qwen3.5-2b-32k` (sem novos pesos) |
| Testes | `~/jardes-stack/tests/jarvis-matheus/` (cliente, 4 scripts, log real dos turnos); `tests/memoria/valida_pos_reinicio_e06.py` |
| OpenJarvis | Nenhuma alteração de código ou de configuração nesta etapa |


## 12. Etapa 08: Obsidian, arquivos e limpeza

| Item | Situação |
|---|---|
| Obsidian | 1.15.1 oficial, `winget --scope user`, `C:\Users\Junior\AppData\Local\Programs\Obsidian` (384 MB), modo restrito, sem plugins nem serviços pagos. ✅ instalado |
| Vault fictício | `C:\Users\Junior\Jardis-Vaults\Jardis` (`/mnt/c/...` no WSL): 29 notas, 82 links, git próprio, `.obsidian/graph.json` com cores por empresa. Recriável com `tests/obsidian/gerar_vault.py --recriar` |
| Conector `obsidian` + `knowledge_search` | 🟠 leitura, indexação BM25 (1,1 s para 29 notas; 19–42 s para 2.000) e recuperação ✅; lacunas: remoções/renomeações, links, filtro por empresa, conexão não persistida, sem sincronização automática, `obsidian_search_notes` sem implementação, caminho do arquivo não exposto ao modelo |
| Embeddings (`dense`/`hybrid`) | 🟡 exige o modelo `nomic-embed-text` no Ollama (não instalado; download exige autorização) |
| KG nativo (`KnowledgeGraphMemory`) | ✅ por código: 27 entidades e 77 relações tipadas projetadas do vault; não ligado ao conector |
| Aprendizado automático com o qwen3.5:2b | ❌/🟠 (`OBSIDIAN.md` §6): consulta ✅, escrita não confiável |
| Servidor de teste | `~/jardes-stack/teste-obsidian/serve.sh start\|stop [netviu]` (portas 8730/8731, homes próprias, ferramentas só locais). Bancos apagados ao final |
| Scripts e evidências | `~/jardes-stack/tests/obsidian/` (gerador, cliente, inspeção, projeção do KG, `resultados.jsonl`, `evidencias/`) |
| Removidos | Bancos dos servidores de teste, benchmarks de 2.000 notas (WSL e NTFS), pastas do teste do observador, scripts temporários do Windows |
| OpenJarvis e stack principal | **Nenhuma alteração.** A stack principal estava parada no início e continua parada; Ollama iniciado e encerrado pela etapa |

## 13. Etapa 10: fundação funcional

| Recurso | Situação | Evidência |
|---|---|---|
| Git local do Jardis (`main`, sem remoto) | ✅ | commits `1e6147b` (Etapa 09), `a1c2350`, `330d4c0` e seguintes |
| PostgreSQL exclusivo (`jardis-postgres-local`, pgvector/pg17, 127.0.0.1:55434) | ✅ | imagem já existente; volume próprio (~74 MB) |
| Migrations Drizzle `0000_fundacao`, `0001_isolamento_rls` | ✅ | aplicadas em `jardis_desenvolvimento` e `jardis_testes` |
| RLS por contexto + papéis + auditoria | ✅ | 19 testes de integração |
| Better Auth (login, sessão, sem cadastro público, limite, auditoria de entrada) | ✅ | e2e + testes HTTP |
| Configuração do proprietário sem senha padrão | ✅ testado no banco de testes; 🟠 **o proprietário real ainda precisa rodá-la** |
| Executor OpenJarvis do Jardis (:8740, home própria, agente `simple`) | ✅ | banner + logs sem ferramentas |
| Conversa real por texto (qwen3.5:2b) | ✅ | 0,4–3,3 s nos testes |
| Voz: microfone → Whisper PT-BR → resposta → Kokoro `pf_dora`, interrupção, barge-in, aviso | ✅ (navegador headless com microfone simulado) · 🟠 microfone real: teste manual |
| Indisponibilidade do motor e recuperação | ✅ | e2e |
| Inicialização centralizada (`scripts/jardis-iniciar.sh`/`parar`/`status`) | ✅ | ~49 s do zero (com build) |
| Delegações entre empresas | 🟠 tabela e RLS prontos; sem regra de negócio |
| Cadastro de usuários pelo painel, memória/Obsidian, ferramentas, agentes comerciais | 📋 |

Consumo medido (tudo do Jardis ligado, modelo e Whisper carregados): executor ~1,8 GB de RSS, `llama-server` ~1,1 GB,
Next.js ~0,16 GB, PostgreSQL ~40 MB; VRAM total 4,98 de 6 GB (inclui o Windows); RAM do WSL disponível ~3,7 GB de 9,7 GB
(com os outros projetos ativos). Disco: código 4,2 MB, `node_modules` 840 MB, `.next` 414 MB, banco ~74 MB, executor 0,3 MB.

## 14. Etapa 10: correção e otimização da voz (2026-12-02)

Causa da demora de 36,6 s (comprovada por partes, dados fictícios): Kokoro e Whisper carregados no 1º uso (~10–20 s),
resposta inteira sintetizada antes de tocar (Kokoro na CPU ≈ 0,56 s por segundo de áudio) e o aviso "Um instante"
disputando a mesma fila de síntese. Modelo: 1º token em 0,2–0,5 s (não era o gargalo).

| Medida (navegador real) | Antes | Depois |
|---|---|---|
| Voz, resposta curta: fim da fala → áudio | 3,1–3,4 s (8,6 s a frio) | 3,8 / 3,9 / 5,1 s (mín/mediana/máx), já aquecido |
| Voz, resposta média/longa | 10,8–17,3 s | 4,3–5,1 s (medianas 4,3–4,9 s) |
| Voz no Chrome 158 / Edge 158 do Windows (pergunta média) | — | 5,4–6,1 s / 5,3–6,0 s |
| "Ouvir" resposta longa: clique → áudio | 8,3–10,4 s | 2,6–4,5 s (Windows: 3,0–3,9 s) |
| Texto: primeiro trecho visível | só ao final | 0,2–1,7 s |
| OpenJarvis original, mesmo fluxo (referência) | curta 4,9 s · média 32–55 s · longa 137–191 s | — |

- Sob carga alta da CPU (outros processos: editor, outra sessão, servidores de outros projetos) os tempos sobem
  (rodada com carga ~5 em 6 núcleos: medianas 5,2–9,3 s), porque o Kokoro roda na CPU.
- Consumo (tudo ligado, modelo e voz carregados): VRAM 4,88 de 6 GB; executor ~1,8–2,1 GB de RAM, ~2,4 núcleos durante
  síntese; llama-server ~2,2 GB; Next.js ~0,2 GB; RAM do WSL disponível ~2,3 GB.
- Reconhecimento do nome com `hotwords` nativo: 12/12 (sem dica: 3/12), sem trocar "jardim" legítimo.
- Idioma: 0/100 respostas com outros alfabetos antes e 0/100 depois (problema real, mas raro); respostas suspeitas são
  marcadas (`idiomaSuspeito`) e os caracteres são removidos só da fala.
- Qualidade sonora da fala segmentada: **depende do teste manual do proprietário**.

### Ajuste final da detecção de fala (2026-12-02)

- Padrão do silêncio que encerra a fala: 0,8 s → **2 s** ("Pausado"), configurável por usuário (Rápido, Normal, Pausado,
  Muito pausado, Personalizado 0,5–5 s, Manual). Preferência no PostgreSQL (`preferencias_usuario`, migrations 0002/0003).
- Efeito na latência: o tempo entre o fim real da fala e o início da resposta aumenta na mesma medida do silêncio escolhido
  (com o padrão de 2 s, ≈ 1,2 s a mais que com 0,8 s). Quem fala sem pausas pode escolher "Rápido" ou "Normal".


## 15. Etapa 11: memória, conhecimento e conversa Geral (2026-12-03)

| Recurso | Estado | Evidência |
|---|---|---|
| Conversa Geral (texto e voz) com autorização transversal no servidor e no RLS | Testado | integração 16; e2e (Geral padrão, voz na Geral, usuário restrito recusado: HTTP 400, sem opção Geral) |
| Memória oficial PostgreSQL (entidades, fatos com histórico, relações, conflitos, outbox) | Testado | integração 1–9, 13, 17 |
| Aprendizado automático validado (`qwen3.5:2b` propõe; código ancora, resolve e grava) | Testado | integração (extrator falso) + e2e com o modelo real |
| BM25 PT-BR + tsvector + grafo; sem contaminação | Testado | integração 2, 7, 8, 9, 14/15 |
| pgvector (busca semântica) | Parcial: caminho SQL testado com gerador determinístico; **modelo de embeddings não instalado** (depende de autorização) | integração "pgvector" |
| Obsidian integrado e bidirecional (criar, corrigir, renomear, apagar → arquivar, pendências, sem ciclo) | Testado em vault temporário; vault real criado sem conhecimento | integração 10–13 e Obsidian; e2e |
| Contrato de conhecimento para agentes com delegação por escopo | Testado (consulta); proposta exercitada pelo mesmo caminho da conversa | integração "agentes" |
| Reinício sem perda de conhecimento | Testado | integração 21; reinício real do app de teste (resposta R$ 92,00 depois) |
| Contexto Jaaa | Instalado (fictício; `~/jaa` intocado) | — |

**Testes (dados fictícios, `jardis_testes`):** unidade 35/35 · integração 43/43 (19 do conhecimento) · e2e Etapa 11 15/15 ·
regressão e2e da Etapa 10 (texto e voz) 38/38. Tempos de voz (fim real da fala → áudio, já aquecido, fim da fala padrão 2 s):
curta 4,8–5,5 s (mediana 5,1) · média 6,5–6,7 s · longa 6,1–6,8 s — compatíveis com a medição da Etapa 10 somada ao +1,2 s do
silêncio padrão de 2 s (commit ad84947). Aprendizado com dado comercial: ~3–4 s de extração; recuperação ~20–40 ms.

**Arquivos novos/alterados:** ver `APLICACAO-WEB.md` §10.1. Backup do banco antes das migrações:
`~/jardes-stack/backups/etapa11-banco-20261203-052852/jardis_desenvolvimento.dump` (manter).
**Limpeza:** usuários, conversas, conhecimento e vaults temporários dos testes removidos; `jardis_testes` vazio; app de teste
(5721) encerrado. Banco de desenvolvimento: dados do proprietário preservados (1 usuário, 6 conversas, 22 mensagens), sem
conhecimento fictício. Vault `Jardis-Conhecimento`: só notas de navegação (sem dados).

## 16. Etapa 12.1: agentes, tarefas e ferramentas (2026-12-06)

| Recurso | Onde | Situação |
|---|---|---|
| Tarefas persistentes, eventos, aprovações, catálogo de agentes (RLS) | `drizzle/0007_agentes_tarefas.sql`, `src/db/tables/agentes.ts` | ✅ testado (integração + e2e) |
| Executor de tarefas (fila no PostgreSQL, recuperação, cancelamento, limites) | `src/features/agentes/lib/executor.ts` (no servidor web) | ✅ testado |
| Coordenação do modelo local (prioridade da conversa, uma chamada de agente por vez) | `src/features/motores/lib/fila-modelo.ts` | ✅ testado |
| Orquestrador (pedido → agente, empresa, entrada validada) | `src/features/agentes/lib/orquestrador.ts` | ✅ testado |
| Ferramentas do OpenJarvis (`WebSearchTool` DuckDuckGo, `_fetch_url`, `EgressGuard`, `check_ssrf`, `InjectionScanner`) por ponte | `scripts/ferramentas/openjarvis_ferramentas.py` | ✅ testado com rede real; ⚠️ depende de serviço externo (DuckDuckGo) |
| Agente Pesquisa de Fornecedores | `src/features/agentes/definicoes/pesquisa-fornecedores.ts` | ✅ testado com pesquisa real; 🟠 preço montado por JavaScript não é lido |
| Agente Análise Comercial (determinístico) | `src/features/agentes/definicoes/analise-comercial.ts` | ✅ testado |
| Aprovação humana específica | `src/features/agentes/lib/aprovacoes.ts` | ✅ mecanismo testado; nenhuma ação externa a aprovar nesta etapa |
| Incorporação segura ao conhecimento | `src/features/agentes/lib/incorporar.ts` | ✅ testado |
| Painéis Agentes e Tarefas; cartão de tarefa na conversa | `src/app/(admin)/admin/(painel)/agentes`, `tarefas` | ✅ testado (e2e) |
| Executor OpenJarvis por empresa | — | ⏳ planejado para ferramentas com credenciais (12.2+) |
| `http_request`, `pdf_tool` do OpenJarvis | — | ⏳ não usados nesta etapa |
| Navegador sem cabeça para páginas com JavaScript | — | ⏳ só com autorização |


## 17. Núcleo compartilhado Home/Admin (consolidação da Etapa 12.1, 2026-12-06)

| Recurso | Situação | Observação |
|---|---|---|
| Respostas sobre capacidades pelo registro de agentes | ✅ instalado e testado | `src/features/agentes/lib/capacidades.ts`; não cria tarefa |
| Tabelas Markdown no renderizador compartilhado | ✅ instalado e testado | dependência nova `remark-gfm` ^4.0.1 (MIT, a mesma da interface do OpenJarvis); só renderização |
| Texto e identificador do fluxo em cada evento de áudio | ✅ instalado e testado | campos `texto` e `fluxo` (retrocompatíveis); consumo na Home é da equipe Codex |
| Comparação de instruções com o mesmo modelo | ✅ script reutilizável | `scripts/diagnostico/comparar-respostas.ts` (banco de testes, dados fictícios) |
| Pesquisa geral na internet (notícias, assuntos quaisquer) | ❌ inexistente | só a pesquisa de fornecedores por agente |

## 18. Central de pesquisa, provedores, consumo e configurações (Etapa 12.1, 2026-12-10)

| Recurso | Situação | Observação |
|---|---|---|
| Central de pesquisa (`src/features/pesquisa`) | ✅ instalado e testado | Agentes usam por padrão; cache, duplicidade, EgressGuard, telemetria |
| SerpApi (Google/Bing) | 🌐 depende de serviço externo · ✅ testado com simuladores | Sem conta configurada → "Não configurado"; nenhum crédito usado nos testes |
| DuckDuckGo (ponte OpenJarvis) | 🌐 depende de serviço externo · 🟡 instável | Pode bloquear buscas automatizadas ("No results found") |
| Provedor Ollama/Qwen 3.5 2B | ✅ ativo (padrão) | Tokens não informados → "não disponível" |
| Provedor OpenAI | ✅ adaptador testado só com simuladores | Liberação exige autorização, credencial, preço com fonte e orçamento |
| Vercel AI Gateway (2026-12-11) | ✅ adaptador testado só com simuladores 🌐💲 | Um provedor para Luna, Muse Ember, Kimi etc.; saldo e custo oficial por API de conta; liberação exige credencial, autorização, preço e orçamento (`INTELIGENCIA-HIBRIDA.md`) |
| OpenAI Web Search (Responses API) | ✅ testado só com simuladores 🌐💲 | Direta ou via Gateway; URLs ancoradas nas fontes; bloqueio → central de pesquisa |
| Modelo e pesquisa por agente | ✅ | Ficha do agente; padrão Qwen local + central; teto por tarefa (migração 0010) |
| API direta Meta (Muse) e Moonshot (Kimi) | 🔵 não implementadas | Sem vantagem comprovada sobre o Gateway; Kimi K2.6 descontinuado na API direta |
| Provedores Gemini e Anthropic | 🔧 exige desenvolvimento próprio | Só contrato e configuração; Anthropic pelo SDK oficial (dependência nova) |
| Telemetria e controles financeiros | ✅ instalado e testado | `consumo_servicos`, reservas atômicas, padrão desligado e zero |
| Cofre de credenciais | ✅ instalado e testado | AES-256-GCM, máscara, só proprietário |
| Configurações → Provedores e consumo / Voz | ✅ instalado (aguarda validação manual) | `/admin/configuracoes` |
| Vozes locais pt-BR (Kokoro) | ✅ `pf_dora` (padrão), `pm_alex`, `pm_santa` | Lidas do disco; nenhuma baixada |
| Dica de vocabulário contextual no Whisper | ✅ medido (63% → 99%) | `scripts/diagnostico/avaliar_transcricao.py` |
| Isolamento de builds (`.next`/`.next-home`) | ✅ instalado e testado | `scripts/build-isolado.sh`, `servir-isolado.sh` |
| Pesquisa geral pela conversa | 🔵 planejado | Escopo futuro (`ROADMAP.md`) |

## 19. Formação profissional do agente 01 — Pesquisa de Fornecedores (2026-12-10)

| Recurso | Situação | Observação |
|---|---|---|
| Ficha profissional versionada (contrato `FichaProfissional`) | ✅ instalado e testado | Ficha 1.0.0; `/admin/agentes/pesquisa-fornecedores` |
| Competências de sourcing (`lib/sourcing/`) | ✅ testado com fontes simuladas | Interpretação, tipo, localização, contatos, duplicidades, entrega |
| Experiência aprovada (`experiencias_agentes`, migração 0009) | ✅ instalado e testado | Proposta → aprovação do proprietário; RLS |
| Limite de consultas por tarefa | ✅ instalado e testado | Configurações → Provedores e consumo |
| Avaliação profissional (`scripts/avaliacao/`) | ✅ 5 segmentos, 0 falhas | Com e sem o Qwen 3.5 2B; nenhuma consulta real |
| Qualidade em pesquisa real | 🌐 depende de serviço externo | Aguarda a validação manual com a SerpApi |
| Correções em linguagem natural pela conversa | 🔵 planejado | Hoje pela página da tarefa |
| Avaliação e reformulação limitadas (ficha 1.1.0) | ✅ testado com fontes simuladas e com a reprodução da tarefa real | `lib/sourcing/estrategia.ts` |
| Identificação empresarial e coerência de contatos | ✅ testado | `lib/sourcing/identidade.ts` |
| Resultados locais do Google (mesma resposta da SerpApi) | ✅ testado com simuladores · 🌐 depende do Google devolver o bloco | Sem consumo adicional |
| SerpApi Google Maps | ✅ implementado e testado com simuladores · 🌐 depende da franquia gratuita (aguarda validação real) | 1 pesquisa por requisição/página; mesmo limite por tarefa (ficha 1.2.0) |
| Base local de municípios do IBGE | ✅ implementado e testado (sem consulta externa por pedido) | Interpretação geográfica do agente 01 (ficha 1.3.0); regenerável pela API pública de Localidades |
| SerpApi Google Local | 🔵 avaliado, não habilitado | 1 pesquisa por requisição |
