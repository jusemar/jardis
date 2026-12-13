# Aplicação web própria do Jardis (Next.js)

> Criado na Etapa 09 (2026-11-30) e atualizado na Etapa 10 (2026-11-30).
> Situação: **fundação funcional testada localmente** (autenticação, banco com isolamento por contexto, conversa real
> por texto e voz); aguarda o teste manual do proprietário.
> Regra permanente: **Vite não é permitido na aplicação própria do Jardis, inclusive para prototipação.** Existe uma
> única aplicação web própria, em Next.js, na raiz de `/home/junior/jardis` (Git local, sem remoto).

## 1. Escopo e serviços

| Parte | Tecnologia | Papel |
|---|---|---|
| **Aplicação web própria** (Home pública + painel) | Next.js (stack da Nooo) | Identidade, contextos, permissões, histórico, auditoria, orquestração |
| **PostgreSQL do Jardis** | `pgvector/pgvector:pg17` em Docker (`jardis-postgres-local`, 127.0.0.1:55434, volume `jardis-postgres-local-dados`) | Fonte canônica (usuários, contextos, conversas, auditoria) |
| **Executor OpenJarvis do Jardis** | OpenJarvis existente (mesma `.venv`), **home própria** `~/jardes-stack/jardis-executor/home`, 127.0.0.1:8740 | Motor de conversa segura + voz (Whisper/Kokoro). Sem ferramentas, sem memória, sem traces |
| Ollama + `qwen3.5:2b` | Existente (127.0.0.1:11434) | Modelo local, compartilhado |
| OpenJarvis principal (:8710/:5710) | Existente | **Não é usado pelo Jardis**; continua disponível para testes técnicos |
| Jarvis do Matheus (:8790) | Existente, isolado | **Não é dependência**: ideias e trechos (MIT) foram incorporados ao código do Jardis |
| Obsidian / vault fictício | Existente | Não usado nesta etapa (próxima etapa: conhecimento) |

## 2. Referência tecnológica: Nooo (inspecionada só em leitura)

| Item | Nooo (real) | Jardis (Etapa 10) |
|---|---|---|
| Next.js / React / TypeScript | 15.5.20 / 19.1.0 / 5.9 strict | Igual ✅ |
| Tailwind / shadcn/ui | 4 / new-york, RSC | Igual ✅ (button, card, badge, input, textarea, label, select) |
| TanStack Query | 5, `useQuery`/`useMutation` chamando `queries/` e `actions/`, chaves centralizadas | Igual ✅ (`features/conversas/hooks`, `constants/chaves-query.ts`) |
| Drizzle + PostgreSQL | Drizzle 0.44 + `pg`; PostgreSQL local em Docker no desenvolvimento | Igual ✅ (banco **exclusivo** do Jardis) |
| Better Auth | 1.3, adaptador Drizzle, `getSessionCookie` no middleware, sessão validada no layout | Igual ✅ |
| Zod / React Hook Form | 4 / RHF + Zod | Igual ✅ (formulário de entrada, ações) |
| Organização | `src/features/<dominio>/{actions,queries,hooks,schemas,lib,types,constants,components}` | Igual ✅ |
| Scripts | `tsx` com `NODE_OPTIONS=--conditions=react-server` | Igual ✅ |
| Build | `ignoreBuildErrors: true` (dívida histórica) | **Não copiado**: build falha com erro de tipo ou lint |
| Produção | Vercel + Neon | **Pendente de decisão do proprietário** (nada provisionado) |

## 3. Estrutura de diretórios

```
/home/junior/jardis
├── AGENTS.md · README.md · docs/
├── drizzle/                         # migrations versionadas (0000_fundacao, 0001_isolamento_rls)
├── drizzle.config.ts · next.config.ts · tsconfig.json · eslint.config.mjs · components.json
├── scripts/
│   ├── jardis-iniciar.sh · jardis-parar.sh · jardis-status.sh   # inicialização centralizada
│   ├── jardis-banco.sh · jardis-executor.sh · jardis-configurar-ambiente.sh · jardis-comum.sh
│   ├── web-iniciar.sh · web-parar.sh · web-status.sh · web-comum.sh
│   ├── db-migrar.ts · semear-contextos.ts · configurar-proprietario.ts · lib-banco-admin.ts
├── testes/integracao/               # node:test (RLS, papéis, auditoria, agente ≤ usuário)
├── testes/e2e/                      # navegador real (playwright-core) + fala fictícia (WAV gerado pelo Kokoro)
└── src/
    ├── middleware.ts                # cookie de sessão + recusa de origem estrangeira
    ├── db/{connection.ts, schema.ts, tables/}        # comEscopo(): usuário e contexto por transação (RLS)
    ├── app/(publico)/               # Home pública (inalterada desde a Etapa 09)
    ├── app/(admin)/admin/entrar     # login (Better Auth)
    ├── app/(admin)/admin/(painel)/  # protegido: visão geral, conversas, módulos planejados
    ├── app/api/auth/[...all]        # rotas do Better Auth
    ├── app/api/voz/{aviso, mensagens/[id]}           # áudio (Kokoro) autenticado
    ├── features/autenticacao        # auth, permissões, formulário, obterAcesso()
    ├── features/contextos           # exigirContexto(), contextos de demonstração
    ├── features/auditoria           # registrarAuditoria()
    ├── features/motores             # contrato MotorInteligencia, adaptador OpenJarvis, limites, prompt
    ├── features/voz                 # serviço de voz, transcrição, tratamentos do Matheus (MIT)
    ├── features/conversas           # ações, consultas, hooks, componentes da seção Conversas
    ├── features/home · administracao
    ├── components/ui · providers/react-query.tsx · constants · lib
```

## 4. Banco de dados

| Tabela | Conteúdo | RLS |
|---|---|---|
| `user`, `session`, `account`, `verification` | Better Auth | não (só o servidor acessa) |
| `contextos` | `pessoal`, `nooo`, `netviu`, `vincis` (todos `ficticio = true`) | vê com vínculo; proprietário administra |
| `perfis_plataforma` | papel na plataforma: `proprietario` · `usuario_autorizado` (visitante = sem conta) | vê o próprio; proprietário administra |
| `vinculos_contexto` | usuário × contexto, papel `administrador` · `colaborador` | vê os próprios; proprietário administra |
| `delegacoes` | prestador → cliente, escopos explícitos, inativa por padrão (preparada, sem uso) | só proprietário |
| `conversas`, `mensagens` | histórico canônico por contexto | **só do próprio usuário, só no contexto ativo, só com vínculo ativo** |
| `registros_auditoria` | ação, recurso, resultado, metadados técnicos (nunca conteúdo) | todos inserem; só o proprietário lê; ninguém altera/apaga |

- Papéis do PostgreSQL: `jardis_migracao` (dono, aplica migrations) e `jardis_app` (aplicação, **sem BYPASSRLS**).
- Bancos: `jardis_desenvolvimento` (uso) e `jardis_testes` (testes automatizados).
- `comEscopo({usuarioId, contextoId}, fn)` faz `set_config('app.usuario_id'/'app.contexto_id', …, true)` por transação.
- Funções `SECURITY DEFINER`: `jardis_eh_proprietario()` e `jardis_tem_vinculo(contexto)` (só confiam no usuário da sessão).
- Credenciais geradas aleatoriamente em `.env.local` (600, fora do Git) por `scripts/jardis-configurar-ambiente.sh`.

## 5. Autenticação e autorização

- Better Auth, e-mail e senha, **sem cadastro público** (`disableSignUp`), senha ≥ 8, 5 tentativas/min no login, sessão de 12 h,
  cookie `jardis.session_token` (HttpOnly), entradas auditadas.
- **Conta do proprietário:** `npm run proprietario:configurar` (pede e-mail, nome e senha sem eco, mínimo de 8 caracteres; recusa se já houver
  proprietário; vincula o proprietário a todos os contextos). Não há senha padrão.
- Camadas: middleware (cookie + origem) → layout (`obterAcesso()`: sessão + perfil ativo) → cada ação/rota (`exigirContexto(slug,
  permissão)`: vínculo + permissão) → PostgreSQL (RLS).
- Catálogo de permissões em `features/autenticacao/constants/permissoes.ts`; papéis no banco.
- **Agente ≤ usuário:** `capacidadesDoAgente(pedidas, permissõesDoUsuário)` = interseção. Nesta etapa a única capacidade é `conversar`.
- Ainda **não existe** tela para cadastrar outros usuários (só por script/teste). Visitantes públicos não acessam o painel.

## 6. Motores de inteligência

- Contrato `MotorInteligencia` (`verificarSaude`, `conversar`, `capacidades`) + `registro-motores.ts`. Outros motores entram
  implementando o contrato; a escolha por contexto/custo fica para depois.
- **Adaptador OpenJarvis** → executor do Jardis (`/v1/chat/completions`, `qwen3.5:2b`). O Jardis envia: instruções de sistema
  com **só o contexto ativo**, e o histórico **só da conversa atual** (até 20 mensagens / 12 mil caracteres).
- Limites: 4.000 caracteres por mensagem, 1 pedido por vez e 20 por minuto por usuário, 120 s de tempo-limite, interrupção.
- Erros (indisponível, tempo esgotado, interrompido, resposta inválida) viram mensagem clara, **gravada no histórico** e auditada.

## 7. Voz (comunicação progressiva — correção de desempenho da Etapa 10)

```
Microfone (VAD no navegador: calibra o ruído, detecta início e fim da fala; silêncio não é enviado)
 → Server Action transcreverAudio → executor /v1/speech/transcribe (Faster-Whisper small, GPU, pt,
   hotwords "Jardis" + Silero VAD nativos) → POST /api/conversas/fluxo (NDJSON)
 → motor em fluxo (stream nativo do OpenJarvis com o agente simple) → texto em tempo real
 → SegmentadorFala (1º segmento curto, depois frases) → Kokoro pf_dora por segmento, em ordem
 → navegador toca o 1º segmento (Web Audio) enquanto os seguintes são sintetizados
```

- **Causa da demora de 36,6 s (comprovada por partes):** carregamento do Kokoro e do Whisper no 1º uso (~10–20 s),
  síntese da resposta INTEIRA antes de tocar (≈ 0,56 s por segundo de áudio; 317 caracteres ≈ 9–15 s) e o aviso
  "Um instante" disputando a mesma fila de síntese. O modelo não era o gargalo (1º token em ~0,2 s).
- **Correções:** aquecimento da voz e do modelo ao subir o executor e enquanto a seção está aberta; resposta em fluxo e
  fala por segmentos; aviso "Um instante" removido; respostas faladas curtas (prompt + `max_tokens` 1500 desde 2026-12-12; antes 260, insuficiente para modelos com raciocínio); dica "Jardis"
  na transcrição (12/12 acertos × 3/12 sem); VAD com fim automático e descarte do silêncio.
- **Fim da fala com frase no meio** (2026-12-12; `lib/deteccao-fala.ts` e `hooks/use-gravador.ts`, só no painel):
  - na pausa, a gravação **continua** enquanto o texto é transcrito. Se a pessoa retoma a fala, ou se a frase parou no meio ("…distribuidores
    de"), nada é enviado e a escuta segue na mesma gravação. Cada fala gera um único envio;
  - frase incompleta sem retomada: envia depois de 3× o silêncio escolhido (no máximo 8 s). "Rápido" (0,8 s) não tem conferência;
  - o limiar de voz acompanha o ruído o tempo todo. Antes era medido só nos 300 ms após o clique, e quem já chegava falando o elevava
    pela própria voz;
  - teste com microfone simulado, Kokoro e Whisper locais: `testes/e2e/gravador.e2e.ts`. A Home usa outra captura, não alterada.
- **Fim da fala configurável por usuário** (ajuste final, 2026-12-02), na seção Conversas ("Fim da fala"), salvo no banco
  (`preferencias_usuario`, RLS: só o próprio usuário): Rápido 0,8 s · Normal 1,5 s · **Pausado 2 s (padrão)** ·
  Muito pausado 3 s · Personalizado 0,5–5 s · Manual (o usuário clica para terminar). Segurar Espaço continua sendo
  manual em qualquer modo. Sem fala detectada, nada é enviado.
- **Reprodução automática:** o `AudioContext` é criado/retomado no gesto do usuário (clique no microfone, Enter, "Ouvir"),
  como exigem Chrome e Edge. Validado no Chrome 158 e no Edge 158 do Windows.
- **Estados:** Disponível, Escutando ("Pode falar" / "Ouvindo sua fala"), Processando (Transcrevendo / Pensando /
  Preparando a voz), Respondendo, Interrompido, Erro. Silêncio volta a "Disponível · Nenhuma fala detectada" (sem erro).
- **Interrupção:** ■, Esc ou começar a falar (barge-in) param o áudio na hora, cancelam a geração e os segmentos pendentes.
  O segmento que o Kokoro já estiver sintetizando termina no servidor (não é interrompível), mas não é tocado.
- **Texto:** a resposta também aparece em tempo real; mensagens de texto só falam com "Ouvir respostas de texto" ligado
  ou pelo botão "Ouvir" (também em conversas antigas, por segmentos).
- **Markdown seguro** (`react-markdown` + `remark-gfm`, sem HTML, sem imagens, sem caixas de seleção, links só
  http/https em nova aba; tabelas com rolagem horizontal — ver "Contrato do fluxo de conversa" no fim).

## 8. Recursos do Jarvis do Matheus incorporados (MIT, atribuídos no código)

| Recurso | Como entrou no Jardis |
|---|---|
| Estados visuais (ouvindo, entendendo, trabalhando, falando) | `IndicadorEstado` com os 6 estados exigidos |
| Interrupção imediata da fala e barge-in | `useVoz.pararFala`, botão/Esc, gravar interrompe a fala |
| Aviso rápido de processamento | **Removido** na correção de voz da Etapa 10: disputava a síntese com a resposta e mascarava a latência |
| Push-to-talk com espaço | atalho na seção Conversas (segurar = modo manual; o clique no microfone usa detecção automática do fim da fala) |
| Filtro de alucinações do Whisper | `filtrarTranscricao` (adaptado de `transcrever`) |
| Limpeza de texto para fala | `limparParaFala` (adaptado de `limpar_para_fala`) |
| **Não incorporados** | Servidor Python, Claude Code em `bypassPermissions`, trava por lista negra, ElevenLabs, Zernio, atalhos de mercado/redes, esfera (Home é outra etapa) |

## 9. Comandos

```bash
cd /home/junior/jardis
scripts/jardis-iniciar.sh            # sobe banco, Ollama, executor e web (produção local) → http://localhost:5720/admin
scripts/jardis-iniciar.sh dev        # idem, com a aplicação em modo desenvolvimento
scripts/jardis-status.sh             # estado de cada serviço
scripts/jardis-parar.sh              # desliga só o que é do Jardis (--manter-banco para manter o PostgreSQL)
npm run proprietario:configurar      # uma única vez: conta do proprietário
```

Manutenção: `npm run db:gerar` (nova migration), `npm run db:migrar`, `npm run db:semear`, `npm run testes:integracao`.
Teste ponta a ponta: ver o cabeçalho de `testes/e2e/conversas.e2e.ts` (precisa de um proprietário fictício no `jardis_testes`).

## 10. Convenções

- `src/app` só tem rotas; lógica em `src/features/<dominio>` (padrão Nooo). Leitura em `queries/`, escrita em `actions/`.
- Toda operação por contexto passa por `exigirContexto()` **e** `comEscopo()`. Nunca consultar `conversas`/`mensagens` sem escopo.
- O navegador nunca fala com o motor, a voz ou o banco: só com o servidor do Jardis.
- Nada de credencial, caminho local ou dado de outro contexto em prompts, logs ou auditoria.
- Mudança de esquema = arquivo Drizzle + migration versionada (`drizzle/`); RLS em migration `--custom`.
- Commits pequenos e por bloco; `.env.local` nunca vai para o Git.

## 10.1 Etapa 11: conversa Geral e conhecimento

- Novos domínios: `src/features/conhecimento/` (lib: texto, interpretar, validar, resolver, registrar, indexar, recuperar,
  aprendizado, servico-conhecimento, embeddings; obsidian: formato, vault, projetar, sincronizar, laco) e
  `src/features/contextos/lib/exigir-escopo-conversa.ts` (escopo contexto/geral). Extrator: `src/features/motores/lib/extrator-ollama.ts`.
- Banco: migrações `0004_conhecimento` e `0005_conhecimento_rls` (aplicadas em `jardis_desenvolvimento` e `jardis_testes`).
- Interface: opção **"Geral · todas as empresas"** (primeira e padrão para quem tem autorização transversal); linha
  "Conhecimento · …" sob a resposta (registrado, conflitos, o que foi consultado); etapas "Consultando o conhecimento…" no estado.
  Sem mudança visual além disso; Home pública intocada.
- Comandos: `npm run conhecimento -- estado|sincronizar|reprojetar|reindexar|exportar <empresa> <pasta>`.
- Testes: `testes/unidade/conhecimento.testes.ts`, `testes/integracao/conhecimento.testes.ts`, `testes/e2e/conhecimento.e2e.ts`
  (usuários fictícios: `testes/e2e/preparar-usuarios.ts criar|remover`, app de teste em 127.0.0.1:5721 com
  `DATABASE_URL=DATABASE_URL_TESTES`, `BETTER_AUTH_URL=http://localhost:5721` e `JARDIS_VAULT_PROPRIETARIO=<vault temporário>`).

## 11. Próxima etapa (somente com autorização)

Conhecimento e memória foram entregues na Etapa 11 (§10.1). Próxima, só com autorização: Etapa 12 — agentes de fornecedores,
cotações e compras da Nooo (primeira prioridade estratégica, `ROADMAP.md`). A **Visão geral** (`/admin`) mostra o estado real
de cada funcionalidade (implementado, parcial ou planejado) em `src/features/administracao/components/visao-geral.tsx`.

## Botão "Copiar" nas respostas (2026-12-04)

- `src/features/conversas/components/botao-copiar.tsx`, ao lado de "Ouvir" em cada resposta concluída, com ícones `Copy`/`Check`
  do lucide-react e o `Button` ghost do shadcn/ui.
- **O que copia:** só o conteúdo da resposta (`texto-para-copiar.ts`), com parágrafos, listas e quebras de linha preservados e as
  marcas Markdown removidas. Ficam de fora o tempo, os botões e a linha "Conhecimento ·".
- **Comportamento:**
  - feedback "Copiado" por 2 s, e é possível copiar de novo;
  - `aria-label` e `title` "Copiar resposta";
  - sem `navigator.clipboard`, usa a seleção de um campo oculto; em falha, mostra "Não foi possível copiar".
- **Correção no painel:** um turno já encerrado não envia mais interrupção ao servidor. O `finally` de um turno antigo também não
  apaga mais a tela do turno seguinte. Antes, "Nova conversa" logo após uma resposta podia perder a mensagem seguinte.

## Contrato do fluxo de conversa, eventos de áudio e Markdown (2026-12-06)

Usado pela Home e pelo Admin (mesmo núcleo). `POST /api/conversas/fluxo` responde em NDJSON (um JSON por linha).
Alterações **retrocompatíveis** (só campos novos; nenhum removido ou renomeado):

```jsonc
{"tipo":"inicio","conversaId":"7b0e…","fluxo":"4c2f…"}          // fluxo: só quando falar=true
{"tipo":"texto","delta":"A água regula a temperatura do corpo. "}
{"tipo":"audio","indice":0,"wav":"UklGR…","texto":"A água regula a temperatura do corpo.","fluxo":"4c2f…"}
{"tipo":"texto","delta":"Também ajuda nos rins."}
{"tipo":"audio","indice":1,"wav":"UklGR…","texto":"Também ajuda nos rins.","fluxo":"4c2f…"}
{"tipo":"fim","mensagem":{…},"metricas":{"primeiroAudioMs":1830,"totalMs":4100}}
```

- `audio.texto`: exatamente o trecho sintetizado (já passou por `limparParaFala`: sem Markdown, links ou outros alfabetos;
  tabelas viram células separadas por vírgulas). É o texto para legenda sincronizada do segmento que está tocando.
- `audio.fluxo` (= `inicio.fluxo`): identifica a resposta falada. Ao interromper, descarte áudio de outro `fluxo`.
- `audio.indice`: ordem (0, 1, 2…), igual à de antes. O `wav` continua em base64.
- `GET /api/voz/mensagens/[id]` (botão Ouvir / releitura) passou a emitir também `{"tipo":"inicio","fluxo":"…"}` e os
  mesmos campos em `audio`. Consumidores que ignoram eventos desconhecidos não precisam mudar.
- Fonte: `src/features/voz/lib/fala-progressiva.ts` (`EventoFluxo`), teste no `testes/e2e/conversas.e2e.ts`.

Markdown (`src/features/conversas/components/texto-markdown.tsx`, compartilhado): parágrafos, listas, negrito, cabeçalhos
(como texto em destaque), código em linha e em bloco, links http(s), **tabelas GFM** (`remark-gfm` 4, a mesma extensão da
interface do OpenJarvis), tachado e links automáticos. Continuam bloqueados: HTML (vira texto), imagens, caixas de seleção
e links que não sejam http(s). Em streaming, uma tabela aparece como texto até a linha separadora (`| --- |`) chegar e então
vira tabela. Testes: `testes/unidade/nucleo.testes.ts`.

## Isolamento de builds entre as equipes (2026-12-10) ✅

Aprovado em princípio pelo proprietário e implementado pela equipe Claude Code (proposta equivalente à do Codex em
`HOME-PUBLICA.md`). Mesmo checkout, mesmo código; saídas separadas:

| Uso | Comando | Saída | tsconfig | Servidor de testes |
|---|---|---|---|---|
| Admin / servidor principal | `npm run build:admin` (`scripts/build-isolado.sh admin`) | `.next` | `tsconfig.json` | `scripts/servir-isolado.sh admin` → 127.0.0.1:5721 |
| Home (Codex) | `npm run build:home` (`scripts/build-isolado.sh home`) | `.next-home` | `tsconfig.home.json` | `scripts/servir-isolado.sh home` → 127.0.0.1:5722 |

- A variável `JARDIS_BUILD=home` seleciona `.next-home` no `next build` **e** no `next start` (`next.config.ts`).
- Um build por vez: `flock` em `.next-build.lock` (espera até 20 min). `next-env.d.ts` é restaurado ao fim do build.
- Os servidores de teste usam sempre `jardis_testes` e só 127.0.0.1; quem inicia encerra.
- Testes que sobem o próprio `next start` (ex.: `testes/e2e/home.e2e.ts`) devem passar `JARDIS_BUILD=home` no ambiente para
  ler `.next-home`. O `npm run build` puro continua existindo (equivale ao Admin, sem trava).
- `scripts/web-iniciar.sh` (5720) usa o build isolado do Admin.

## Voz configurável no núcleo (2026-12-10) — contrato para a Home

- A voz e a velocidade escolhidas em **Configurações → Voz** são aplicadas **no servidor** (`FilaDeFala`), tanto em
  `POST /api/conversas/fluxo` quanto em `GET /api/voz/mensagens/[id]`. A Home não precisa mudar nada: os eventos de áudio são
  os mesmos (`inicio.fluxo`, `audio.indice/wav/texto/fluxo`, `fim`).
- A transcrição compartilhada (`transcreverAudio`) envia ao Whisper uma dica com "Jardis", as empresas que o usuário pode ver e
  termos comerciais (sem trocar palavras depois). Nada muda no contrato da ação.
- Mensagens do assistente ganharam, opcionalmente, `modelo` e `provedor` (`MensagemConversa`); respostas só do código não têm
  `modelo`. Consumidores que ignoram campos desconhecidos não precisam mudar.

## Conversas: histórico recolhível (2026-12-10) ✅

Em `/admin/conversas` (`features/conversas/components/painel-conversas.tsx`) a coluna do histórico começa **recolhida**; o botão
na barra da conversa (ícone de painel, `aria-expanded`/`aria-controls`) mostra ou recolhe a coluna com transição leve (respeita
`prefers-reduced-motion`), e “Nova conversa” fica acessível também com a coluna recolhida. Abrir/recolher só muda a
visibilidade: não apaga conversas, não interrompe respostas, voz ou tarefas e não muda a conversa nem o contexto. Em telas menores
o mesmo histórico aparece abaixo da barra. O menu principal do Admin não muda. Arquivos da Home não foram tocados.
