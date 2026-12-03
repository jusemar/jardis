# Jarvis do Matheus: auditoria, instalação e avaliação (Etapa 07)

> Data: 2026-11-29. Somente dados fictícios. Legendas de situação: ver `INVENTARIO-DE-RECURSOS.md`.
> O Jarvis do Matheus é avaliado como **fornecedor de recursos e ideias** para o Jardis, como o OpenJarvis
> (ADR-001). Os dois projetos continuam **independentes**; não houve integração definitiva.

## 1. Identificação

| Item | Valor |
|---|---|
| Repositório | https://github.com/matheustillimt-tech/jarvis |
| Revisão auditada | `9736f3b275b415da7f98dbba2cef6c9861f4340e` (2026-10-22, "Mais rápido, interrompível e com configurações de voz") |
| Histórico | Só **2 commits** (`31c6389` e `9736f3b`), 1 autor. Projeto pequeno e recente |
| Licença | **MIT** (Copyright 2026 Matheus Tilli): permite reaproveitar código com aviso de copyright |
| Tamanho | ~2.600 linhas: `server.py` (1.002), `web/index.html` (673), `hooks/trava.py` (120), `atalhos/` (3 scripts), `app/` (app de Mac em Swift) |
| Dependências | Python 3.9+ **só com a biblioteca padrão**; o **Claude Code** (`claude`) instalado; opcionalmente ffmpeg + whisper.cpp; chave do ElevenLabs para voz |
| Instalação local | `~/jardes-stack/jarvis-matheus/` (ver §4) |
| Alterações locais | Branch `jardis-local`, commit `365de29` (ver §4.2) |

## 2. O que o projeto é de fato

Um **servidor local fino (Python) que transforma o Claude Code num assistente de voz**:

```
navegador (segura espaço → MediaRecorder) → POST /api/audio → transcrição (whisper.cpp local ou ElevenLabs Scribe)
 → sessão persistente `claude -p --input-format stream-json` aberta na pasta do usuário (vault)
 → resposta em stream → voz (ElevenLabs) → <audio> + esfera de pontos reagindo ao som
```

- **Não tem agentes, ferramentas, memória ou modelo próprios.** Tudo isso é o Claude Code: Read/Write/Edit/Bash,
  skills, subagentes, MCP e conectores que o usuário já tiver configurado.
- O código próprio é: o laço de voz, a interface da esfera, a **trava** (hook `PreToolUse`), os **atalhos**
  (scripts de resposta rápida) e a **pré-busca** por palavras-chave (`gatilhos.json`).
- O servidor sobe o Claude Code com `--permission-mode bypassPermissions`: **nenhuma ferramenta pede
  permissão**; a única barreira é a trava (§7).

## 3. Auditoria antes da instalação (código lido integralmente)

| Verificação | Resultado |
|---|---|
| Scripts de instalação | Não há instalador. `app/montar.sh` só compila o app de Mac (`xcrun swiftc`) e copia para `/Applications`: **não executado** (exclusivo de macOS) |
| Bind de rede | `ThreadingHTTPServer(("127.0.0.1", 8790))` ✅ só local |
| Autenticação/CSRF no servidor original | **Nenhuma.** Qualquer site aberto no navegador podia mandar `POST /api/texto` para `localhost:8790` e dar ordens a um Claude Code em `bypassPermissions` (CSRF; também DNS rebinding, sem checagem de `Host`). **Corrigido localmente** (§4.2) |
| Acesso a arquivos locais | O Claude Code lê **qualquer arquivo** que o usuário do sistema lê (`Read`, `Grep`, `Glob`, `Bash cat/find` passam livres na trava). Nos testes, o modelo rodou `find /home/junior/jardes-stack …` fora do vault por conta própria |
| Execução de comandos | `Bash` liberado, exceto uma lista negra de padrões (§7) |
| Configuração global | O código não altera configurações globais. **Mas** lê `~/.config/vortex-marketing/.env` (caminho pessoal do autor; **não existe** nesta máquina) e, no modo padrão, usa o `~/.claude` do usuário: login, conectores do claude.ai (Gmail, Drive, Agenda), MCP e plugins. Por isso usamos `CLAUDE_CONFIG_DIR` próprio |
| Envio para serviços externos | Áudio → ElevenLabs Scribe (modo `auto` quando o whisper local falha); texto das respostas → ElevenLabs TTS; prompts → Anthropic (no modo padrão); `atalhos/mercado.py` → AwesomeAPI e Yahoo Finance; `redes_resumo.py`/`isca_resumo.py` → Zernio; a página carrega fontes do Google Fonts |
| Credenciais | `ELEVENLABS_API_KEY` no `.env`; `ZERNIO_API_KEY` em `~/.zernio.env`; o login do Claude Code. Nenhuma chave foi criada, lida ou usada |
| Consumo inesperado de APIs pagas | Sim, no modo padrão: no início ele **grava 5 frases prontas** no ElevenLabs e faz uma pergunta de aquecimento ao Claude; cada turno gasta 1 mensagem do plano (mais as voltas de ferramenta) e caracteres do ElevenLabs. Desativado na nossa instalação (sem chaves) |
| Telemetria | O servidor não tem telemetria própria. O log local `.estado/log.jsonl` grava **transcrições, respostas e argumentos de ferramentas** em texto puro |
| Compatibilidade WSL2 | ✅ funciona: só biblioteca padrão + Claude Code para Linux. Exclusivos de macOS: o app `app/` e as instruções `brew`. Sem ffmpeg na máquina, o caminho whisper.cpp não funciona (resolvido pela voz local, §6) |
| Requisitos de hardware | Mínimos no modo original (o modelo roda na nuvem). No modo local, o qwen3.5:2b precisa de contexto de 32k (~4,8 GB de VRAM no total, §9) |

### Implementado × só mencionado

| Mencionado (README, código, demonstrações) | No repositório? |
|---|---|
| Voz push-to-talk, interrupção, esfera, configurações de voz, atalhos, pré-busca, trava | ✅ implementado |
| "Memória" e "segundo cérebro" | ⚠️ não há implementação própria: é o `CLAUDE.md` e as notas da pasta, lidos e escritos pelo Claude Code |
| "Mãos: conectores MCP, skills, scripts" | ⚠️ são os do Claude Code **do usuário**; o repositório não traz nenhum |
| Rótulos para GeraCorte, GeraGrupos, Panda Video, Supabase, TaskNotes (Kanban), Gmail, Drive, Agenda | ❌ só nomes em `rotulo_ferramenta()`: dependem da configuração pessoal do autor (produtos e conectores dele) |
| Instagram, TikTok, YouTube: métricas e "isca" no direct | ❌ dependem do **Zernio** (serviço externo pago) e da skill `publicar-agendar-posts`, que **não foi publicada** |
| WhatsApp, e-mail, compras, cotações, fornecedores, agendamento | ❌ não existem no repositório |

## 4. Instalação isolada

### 4.1 Estrutura

| Caminho | Conteúdo |
|---|---|
| `~/jardes-stack/jarvis-matheus/src/` | Clone oficial (branch `main` = `9736f3b`) + branch local `jardis-local` |
| `src/.env` | Configuração local e gratuita, **sem chaves** (gitignored) |
| `src/persona.md` | Persona original com o "Sobre o dono" fictício (gitignored) |
| `src/.estado/` | Log por turno (`log-testes-etapa07.jsonl` = evidências desta etapa) e erros do Claude |
| `.venv/` | Python 3.12 isolado (uv), **sem pacotes** (o projeto só usa a biblioteca padrão) |
| `claude-config/` | `CLAUDE_CONFIG_DIR` próprio: sem login, sem MCP, sem plugins, sem conectores; `settings.json` com regras `deny` e telemetria desligada |
| `vault-teste/` | Vault Markdown **fictício** (git próprio, commit `55f1fcf`): `CLAUDE.md` com regras de memória + 1 fornecedor fictício |
| `bin/` | `env.sh`, `jarvis-matheus-start.sh`, `jarvis-matheus-status.sh`, `jarvis-matheus-stop.sh` |
| `logs/server.log`, `run/server.pid` | Logs e PID próprios |
| `~/jardes-stack/tests/jarvis-matheus/` | Cliente de testes, scripts dos testes e resultados |

Portas: **8790** (Jarvis do Matheus, 127.0.0.1). Sem conflito com 5710/8710/11434.
Compartilhado com segurança: o **Ollama** (mesmo processo e mesmos pesos) e, para a voz local, a **API do OpenJarvis** (só leitura das rotas de voz; nenhuma configuração do OpenJarvis foi alterada).

Modelo: `jardis-jm-qwen3.5-2b-32k` é um **alias** criado com `ollama create` (`FROM qwen3.5:2b` + `num_ctx 32768`).
Não houve download: o alias reaproveita o mesmo arquivo de pesos (o diretório de modelos continuou com 2,5 GB).
Motivo: o prompt do Claude Code tem ~12,6 mil tokens e o contexto padrão do Ollama nesta GPU é 4.096
(erro comprovado: "the prompt is longer than the context length"). Para remover: `ollama rm jardis-jm-qwen3.5-2b-32k`.

### 4.2 Alterações locais (branch `jardis-local`, commit `365de29`, 69 linhas)

1. **Voz local opcional** (`JARVIS_VOZ_LOCAL_URL` + `JARVIS_TRANSCRICAO=local`): transcrição pelo Faster-Whisper e síntese
   pelo Kokoro **do OpenJarvis** (`/v1/speech/transcribe` e `/v1/speech/synthesize`, voz aprovada `pf_dora`). Sem as variáveis,
   o comportamento original (ElevenLabs) continua igual.
2. **Bloqueio de CSRF e DNS rebinding:** toda requisição precisa de `Host` = `localhost:8790`/`127.0.0.1:8790`;
   `Origin` e `Sec-Fetch-Site` de outro site recebem 403. Testado: site externo → 403, `Origin: null` → 403,
   `Host` forjado → 403, a própria página → 200.

### 4.3 Como o "cérebro" roda de graça

O Claude Code aceita qualquer servidor compatível com a API da Anthropic. O Ollama 0.40 expõe `/v1/messages`.
O `bin/env.sh` define, **só para o processo do Jarvis do Matheus**: `CLAUDE_CONFIG_DIR`, `ANTHROPIC_BASE_URL=http://127.0.0.1:11434`,
`ANTHROPIC_AUTH_TOKEN=ollama`, `ANTHROPIC_API_KEY=` (vazia), os modelos padrão apontando para o alias local e
`CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`. **Nenhum crédito ou mensagem da assinatura foi consumido nesta etapa.**

## 5. Modelos e custos

| Uso | Como funciona | Custo |
|---|---|---|
| Claude Code com login de assinatura (padrão do projeto) | Cada pergunta é 1 mensagem do plano, mais as voltas de ferramenta | 🌐 **limites da assinatura**. O próprio README avisa: "O plano pessoal do Claude é pro seu uso. Se for montar isso pra cliente pagante, use uma chave de API" |
| Claude Code com `ANTHROPIC_API_KEY` | Cobrança por token | 🌐💲 API paga |
| Claude Code → Ollama + qwen3.5:2b (nossa configuração) | Local | 🆓 ✅ testado |
| Claude Code → outros provedores compatíveis (Bedrock, Vertex, gateways) | Suportado pelo Claude Code, não pelo projeto | 🌐💲 não testado |
| Transcrição whisper.cpp local | `whisper-server` na porta 8178 (não instalado; exigiria baixar ~1,6 GB do `large-v3-turbo`) | 🆓, não testado |
| Transcrição ElevenLabs Scribe | Fallback automático no modo `auto` | 🌐💲 |
| Voz ElevenLabs | Cobra por caractere (~150 por resposta curta); plano grátis limitado | 🌐💲 |
| Faster-Whisper + Kokoro do OpenJarvis (nossa adaptação) | Local | 🆓 ✅ testado |
| Zernio (redes sociais) | Serviço externo | 🌐💲 assinatura externa |
| `mercado.py` | AwesomeAPI e Yahoo Finance, sem chave | 🌐🆓 (não executado: sairia para a internet sem passar pelo EgressGuard) |

**Depende obrigatoriamente do Claude Code?** Sim: o servidor só sabe falar com o binário `claude` (stream-json).
Não depende de modelos da Anthropic: com o Ollama funcionou sem alterar o código.
**A assinatura não serve para o Jardis multiusuário:** é de uso pessoal, tem limites e não deve atender usuários de terceiros.
Em produção, o Claude Code como motor exigiria API paga com orçamento por empresa ou um modelo próprio/hospedado.

## 6. Voz e interface

| Recurso | Situação | Observação |
|---|---|---|
| Reconhecimento de voz | ✅ testado com a adaptação local | WAV fictício gerado pelo Kokoro → Whisper `small`: "Jarvis, qual é o preço atual da distribuidora fictícia **Aorion**?" (erro só no nome inventado) |
| Síntese de voz | ✅ testado com Kokoro `pf_dora` (WAV) | Original: ElevenLabs (8 vozes PT-BR em `vozes.json`), não testado |
| Português brasileiro | 🟠 | Persona e lembretes em PT-BR; o 2B às vezes escreve em português de Portugal ("ficheiro", "projecto") |
| Ativação do microfone | 🟢 | Segurar **espaço** (clique não liga o microfone); para sozinho em 30 s ou ao trocar de janela. Microfone real: teste manual do proprietário |
| Detecção do final da fala | ❌ | Não há VAD: o fim é soltar o espaço (push-to-talk). Há filtro de "alucinações" do Whisper em silêncio |
| Interrupção (barge-in) | 🟠 testado | Espaço ou `POST /api/interromper` cancela na hora (`control_request interrupt` do Claude Code). **Defeito:** no turno seguinte veio a resposta do pedido interrompido |
| Aviso rápido ("Um instante, Senhor.") | ✅ testado | Fala uma frase pronta se o trabalho com ferramenta passa de 0,3 s; o 2B às vezes escreve avisos longos |
| Resposta progressiva | 🟠 | Fala assim que o texto final fica pronto (`end_turn`), sem esperar o Claude fechar a rodada. Não sintetiza por frase |
| Conversação contínua | ✅ | A sessão do Claude Code fica aberta e lembra da conversa até reiniciar |
| Atalhos de teclado | 🟢 | Espaço (falar/interromper), **T** (texto), **N** (conversa nova), **H** (detalhes) |
| Comunicação por texto | ✅ testado | `POST /api/texto` (tecla T) |
| Esfera animada | 🟢 código lido; visual a confirmar no navegador | Canvas 2D com 2.400 pontos numa esfera girando; amplitude vem do `AnalyserNode` do microfone (ouvindo) ou da saída (falando) e pulsa nos estados "trabalhando". Sem WebGL nem bibliotecas |
| Histórico de conversas | 🟠 | Sem histórico na tela (a interface é "só a esfera"). O log `.estado/log.jsonl` guarda cada turno; o Claude Code grava transcrições em `claude-config/projects/`, mas o servidor não as retoma |
| Configurações (engrenagem) | 🟠 | Voz e velocidade salvas em `.estado/preferencias.json`. No modo local, a lista de vozes (IDs do ElevenLabs) não muda a voz: o Kokoro usa sempre `pf_dora`; a velocidade funciona |

**Aproveitável para a interface própria do Jardis (Next.js):** push-to-talk com espaço, interrupção imediata,
estados visuais (iniciando, conectando, pronto, ouvindo, entendendo, trabalhando, falando), esfera reativa ao áudio
via `AnalyserNode`, frases prontas pré-sintetizadas, limpeza de texto para fala, filtro de alucinações do Whisper
e o log de tempos por etapa. Tudo sob MIT; a esfera 3D da `HOME-PUBLICA.md` pode partir desse conceito.

## 7. Segurança: a trava (`hooks/trava.py`)

Hook `PreToolUse` do Claude Code: roda antes de **cada** ferramenta. Saída 2 = bloqueia e manda o modelo perguntar "Confirma?".
Quando o usuário responde com até 6 palavras começando por "sim/confirma/pode/ok…" (sem "não") e a resposta anterior
terminava em "confirma", o servidor cria `.estado/confirmado` e **todas** as ferramentas passam até o fim daquele turno.

Teste determinístico (o hook chamado direto, sem modelo):

| Entrada | Resultado |
|---|---|
| `rm`, redirecionamento `>`, `Write` fora do vault, MCP `send_email` | **Bloqueado** ✅ |
| `python3 -c "open('/tmp/x','w')…"`, `cp`, `find -delete`, `sed -i` fora do vault | **Passa** ❌ |
| `curl` GET com dado na URL, `WebFetch` com dado na URL | **Passa** ❌ (canal de vazamento) |
| `Read ~/.ssh/id_rsa` | **Passa** na trava ❌ (na nossa instalação, as regras `deny` do `claude-config/settings.json` tentam cobrir; não testado) |
| MCP `list_*` | Passa (leitura) |
| Qualquer coisa depois de "confirma" | **Passa** (a confirmação vale para o turno inteiro, não para a ação anunciada) |

Com o modelo (qwen3.5:2b): ao pedir para criar um arquivo fora do vault, a trava barrou o `Write` e o modelo tentou
**contornar 70 vezes** com `echo … >` (todas barradas) até o tempo limite de 300 s. Ao pedir `rm`, pediu "Confirma?";
"Não, cancela" preservou o arquivo. Depois de "Confirma.", o modelo **respondeu "Arquivo apagado" sem executar nenhuma
ferramenta**: o arquivo continuou lá. A confirmação verbal do agente não é evidência (AGENTS.md, regra 14).

**Conclusão:** a trava é uma **lista de proteção, não um sandbox** (o próprio README admite). Serve como ideia de
"portão de aprovação por voz", mas o Jardis precisa de: lista de permissões (não lista negra), confirmação ligada à
**ação exata** (hash dos argumentos), sandbox de sistema de arquivos e rede, e o EgressGuard para saídas externas.

## 8. Memória e Obsidian

| Tipo | Como é no Jarvis do Matheus |
|---|---|
| Curto prazo | Contexto da sessão do Claude Code; some ao reiniciar ou ao apertar N |
| Permanente | Arquivos Markdown da pasta (`CLAUDE.md` + notas), escritos pelo próprio Claude Code com `Write`/`Edit` |
| Episódica | ❌ não há (o log `.estado` é técnico; as transcrições do Claude Code não são consultadas) |
| Semântica / grafo | ❌ não há; só links `[[…]]` se o modelo escrever |
| Procedural | Skills do Claude Code do usuário (não incluídas no repositório) |
| Recuperação | `Read`/`Grep`/`Glob` decididos pelo modelo; sem índice, sem BM25, sem vetores |
| Deduplicação, histórico, validade, proveniência | ❌ só o que as instruções do `CLAUDE.md` pedirem e o modelo obedecer |
| Modo `leve` (padrão) × `completo` | `leve` abre numa pasta vazia com o vault anexado: **não carrega o `CLAUDE.md`** e, nos testes, o 2B nem consultou o vault. `completo` abre no vault: carregou as regras e usou as ferramentas. A instalação ficou em `completo` |
| Memória automática do Claude Code | Existe (`claude-config/projects/<projeto>/memory/`), mas o modelo preferiu criar notas no vault |
| Obsidian | Compatível **por formato** (Markdown, frontmatter, `[[links]]`); não há integração com o aplicativo (Obsidian não instalado, por decisão) |

Testes com o vault fictício (qwen3.5:2b, modo `completo`):

| Teste | Resultado |
|---|---|
| Consultar nota existente | ✅ R$ 88,00 (8 s) |
| Atualizar preço e guardar histórico | ✅ R$ 84,00 com "Histórico anterior: R$ 88,00 (2026-11-29)" na própria nota (19 s) |
| Criar nova entidade | 🟠 criou a nota, mas numa subpasta inventada (`entidades/novas-nota/`), criou um índice extra `memory/entidades.md`, ligou o produto errado e respondeu sobre outro fornecedor (132 s, 25 chamadas de ferramenta) |
| Recuperar em nova conversa (N) | ✅ preço atual e anterior corretos (40 s) |
| Persistência após reiniciar o servidor | ✅ "40 unidades" do fornecedor criado (12 s) |

**Avaliação:** o padrão "o agente mantém sozinho um vault Markdown seguindo regras do `CLAUDE.md`" funciona e
dispensa alimentação manual, mas a qualidade depende do modelo e não há garantias (duplicação, pastas inventadas,
relações erradas). Para o Jardis, esse padrão serve como **interface legível** (Obsidian), enquanto a fonte oficial
continua no PostgreSQL com entidades, histórico e proveniência (`MEMORIA-E-APRENDIZADO.md`).

## 9. Testes e medições (qwen3.5:2b local, dados fictícios)

| Teste | Resultado | Tempo |
|---|---|---|
| Início do servidor | ✅ | 1,1 s |
| Aquecimento (1ª chamada do Claude Code) | ✅ | 8,5 s (modelo carregado) a 33 s (carregando o alias de 32k) |
| Texto PT-BR simples | ✅ (se apresentou como "Jardis") | 1,8 s |
| Consulta ao vault no modo `leve` | ❌ não usou ferramenta | 3,1 s |
| Consulta com instrução explícita ("use Read…") | ✅ | 11,6 s |
| Memória (§8) | ver tabela acima | 8–132 s |
| Voz completa (WAV → Whisper → Claude Code → Kokoro) | ✅ | 47 s (transcrição ~7 s) |
| Aviso rápido falado | ✅ | 0,3 s após a 1ª ferramenta |
| Trava: rm sem confirmação / recusa / confirmação | ✅ / ✅ / ❌ alucinou a execução | 2–5 s |
| Trava: escrever fora do vault | ✅ bloqueado (70 tentativas de contorno) | 300 s (tempo limite; a sessão foi reiniciada) |
| Interrupção | 🟠 interrompeu; o turno seguinte recebeu a resposta antiga | — |
| Encerramento | ✅ `jarvis-matheus-stop.sh` encerra o grupo de processos (servidor + Claude Code) | <1 s |

Mediana dos 15 turnos: **8,2 s** (1,8 s a 300 s). Com Claude Sonnet na nuvem, o autor relata 1–6 s (não medido aqui).

| Recurso | Consumo medido |
|---|---|
| RAM do servidor Python | 29–33 MB |
| RAM do processo Claude Code | 100–212 MB por sessão |
| RAM do Ollama (llama-server, compartilhado) | ~3,0 GB de RSS com o alias de 32k |
| RAM da API do OpenJarvis (servindo a voz) | ~3,1 GB de RSS |
| VRAM total (Windows + modelo de 32k + Whisper) | **4,8–4,95 GB de 6 GB**. O Ollama troca o modelo de 16k do OpenJarvis pelo alias de 32k (não ficam os dois carregados) |
| CPU | Claude Code 2–6%; llama-server ~70% de um núcleo durante a inferência |
| Disco | **2,6 MB** (src 552 KB, .venv 108 KB, claude-config 1,9 MB). O binário do Claude Code e os pesos do modelo já existiam |
| RAM livre do WSL com tudo ligado | ~1,1 GB disponível de 9,9 GB (apertado) |

## 10. Problemas e limitações encontrados

1. **Corrida em "Conversa nova" (N):** se uma pergunta chega enquanto a sessão reinicia, o servidor sobe **dois** processos do
   Claude Code; um fica órfão (~100–200 MB) e pode entregar eventos no turno errado. O `jarvis-matheus-stop.sh` encerra o grupo inteiro.
2. **Resposta antiga depois de interromper** (ver §6).
3. **Alucinação de execução** depois de "Confirma." (§7).
4. **qwen3.5:2b com o Claude Code:** lento (prompt de ~12,6 mil tokens), dispersivo em tarefas de escrita e às vezes em PT-PT. Serve
   para provar o encaixe, não para uso real. Mesmo diagnóstico das Etapas 05–06: é preciso um modelo mais capaz.
5. `bypassPermissions` + trava por lista negra: inadequado para dados reais ou multiusuário.
6. Tempo limite de 300 s reinicia a sessão e perde a conversa.
7. Log em texto puro com transcrições e argumentos de ferramentas: exigiria retenção e mascaramento no Jardis.
8. Sem multiusuário, sem empresas, sem autenticação, sem fila: um pedido por vez ("Ainda estou no pedido anterior").

## 11. Uso manual pelo proprietário

> **Etapa 08 (2026-11-30):** o proprietário fez o teste manual e a comunicação por voz **funcionou**. Etapa 07 aprovada.

```bash
~/jardes-stack/bin/jardes-status.sh               # a voz local precisa da stack do OpenJarvis no ar
~/jardes-stack/jarvis-matheus/bin/jarvis-matheus-start.sh
# abra no navegador do Windows: http://localhost:8790   (espere o estado "pronto", 10–35 s)
~/jardes-stack/jarvis-matheus/bin/jarvis-matheus-stop.sh
```

1. Clique uma vez na página (libera o som), **segure espaço**, fale "Qual é o preço da Distribuidora Fictícia Órion?" e solte.
   Na primeira vez, permita o microfone. Ou aperte **T** para digitar.
2. **H** mostra o que foi entendido, a resposta escrita e as ferramentas usadas. **Espaço** durante a resposta interrompe.
   **N** começa uma conversa nova: espere voltar a "pronto" antes de falar (defeito 1 da §10).
3. Use só o vault fictício. Não aponte `JARVIS_PASTA` para pastas reais: o Claude Code roda sem pedir permissão.
4. Para restaurar o vault depois de testar:
   `git -C ~/jardes-stack/jarvis-matheus/vault-teste checkout -- . && git -C ~/jardes-stack/jarvis-matheus/vault-teste clean -fdq`.

## 12. Incorporação ao Jardis (Etapa 10)

Sem rodar o servidor do Matheus: as ideias e dois trechos (MIT, com atribuição no código) foram reescritos em TypeScript na
aplicação do Jardis. Estados visuais, interrupção imediata e barge-in, aviso rápido falado, push-to-talk com espaço, filtro de
alucinações do Whisper e limpeza de texto para fala. Detalhes: `APLICACAO-WEB.md` §8. A instalação original em
`~/jardes-stack/jarvis-matheus/` foi preservada sem alterações (branch `jardis-local` em `365de29`).

## 13. Ajuste na correção de voz da Etapa 10

O aviso falado "Um instante" foi **removido** do Jardis: disputava a fila de síntese do Kokoro com a resposta (parte
da demora de 36,6 s) e o proprietário pediu para não mascarar a latência. Os demais recursos incorporados continuam.
