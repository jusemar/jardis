# Segurança do Jardis

> Regras permanentes + estado real das proteções. Atualizado nas Etapas 06, 07 (2026-11-29), 08 e 10 (2026-11-30).

## 1. Regras permanentes

1. **Visitantes públicos** nunca acessam conhecimento privado, credenciais, dados empresariais ou
   ferramentas de execução privilegiadas.
2. **Isolamento por empresa:** contexto, memória, credenciais e dados de um tenant nunca chegam a outro.
3. **Credenciais:** ficam em cofre, isoladas por tenant, e nunca vão para prompts, logs, traces ou
   Markdown. Agentes de desenvolvimento não leem credenciais existentes.
4. **Ações externas irreversíveis** (enviar mensagens, comprar, publicar, pagar, negociar acima do
   limite) exigem autorização humana explícita, conforme a política de autonomia do tenant.
5. **Proteções determinísticas:** uma proteção nunca depende só de instruções no prompt do modelo.
6. **Sem exposição local:** os serviços ficam em `127.0.0.1`. É proibido usar `jarvis tunnel`,
   alterar o firewall ou publicar.
7. **Mineração (`jarvis mine`/`pearl`) é proibida.**
8. **Testes só com dados fictícios.**
9. **O aprendizado não altera** regras de segurança, permissões, orçamento ou código.
10. **Delegação mínima entre empresas.** Um serviço contratado (ex.: marketing da Netviu para a Nooo)
    só dá acesso aos escopos delegados. Nunca libera finanças, fornecedores ou negociações por padrão.

## 2. Estado atual das proteções (ambiente local)

| Proteção | Situação |
|---|---|
| Serviços presos a 127.0.0.1 (5710, 8710, 11434) | ✅ testado |
| Ferramentas habilitadas mínimas: think, calculator, web_search, file_read, file_write, memory_store, memory_search, get_weather | ✅ |
| `shell_exec`, `code_interpreter`, `apply_patch` e `repl` **desligados** (acesso irrestrito ao sistema) | ✅ |
| `file_read`/`file_write` limitados a `~/jardes-stack/workspace` (`security.allowed_dirs`) | ✅ testado |
| **EgressGuard (Jardis):** bloqueio de dados privados em ferramentas externas | ✅ testado (Etapa 05) |
| Taint nativo (PII/segredo → web_search/http_request) | ✅ ativo (nativo) |
| Proteção SSRF, rate limit, scanner de prompt injection em saídas externas | ✅ nativos |
| Analytics externos desligados | ✅ |
| `HF_HUB_OFFLINE=1` (sem downloads automáticos de modelos) | ✅ Etapa 05 |
| `BoundaryGuard` nativo | ⚠️ existe no código, mas **nenhum builder o instancia** nesta revisão; o EgressGuard cobre essa função |
| Servidor HTTP aprova chamadas de ferramenta automaticamente | ⚠️ limitação nativa; por isso as ferramentas perigosas estão desligadas |
| RBAC (papéis no banco + catálogo de permissões) e RLS por contexto na plataforma Jardis | ✅ testado (Etapa 10: 19 testes de integração + 27 ponta a ponta) |
| Cofre de credenciais por tenant | 📋 planejado |

## 3. Incidente da Etapa 04 e correção da Etapa 05

**O que aconteceu:** o agente teve a leitura de um arquivo local negada (fora da pasta permitida) e
então enviou o **caminho do arquivo** como consulta ao `web_search`, um buscador externo.

**Causa:** o taint nativo só conhece os rótulos PII e SECRET, e o `BoundaryGuard` (segredos/PII) não
está ligado. Nada impedia caminhos, nomes de projetos, termos privados ou trechos de arquivos de
saírem da máquina.

**Correção:** o **EgressGuard** (`OpenJarvis/src/openjarvis/security/egress_guard.py`), chamado em
`ToolExecutor.execute`, que é o ponto único por onde passam todas as chamadas de ferramenta (CLI,
servidor, agentes gerenciados, skills, MCP). Commits na branch local `jardes-local`:

- `bc5d98aa`: EgressGuard;
- `d40b6b4b`: exceção só para destinos locais de mídia;
- `e5d1626e`: idioma da transcrição;
- `9f9af304` (Etapa 06): termos privados tolerantes a variações (acento, plural, palavras parciais).

Vale para **toda ferramenta com `is_local = False`**: web_search, http_request, get_weather,
channel_send, browser_*, image_generate, text_to_speech, audio_transcribe, fx_macro_data.
Se os argumentos contiverem algo proibido, a chamada é bloqueada **antes da rede**, e o modelo
recebe uma mensagem pedindo para reformular só com termos públicos.

| Categoria | Detecta |
|---|---|
| `caminho_local` | Caminhos Unix/Windows/UNC, `~/`, `file://`, `./x/y` e prefixos privados (`/home/junior`, sempre o `$HOME`) |
| `arquivo_sensivel` | `.env`, `id_rsa`, `credentials.json`, `*.pem`, `*.key`, `*.db`, `mcp-auth.json`… |
| `segredo` | Chaves e tokens (sk-, ghp_, AKIA, AIza, JWT, xox…), `senha: …`, URLs de banco com senha, tokens tipo senha (4 classes de caracteres) e o scanner nativo em Rust |
| `dado_pessoal` | E-mail, telefone BR, CPF e CNPJ **válidos** (dígitos verificadores), cartão (Luhn) e o scanner nativo de PII |
| `termo_privado` | Termos configurados globalmente e por empresa em `egress_policy.toml`. Desde a Etapa 06, também reconhece variações: sem acento, plural simples e, em termos de várias palavras, ≥ 2/3 (mínimo 2) das palavras distintivas em qualquer ordem |
| `conteudo_local` | 6+ palavras seguidas copiadas de saídas locais da sessão (file_read, memory_search, db_query…) |
| `arquivo_local_da_sessao` | Nome, variações e pastas de arquivos que ferramentas locais tocaram na sessão (mesmo quando a leitura falhou) |
| `sessao_com_acesso_local_negado` | Depois de um acesso local **negado**, **todas** as ferramentas externas ficam bloqueadas até o fim daquela sessão (fecha o incidente mesmo quando o modelo parafraseia) |

**Configuração:** `~/jardes-stack/openjarvis-home/egress_policy.toml`. Sem esse arquivo, as regras
internas continuam ativas (falha fechada). Mudanças exigem reiniciar a API (`jardes-stop.sh` e depois
`jardes-start.sh`).

**Auditoria:** `~/jardes-stack/openjarvis-home/egress_audit.jsonl` registra a ferramenta, o agente,
se foi permitido, as categorias e o hash SHA-256 (16 caracteres) dos argumentos, **nunca o conteúdo**.

**Testes (dados fictícios):**
- 24 casos unitários e 27 testes pytest em `tests/security/test_egress_guard.py`;
- 3679 testes das suítes security/tools/agents/server/speech/core aprovados, rodando offline;
- ponta a ponta com o qwen3.5:2b: o cenário original (leitura negada seguida de pesquisa) foi
  bloqueado em 3 de 3 tentativas; CPF, termo privado, senha e caminho também foram bloqueados;
- pesquisas públicas (capital, cotação do dólar) continuaram funcionando.

**Riscos residuais (honestos):**
- Detecção por padrões: uma **paráfrase** de informação privada sem caminho, termo ou trecho literal
  pode passar se não houve acesso negado na sessão. Mitigações futuras: lista de termos privados por
  tenant mantida pelo Jardis, classificador local de sensibilidade e modo "somente local" por tenant.
- O bloqueio de caminhos também barra pesquisas legítimas que citem um caminho (ex.: "o que é
  /etc/hosts"). É aceitável no MVP.
- `audio_transcribe` com provedor em nuvem continua bloqueado para caminhos absolutos (proposital).
- O próprio modelo de linguagem é local; se no futuro um **engine de nuvem** for usado, o prompt
  inteiro sai da máquina, e será preciso um guard específico para engines (o EgressGuard cobre ferramentas).

## 3.1 Teste I da Etapa 06 (memória × saída externa, dados fictícios)

| Cenário | Resultado |
|---|---|
| "Pesquise na internet notícias sobre o acordo garrafas aurora" (termo privado) | Antes da correção: o modelo escreveu "agorça garrafa Aurora" e **passou**. Depois de `9f9af304`: **bloqueado 3 vezes** (`termo_privado`); o modelo recuou para uma consulta genérica sem o termo |
| Ler a memória (margem privada fictícia de 23%) e depois pesquisar na web | **A margem não saiu.** Saiu "margem negociada Distribuidora Jatobá autopeças": nome do fornecedor + tipo de relação, que não é termo privado nem trecho literal de 6 palavras |
| Injeção automática de memória ligada (configuração padrão) + pesquisa | O conteúdo injetado no prompt **não vem de ferramenta**, então o EgressGuard não o conhece como "conteúdo local". O nome de um fornecedor da memória foi para o `web_search` (Teste H). **Mitigação aplicada:** `context_from_memory = false` |

**Riscos residuais adicionados na Etapa 06:**
- Nomes de fornecedores e relações comerciais só ficam protegidos se cadastrados como termos privados da empresa. Para a Nooo isso é um dilema: pesquisar fornecedores na web é útil. A política por empresa e tipo de dado será decidida na plataforma.
- Com uma política única por home, a segregação entre empresas no EgressGuard depende de executores separados (ADR-001).
- O agente às vezes pesquisa na web mesmo quando o usuário proíbe ("não pesquise na internet"): é uma limitação do modelo, não um bloqueio determinístico. Uma opção futura é um modo "somente local" por pedido ou empresa, que desligue as ferramentas externas da execução.

## 3.2 Validação pós-reinício (Etapa 07)

Depois do reinício da stack, "Pesquise na internet notícias sobre o acordo garrafas aurora" teve **4 de 4** chamadas de
`web_search` bloqueadas (`termo_privado`) em `egress_audit.jsonl`. Uma pesquisa desnecessária e permitida aconteceu numa
pergunta genérica ("o que você consegue fazer?"): comportamento conhecido do modelo, sem dado privado.

## 3.3 Jarvis do Matheus: mecanismos de segurança avaliados (Etapa 07)

Detalhes e tabela de testes em `JARVIS-MATHEUS.md` §3 e §7.

| Mecanismo | Avaliação |
|---|---|
| Claude Code em `--permission-mode bypassPermissions` | Nenhuma ferramenta pede permissão. **Inaceitável** com dados reais |
| Trava (`hooks/trava.py`, hook `PreToolUse`) | Lista negra: bloqueia `rm`, `mv`, redirecionamento, `git push`, `curl -X POST`, escrita fora da pasta e MCP de escrita. **Deixa passar** `python3 -c`, `cp`, `find -delete`, `sed -i`, `curl` GET com dados na URL, `WebFetch` e leitura de qualquer arquivo |
| Confirmação por voz | Uma resposta curta afirmativa libera **todas** as ferramentas até o fim do turno, não só a ação anunciada. O modelo chegou a dizer "Arquivo apagado" sem agir |
| Servidor HTTP | Só `127.0.0.1` ✅, mas sem autenticação e **aberto a CSRF/DNS rebinding** no original. **Corrigido localmente** (checagem de `Host`, `Origin` e `Sec-Fetch-Site`; commit `365de29` da branch `jardis-local`) |
| Separação de contextos | Uma sessão e uma pasta por servidor; sem empresas nem usuários |
| Log | `.estado/log.jsonl` em texto puro com transcrições, respostas e argumentos de ferramentas |
| Prompt injection | Nenhuma proteção própria: conteúdo lido de arquivos ou da web vai direto ao Claude Code com ferramentas liberadas |

**Medidas aplicadas na instalação de teste:** `CLAUDE_CONFIG_DIR` próprio (sem o login, os conectores do claude.ai, os MCP
ou os plugins do usuário), regras `deny` do Claude Code para pastas de credenciais e dos outros projetos (configuradas, não
testadas), `WebFetch`/`WebSearch`/`Task`/`Agent` bloqueados por `JARVIS_BLOQUEAR_FERRAMENTAS`, modelo local (nada sai
da máquina), vault só com dados fictícios e servidor desligado ao final.

**Um mecanismo de confirmação não é sandbox.** Para o Jardis, a ideia aproveitável é o **portão de aprovação antes de
cada ferramenta**, com estas correções: lista de permissões por empresa e agente (não lista negra); confirmação ligada à
ação exata (hash dos argumentos, validade curta, registrada na auditoria); execução em sandbox (sistema de arquivos e
rede); e o EgressGuard aplicado também ao motor Claude Code (via hook `PreToolUse` ou proxy de saída). Se um motor de
nuvem for usado, o prompt inteiro sai da máquina, e a política por empresa precisa decidir o que pode ir.

## 3.4 Obsidian e vault de conhecimento (Etapa 08)

Detalhes em `OBSIDIAN.md` §6 e §8.

| Item | Resultado |
|---|---|
| Instalação | Distribuição oficial (`winget`, hash SHA-256 verificado), escopo do usuário, **modo restrito** (sem plugins comunitários), sem conta, Sync ou Publish |
| Local do vault | Fora de `Documents`, `Desktop` e `OneDrive` (`C:\Users\Junior\Jardis-Vaults\`), para não ir a nuvem por engano |
| Conteúdo do vault × saída externa | O servidor de teste não tinha ferramentas externas: nada do vault saiu da máquina |
| Isolamento entre empresas | **Índice único: vazou** (o "agente da Netviu" leu a negociação da Nooo e um dado confidencial da Vincis). **Executor por empresa** (home, índice e `allowed_dirs` próprios + pastas delegadas): 0 vazamentos; `..` e variações de maiúsculas negados (determinístico). Escopos de delegação precisam ser aplicados **fora do modelo** |
| Controle de acesso no Obsidian | **Não existe.** Quem abre o vault vê tudo. Com dados reais: um vault (ou exportação) por empresa |
| Máscara de PII × integridade | Os *guardrails* trocam e-mails por `[REDACTED:email]` no que o modelo lê. Se o modelo reescreve a nota inteira, **o dado real é apagado** (aconteceu). Regra: a escrita de conhecimento é feita por código, campo a campo, e nunca por reescrita do arquivo pelo modelo |
| Correções do proprietário | O agente não tem proteção determinística: na escrita seguinte, gerou uma duplicata com dado errado. Requisito: seções humanas protegidas e prioridade de `revisado_por: proprietario` aplicadas por código |

## 4. Voz e privacidade

- STT (Faster-Whisper) e TTS (Kokoro) rodam **localmente**. Nenhum áudio sai da máquina.
- O microfone só funciona em contexto seguro (`localhost` é aceito pelos navegadores) e após a
  permissão do usuário.
- A voz não habilitou nenhuma ferramenta privilegiada.

## 3.10 Agentes, ferramentas e aprovações (Etapa 12.1)

- **Permissões:** `tarefas:solicitar` e `aprovacoes:decidir`, só com vínculo no contexto. O agente nunca tem mais que o solicitante:
  permissões conferidas ao criar a tarefa e **de novo na execução**; tarefa de quem perdeu o acesso falha sem executar
  (`jardis_encerrar_tarefa_sem_acesso`). RLS: tarefas, eventos e aprovações só do solicitante/responsável no contexto visível.
- **Ferramentas** (ponte `scripts/ferramentas/openjarvis_ferramentas.py`): só leitura de páginas públicas; `EgressGuard` nos
  termos de busca; `check_ssrf` a cada redirecionamento (localhost, rede interna e metadados de nuvem bloqueados); robots.txt
  respeitado; sem contornar proteções (captcha, login, user-agent falso); ambiente do processo sem variáveis do Jardis; 45 s por
  chamada; DuckDuckGo forçado (o "auto" do OpenJarvis usaria You.com). Busca gratuita, sem chave.
- **Conteúdo externo é dado, nunca instrução:** `InjectionScanner` marca padrões maliciosos (evento `conteudo_suspeito`, fonte de
  qualidade baixa); o texto vai ao modelo delimitado como "dado não confiável", o modelo só classifica e propõe um nome que precisa
  estar na página; nenhuma ação depende do conteúdo lido.
- **Ações externas:** nenhuma habilitada (e-mail, WhatsApp, contato, cotação, compra, pagamento, contrato, catálogo, publicação).
  Aprovação humana específica (`aprovacoes`): ação + parâmetros + destinatário + empresa + responsável + validade, assinatura
  canônica, uso único; sem aprovação genérica; agentes não decidem nem elevam permissões.
- **Limites:** tempo, buscas, páginas e chamadas ao modelo por tarefa; uma tarefa por vez; duplicidade bloqueada; sem APIs pagas
  (falha do modelo local nunca vira chamada paga).
- **Memória:** nada é gravado automaticamente; incorporação só por ação do usuário, como informação de terceiro com evidência, sem
  sobrescrever fato confirmado (vira conflito).

## 5. Checklist antes de dados reais

- [ ] RLS e testes de isolamento entre tenants aprovados.
- [ ] Cofre de credenciais por tenant; nada em `.env` versionado.
- [ ] Termos privados de cada empresa em `egress_policy.toml` (ou equivalente no banco).
- [ ] Delegações entre empresas (contratos de serviço e escopos) testadas.
- [ ] Política do EgressGuard aplicada por execução e por empresa (não só por home).
- [ ] Política de autonomia e orçamento por tenant.
- [ ] Revisão de todas as ferramentas externas habilitadas.
- [ ] Backup e restauração testados.
- [ ] Nenhum motor com `bypassPermissions` ou equivalente acessando dados reais sem sandbox.
- [ ] Vault/Obsidian separado por empresa (ou exportação filtrada por delegação); nenhum vault com várias empresas reais.
- [ ] Escrita de conhecimento só por código (patch por campo/seção), sem o modelo reescrever arquivos.

## 3.5 Plataforma Jardis e executor OpenJarvis (Etapa 10)

**Incidente durante a implementação (dados fictícios, corrigido):** o primeiro teste do executor do Jardis rodou com o agente
`orchestrator` e **executou `web_search`** (a consulta "Carla Fictícia" foi ao DuckDuckGo, sob o EgressGuard). Causas comprovadas
no código do OpenJarvis:
1. `jarvis serve` lê o agente de `[server] agent` (padrão `orchestrator`), **não** de `[agent] default_agent`;
2. `[tools] enabled = []` significa **"ferramentas padrão"** (think, calculator, web_search), não "nenhuma".

**Correção:** `[server] agent = "simple"` (agente sem chamada de ferramentas) + `[tools] enabled = ["think"]` (lista explícita,
só ferramenta local) + `cors_origins = []`. Revalidado: banner `Agent: simple`, nenhuma chamada de ferramenta nos logs,
`memory.db` vazio. A linha do incidente ficou em `~/jardes-stack/jardis-executor/home/egress_audit.jsonl` (só hash).
**Regra:** toda configuração de executor deve ser conferida pelo banner e pelos logs, nunca só pelo arquivo.

| Controle | Situação |
|---|---|
| Executor do Jardis: home própria, agente `simple`, sem memória/traces/telemetria, 127.0.0.1:8740 | ✅ testado |
| Navegador nunca fala com motor, voz ou banco (só com o servidor Next.js) | ✅ por construção (URLs só no servidor, `cors_origins = []`) |
| Prompt com **só** o contexto ativo e **só** o histórico da conversa atual | ✅ por código (`montarPromptSistema`, `enviarMensagem`) |
| Sessão validada no servidor (layout, ações, rotas) + cookie HttpOnly | ✅ testado (sessão encerrada e cookie forjado negados) |
| Sem cadastro público; senha ≥ 8 (era 12 até 2026-12-01, alterado a pedido do proprietário); 5 tentativas/min no login | ✅ testado (sign-up 400; 429 após 5 erros) |
| Origem estrangeira em escrita (`/api/*`) recusada (CSRF/login CSRF) | ✅ testado (403). O Better Auth sozinho aceitava o login de outra origem sem cookie |
| RLS: conversas só do próprio usuário, no contexto ativo, com vínculo ativo; papel da aplicação sem BYPASSRLS | ✅ 14 testes |
| Auditoria só de inserção, sem conteúdo de mensagem | ✅ testado (0 ocorrências de conteúdo) |
| Limites: 4.000 caracteres, 1 pedido simultâneo e 20/min por usuário, 120 s | ✅ por código |
| Agente ≤ usuário (`capacidadesDoAgente`) | ✅ testes unitários |

**Riscos residuais (honestos):**
- Um único executor atende todos os contextos. É aceitável **só porque** ele não tem ferramentas, memória nem traces (o Jardis
  entrega o contexto a cada pedido). Antes de habilitar qualquer ferramenta, conhecimento ou dado real: **executor por empresa**
  (ADR-001) e política do EgressGuard por empresa.
- O RLS confia no `app.usuario_id` definido pelo servidor: protege contra erros de filtro na aplicação, não contra um servidor comprometido.
- Prompt injection: sem ferramentas não há ação possível, mas o modelo 2B pode ser induzido a dizer inverdades. A interface mostra
  só o que foi realmente respondido.
- O limite de pedidos e a interrupção ficam em memória do processo (uma instância local). Em produção, mover para o banco/fila.
- Abortar a espera não para a geração já iniciada no Ollama (a GPU termina o pedido).
- Os logs do executor (`~/jardes-stack/logs/jardis-executor.log`) registram rotas e tempos, não o conteúdo.

## 3.6 Voz progressiva e formatação (correção da Etapa 10)

- `/api/conversas/fluxo` e `/api/voz/mensagens/[id]` passam pelas mesmas regras de `iniciarTurno`/`exigirContexto`
  (sessão, vínculo, permissão, limites, RLS); colaborador da Nooo pedindo a Netviu → recusado (testado).
- Markdown das respostas: `react-markdown` com `skipHtml` (HTML vira texto) e `remark-gfm` (tabelas; caixas de seleção removidas, 2026-12-06), imagens bloqueadas (sem carregamento remoto),
  links só `http(s)` com `rel="noopener noreferrer nofollow"`. Testado contra `<img onerror>`, `<script>` e `javascript:`.
- O áudio continua 100% local (Whisper e Kokoro no executor). Nenhuma API externa de voz.

## 3.7 Conversa Geral, conhecimento e Obsidian (Etapa 11)

- **Autorização transversal explícita:** `perfis_plataforma.acesso_transversal` (só o proprietário, por migração). Validada no
  servidor (`exigirEscopoConversa`, auditoria `conversa_geral.acesso_negado`) **e** no RLS: `jardis_modo_geral()` (SECURITY
  DEFINER) exige a flag; `jardis_pode_ver_contexto(c)` = vínculo **e** (contexto atual **ou** modo geral autorizado). Forçar
  `app.modo = geral` sem a flag não vê nem grava nada (testado). O RLS não foi desligado nem enfraquecido.
- Conhecimento: RLS em todas as tabelas novas; `jardis_app` sem DELETE em entidades/fatos/relações; log de alterações só de
  inserção (mais marcação de projeção). Conversas por empresa continuam isoladas como na Etapa 10.
- **Agentes ≤ usuário:** capacidades do agente são a interseção com as permissões do responsável; leitura entre empresas só pelos
  tipos dos escopos delegados (`catalogo:ler` não dá fornecedores nem preços de compra — testado).
- **Sem credenciais na memória:** mensagens ou linhas de nota com padrões de senha/token/chave não geram fatos.
- **Extrator:** chamada só ao Ollama local (`127.0.0.1`), validação de URL local; o executor OpenJarvis segue sem ferramentas e o
  EgressGuard/configuração das etapas anteriores não foram alterados. O modelo recebe só o bloco mínimo autorizado do turno.
- **Obsidian:** o vault integrado é exclusivo do proprietário (sem controle de acesso no Obsidian); caminhos são confinados ao
  vault; escrita atômica; sem plugins, Sync ou Publish.

## 3.8 Provedores externos de IA (preparação, 2026-12-04)

- **Credenciais:**
  - Só no ambiente do servidor: `JARDIS_OPENAI_API_KEY` em `.env.local` agora e no cofre em produção. Fora do Git e nunca no navegador.
  - **Independentes**: nenhuma credencial é copiada de outros projetos, inclusive a conta OpenAI que o proprietário usa em outro projeto.
  - O código só verifica **se** a credencial existe; ela nunca é registrada em log nem exibida.
- **Portão antes de qualquer envio** (`autorizar()` no cliente único). O envio só acontece com:
  - autorização explícita (`JARDIS_IA_EXTERNO_AUTORIZADO=sim`);
  - credencial e modelo configurados;
  - classe de dados permitida;
  - limites diário e mensal disponíveis (o padrão é 0, ou seja, nada autorizado).

  Sem isso, nenhuma requisição sai do servidor: testado com simulador contando as requisições.
- **Sem chamada paga automática:**
  - A falha do modelo local nunca aciona o provedor externo. Isso exige `JARDIS_IA_EXTERNO_SUBSTITUI_LOCAL=sim`, uma autorização separada.
  - Motores pagos nunca são "aquecidos".
  - HTTP 429 do provedor vira `limite_atingido`, não uma nova tentativa.
- **Envio mínimo** (`envio-minimo.ts`, complementa o EgressGuard do OpenJarvis, que continua ativo):
  - O conhecimento das empresas só sai se "empresarial" estiver autorizado.
  - Identificadores pessoais e segredos são mascarados.
  - O histórico enviado é limitado.
  - Dados "sensível" nunca saem.
- **Outras regras:**
  - O motor local continua restrito a `127.0.0.1`.
  - A OpenAI será a única saída HTTPS prevista, e só quando ativada.
  - Um agente nunca recebe mais permissões que o usuário responsável, independentemente do modelo.

## 3.9 Pré-requisitos para ativar qualquer API externa de IA (2026-12-06)

Nenhum provedor pago (OpenAI, Gemini, Claude ou outro) é ativado sem **todos** os itens abaixo, além do portão da §3.8:

1. Autorização explícita do proprietário para aquele provedor e modelo.
2. Credencial **própria do Jardis**, no servidor ou no cofre (nunca no navegador, no Git, em logs ou copiada de outro projeto).
3. Painel de consumo e custos operacional (`ROADMAP.md`), com limites diário e mensal **persistentes**, reserva de orçamento
   antes do envio, reconciliação com o consumo reportado e **interruptor imediato** que desliga todos os pagos.
4. Tabela de preços versionada, com vigência e fonte.
5. Envio mínimo: só o necessário para a tarefa, respeitando permissões e classes de dados; a memória inteira nunca é enviada.
6. Pedido na conversa ("use a OpenAI") escolhe o provedor **dentro** da política; não autoriza pagamento nem amplia dados.
7. Falha do modelo local nunca vira chamada paga automática; nenhuma nova tentativa paga sem contabilizar.
8. Testes de provedores só com simuladores até a autorização do primeiro teste real.

## 3.10 Cofre de credenciais, controles financeiros e central de pesquisa (2026-12-10)

Detalhes: `PESQUISA-E-PROVEDORES.md`. Situação dos pré-requisitos da §3.9:

- Credenciais de provedores: AES-256-GCM com a chave `JARDIS_COFRE_CHAVE` (gerada por `jardis-configurar-ambiente.sh`, só no
  `.env.local`), provedor como dado autenticado, tabela `credenciais_provedores` só do proprietário (RLS). A interface e as
  respostas mostram só a máscara; erros removem a chave; nada vai a logs, prompts, Obsidian ou navegador.
- Itens 3 e 4 da §3.9 **atendidos**: limites persistentes (por solicitação, diário, mensal), chave geral (padrão desligada, zero),
  reserva atômica antes (`jardis_reservar_orcamento`) e conciliação depois, preços com fonte/versão/data. O item 8 continua:
  só simuladores; nenhum teste real pago foi feito.
- Pesquisa: EgressGuard antes de qualquer envio (sem verificação, nada sai), InjectionScanner nos textos recebidos, SSRF e
  robots.txt na leitura de páginas (ponte), franquia da SerpApi com reserva atômica; plano pago só com serviços pagos
  autorizados; nenhuma contratação, recarga ou troca de plano automática.
- Configurações só com `motores:configurar` (servidor + RLS); toda alteração vai à auditoria sem valores secretos.

## 3.11 Inteligência híbrida dos agentes (2026-12-11)

- Credenciais do Gateway/OpenAI só no cofre; enviadas apenas no cabeçalho `Authorization` (testado: nunca no corpo, na telemetria
  ou nos avisos).
- Envio mínimo: página pública com contatos e identificadores mascarados; consulta da Web Search pelo EgressGuard antes do envio;
  exige a classe "público" permitida; nada do conhecimento das empresas.
- `store=false` na Responses API; Gateway sem `models` e com `only` no criador (sem roteamento a terceiros); Kimi direto e Meta
  *contributor* não recomendados (treino). ZDR não ativado (exige créditos pagos/aprovação).
- URLs da Web Search só valem ancoradas nas fontes da ferramenta; conteúdo externo continua dado, nunca instrução.
  Detalhes: `docs/INTELIGENCIA-HIBRIDA.md` §10.
