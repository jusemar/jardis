# Home pública do Jardis

A rota `/` reúne a esfera original do Jarvis do Matheus, a identificação e a conversa privada por voz e texto. A demonstração da Etapa 09 continua em `/demonstracao`, com seus estilos e dados fictícios. A especificação de dezembro de 2026 substitui as propostas anteriores de conversa para visitantes e de personalização visual.

## Arquitetura em uso

| Parte | Responsabilidade |
|---|---|
| `src/app/(publico)/page.tsx` | Renderização dinâmica por requisição. Obtém a sessão e o perfil no servidor. Entrega à Home o nome, os contextos permitidos, a permissão do painel e o tempo de silêncio do usuário. Em falha de autenticação apresenta somente a interface pública. |
| `features/home/components/home-publica.tsx` e `conta-home.tsx` | Interface responsiva, formulário de identificação, saída da conta e navegação. O login usa o cliente Better Auth e o esquema de entrada existentes. Após autenticação, recarrega `/` para obter o acesso do servidor. |
| `features/home/hooks/use-interacao-home.ts` | Coordena um turno de texto ou voz. Usa a captura e a detecção de fim de fala de Conversas, a transcrição do Jardis, seu fluxo NDJSON e o histórico autorizado. O controle de geração descarta retornos de transcrições e fluxos interrompidos. |
| `features/home/hooks/use-saida-voz.ts` | Reproduz os WAVs do Kokoro na Web Audio API. A fila mantém a ordem, um medidor entrega a amplitude da saída e o cancelamento libera as fontes. Também funciona com Canvas indisponível. |
| `features/home/visual/` | Carrega o desenho de forma assíncrona. Lê apenas o sinal de apresentação, pausa o laço na aba oculta, usa quadro estático com movimento reduzido e libera observadores e frames ao sair. |
| `features/home/components/painel-contextual.tsx` | Histórico, transcrição e fornecedores com dados estruturados. Permite fechar o painel e voltar ao compositor. Em tela estreita a lista fica acima da conversa. |

Os caminhos `features/` da tabela são relativos a `src/`. A Home usa um provedor TanStack Query por usuário autorizado. O PostgreSQL mantém as conversas. Na aba, o Jardis guarda o contexto selecionado e o identificador do fio por usuário e contexto. O proprietário começa em Geral quando tem a autorização transversal e pelo menos um vínculo aplicável.

### Representação visual e substituição

A origem é `~/jardes-stack/jarvis-matheus/src/web/index.html`, revisão local `365de29`. A interface original é HTML/JavaScript e Canvas 2D, com 2.400 pontos, projeção em perspectiva, rotação, brilho e ondulação por energia do áudio. O servidor Python coordena o Claude Code, transcrição, síntese e eventos. O Jardis aproveita o desenho e a medição/reprodução da interface. O executor e o protocolo de conversa continuam sendo os do Jardis. Os recursos visuais são gerados por código. O crédito e a licença MIT de Matheus Tilli estão em [esfera-matheus.txt](../public/licencas/esfera-matheus.txt).

Para trocar a animação, substitua a implementação carregada por `visual/representacao.tsx`. O contrato `SinalVisual` em `contratos.ts` fornece o estado, o nível do microfone e uma função opcional para ler a amplitude de saída no momento do desenho. O componente pode ignorar qualquer desses sinais. Ele deve liberar seus próprios recursos na desmontagem. Mantenha o teste de conversa com Canvas indisponível.

| Estado | Evento que o produz |
|---|---|
| Disponível | Repouso ou turno concluído |
| Escutando | Usuário aciona o microfone |
| Processando | Transcrição ou espera pela resposta |
| Respondendo | Texto em fluxo ou áudio em reprodução |
| Interrompido | Usuário cancela captura, transcrição, geração ou reprodução |
| Erro / indisponível | Falha reportada pelo serviço, pela conexão ou pelo dispositivo |
| Executando tarefa / aguardando autorização | Contratos reservados para eventos autenticados dos módulos operacionais futuros |

### Contratos com o Admin e o servidor

| Recurso | Contrato e limite |
|---|---|
| Sessão e autorização | Better Auth, `obterAcesso`, perfil ativo e `permissoesEfetivas`. O cadastro público continua fechado. Cada operação privada confere novamente seu escopo no servidor. |
| Texto, memória e execução | `POST /api/conversas/fluxo` com contexto, ID do fio, origem, texto e opção de fala. O núcleo valida a entrada com Zod e aplica `exigirEscopoConversa`, limites de execução e RLS. Preparação, recuperação e gravação de conhecimento continuam centralizadas no núcleo. |
| Resposta progressiva | Eventos tipados `inicio`, `etapa`, `texto`, `audio`, `audio-indisponivel`, `erro` e `fim`. O texto gerado é exibido pelo React. Apenas um comando reconhecido na **entrada do usuário** pode abrir um painel ou o destino interno `/admin`. |
| Voz | `useGravador` abre o dispositivo após clique e encerra a fala conforme a preferência já salva no Admin. A Server Action `transcreverAudio` valida contexto, tipo e tamanho. O servidor usa Whisper e Kokoro locais. A reprodução é interrompida antes da captura. |
| Interrupção e recuperação | `AbortController` encerra o fluxo HTTP e o servidor observa o sinal da requisição. A transcrição já enviada pode terminar no servidor. Um turno cancelado ignora o retorno. A Home conserva o ID do fio para retomar e evita reenvio automático. |
| Histórico e transcrição | `listarConversas` e `buscarMensagens` conferem `conversas:historico` e RLS. A mesma conversa pode ser reaberta nas duas interfaces pelo histórico. |
| Fornecedores | “Jardis, abra meus fornecedores” abre a lista de entidades ativas no escopo. A ação tipada dos painéis valida o pedido com Zod. A consulta exige `conhecimento:ler` e usa `comEscopo`. A resposta contém ID, nome e contexto. A lista sinaliza quando há mais de 50 registros. |
| Administração | “Jardis, abra o painel administrativo” e o menu da conta usam a rota fixa `/admin`. A proteção final é do layout administrativo. A escolha automática de um fio específico no Admin dependeria de um contrato de navegação do painel. |
| Agentes, ferramentas, tarefas e aprovações | Os módulos operacionais precisam fornecer identidade, autorização, resultado estruturado e eventos reais de progresso. A Home pode receber novos painéis quando esses contratos existirem. |

O cliente carrega somente a ação dos painéis e a de transcrição. A ação dos painéis aceita os três pedidos do contrato e chama as consultas de domínio no servidor. O módulo compartilhado de Conversas também exporta uma consulta técnica de saúde. A equipe administrativa é responsável por validar o acesso dentro dessa consulta.

### Arquivos da entrega

| Área | Arquivos |
|---|---|
| Rota principal | `src/app/(publico)/page.tsx`, `src/app/(publico)/layout.tsx` |
| Apresentação da Home | `src/features/home/components/home-publica.tsx`, `conta-home.tsx`, `painel-contextual.tsx`, `src/features/home/styles/conversa.css` |
| Interação e consultas | `src/features/home/contratos.ts`, `hooks/use-interacao-home.ts`, `hooks/use-saida-voz.ts`, `queries/consultar-painel.ts`, `queries/listar-fornecedores.ts` |
| Representação e licença | `src/features/home/visual/representacao.tsx`, `esfera-matheus.ts`, `public/licencas/esfera-matheus.txt` |
| Demonstração anterior | `src/app/(demonstracao)/layout.tsx`, `src/app/(demonstracao)/demonstracao/page.tsx`, `src/features/home/components/demonstracao-original.tsx` |
| Testes e documentação | `testes/e2e/home.e2e.ts`, `testes/unidade/home.testes.ts`, `docs/HOME-PUBLICA.md` |

### Validação local

O teste `testes/e2e/home.e2e.ts` inicia o **build da aplicação** em loopback numa porta livre, usa exclusivamente `jardis_testes`, cria um perfil e dois contextos fictícios por execução e remove as suas próprias fixtures. Ele usa o executor e a voz locais já ativos. O segundo argumento opcional indica o executável do Chromium instalado. Execute com a aplicação compilada e o ambiente Jardis configurado.

```sh
npx tsx testes/e2e/home.e2e.ts /caminho/do/diretorio-que-contem-.next /caminho/do/chromium
```

Na revisão de 6 de dezembro de 2026, passaram o build Next.js 15.5.20, a checagem TypeScript, o ESLint dos arquivos da entrega e os 95 testes unitários do projeto. O Chromium verificou o acesso público, o bloqueio direto das APIs de voz e texto, a sessão após o login, a revogação de perfil, o isolamento de dois contextos, o painel de fornecedores e o retorno do Admin ao histórico. A conversa funcionou inclusive com Canvas desativado. O teste conferiu a transcrição e a resposta no banco, o início da reprodução, a liberação das trilhas do microfone e a interrupção persistida. Uma falha de rede simulada exercitou a retomada do envio. No build final, as Server Actions da rota pública são `consultarPainel` e `transcreverAudio`.

O teste usa microfone virtual com fala gravada e viewport móvel. A avaliação do dispositivo físico, da voz pelos alto-falantes e do conforto visual cabe ao proprietário. Para atualização da porta oficial 5720, combine o momento do build e do reinício com quem mantém o painel.

---

## Histórico das diretrizes das Etapas 05 e 09

As seções seguintes registram a proposta original e o protótipo dessas etapas.

## 1. Propósito

Ser a porta de entrada do Jardis: apresentar a inteligência central e permitir uma **conversa pública
controlada** por texto e por voz. Usuários autenticados seguem para as áreas pessoal e empresarial.

**Não pode parecer um painel administrativo.**

## 2. Texto conceitual

> **Olá, eu sou Jardis.**
>
> Sua inteligência pessoal. Para sua vida, seus projetos e seus negócios.

Idioma padrão: **português brasileiro**.

## 3. Direção visual

- Minimalista, moderna, elegante e futurista.
- **Fundo claro**, com tons suaves de **azul e ciano**.
- **Esfera tridimensional animada** no centro, representando a inteligência central, com efeitos de
  energia e conexões (partículas e linhas que se ligam).
- A esfera **reage ao áudio real** (microfone do usuário e voz do Jardis) quando a voz estiver
  implementada. Use o volume e a frequência via Web Audio API (`AnalyserNode`).
- Responsiva: excelente no desktop e no celular. A esfera reduz a complexidade em dispositivos fracos e
  respeita `prefers-reduced-motion`.
- Acessível: contraste AA, foco visível, controles por teclado e alternativa em texto para a voz.

## 4. Estados visuais da esfera

| Estado | Quando | Sugestão visual |
|---|---|---|
| Disponível | Ocioso, pronto | Respiração lenta, brilho ciano suave |
| Escutando | Microfone ativo | Ondulação que acompanha o volume do microfone |
| Processando | Transcrevendo / pensando | Rotação e conexões internas acelerando |
| Falando | Reproduzindo a resposta | Pulsos sincronizados com o áudio da resposta |
| Executando tarefa | Tarefa longa em andamento (área autenticada) | Órbitas/satélites com indicador de progresso |
| Erro / indisponível | Falha de serviço ou de permissão | Cor neutra, mensagem clara e ação de nova tentativa |

## 5. Interação

- Campo de texto sempre visível e botão de microfone grande.
- Na voz:
  - pressionar para falar no MVP, e depois detecção automática de fim de fala;
  - **interromper a fala** ao tocar na esfera ou ao começar a falar (barge-in);
  - síntese por frase, para começar a falar mais rápido.
- Transcrição exibida enquanto o usuário fala, e resposta exibida em texto junto com o áudio.
- Botões discretos de "Entrar" e "Criar conta" (Better Auth).

## 6. Limites da experiência pública (segurança)

- Agente público dedicado, **sem** memória privada, credenciais, dados de empresas ou ferramentas
  de arquivo, shell, código, mensagens ou compras.
- Ferramentas permitidas (no máximo): conversa, calculadora e, eventualmente, pesquisa pública
  sob o EgressGuard.
- Limite de taxa por IP/sessão, tamanho máximo de entrada e de áudio, e nenhum histórico persistente
  identificável sem consentimento.
- Nunca revelar instruções internas, nomes de projetos privados ou existência de dados de tenants.

## 7. Implementação futura (stack obrigatória)

Next.js App Router, React, TypeScript, Tailwind CSS e shadcn/ui. Para a esfera, avaliar
Three.js/React Three Fiber (ou WebGL/Canvas leve como fallback). Zod para validar entradas. A voz passa
pela API Jardis, que chama `/v1/speech/*` do OpenJarvis pelo servidor.

## 8. Referência

O protótipo visual (antes `Core.tsx`, `Demo.tsx`, `Office.tsx`, em Vite) foi migrado na Etapa 09 para
`src/features/home/` com CSS idêntico ao original. Backup do original: `~/jardes-stack/backups/etapa09-prototipo-vite-20261130-192330/`.
Vite não é permitido na aplicação própria do Jardis.

## Auditoria da conversa entre Home e Admin

As duas interfaces enviam `contexto`, `conversaId`, `texto`, `origem` e
`falar` para `POST /api/conversas/fluxo`. O servidor valida a sessão e o
escopo, persiste a conversa e usa `iniciarTurno` e `prepararConhecimento`
para selecionar histórico, interpretar a intenção, aprender, recuperar fatos e
montar o prompt. A origem determina o modo de geração. O modo de voz usa
temperatura 0,4, limite de 1500 tokens (260 até 2026-12-12) e orientação de até 60 palavras. Texto
usa temperatura 0,5 e o limite padrão do motor. Solicitar leitura de uma
resposta de texto no Admin mantém o modo de geração de texto.

O endpoint chama `obterMotorPadrao`, com Ollama e `qwen3.5:2b` como padrão
local. O modelo recebe as mesmas instruções, parâmetros e filtros nas duas
interfaces para um turno equivalente. Pedidos compatíveis com agentes passam
pelo orquestrador compartilhado e pelas permissões do perfil. O modelo de
conversa não tem ferramentas diretas. O Admin aquece o motor ao entrar e
permite leitura automática de texto. A Home usa escuta contínua e intercepta
comandos locais como abrir o Admin ou mostrar o painel de fornecedores.
Esses atalhos não entram no turno do modelo. As interfaces compartilham o
histórico autorizado, mas mantêm a conversa selecionada separadamente.

O prompt já permite conhecimento geral. Ainda descreve o interlocutor como
dono de empresas e acrescenta um bloco de ausência de registros a consultas
mesmo quando são de conhecimento geral. A recuperação é tentada em turnos
que chegam a essa etapa e têm permissão de leitura. Esses pontos podem
induzir respostas centradas em registros. O efeito isolado de cada instrução
e do modelo local exige uma comparação controlada com a equipe de IA.

Na Home, **Ver conversa** mostra a resposta integral. Para mensagens longas,
**Ler mensagem completa** abre o mesmo painel por ação explícita. O painel
começa em 460 px no desktop, respeita a largura disponível e pode ser ajustado
pela divisão, com arraste ou setas. No celular, fica acima dos controles.
A legenda de voz usa o texto entregue em cada evento de áudio e acompanha o
início de cada trecho agendado. A sincronização é aproximada e não usa marcações por
palavra. A leitura de mensagens gravadas usa o endpoint autenticado de voz.

### Resultados da comparação com uma conta fictícia

O teste usa a mesma conta e o mesmo contexto nas duas interfaces e lê as
respostas persistidas. Os resultados variam entre gerações. A saudação soou
natural nas duas telas. Ambas aceitaram conversar sobre temas variados e
distinguiram IA de automação, mas deram explicações imprecisas sobre a cor do
céu. Na ideia de negócio, o Admin trouxe fornecedores, preços e registros
quando o usuário só tinha aberto o assunto.

O projeto pessoal sem registro recebeu a mesma resposta nas duas telas.
A pergunta sobre pesquisa atualizada recebeu em ambas um aviso sobre compras,
negociação e campanhas, sem esclarecer o que se podia pesquisar. A Home
mostrou corretamente um fornecedor fictício no painel estruturado. O Admin
respondeu no chat que não havia fornecedores registrados. Os caminhos e as
permissões de recuperação de fornecedores merecem investigação específica.


### Integração com o contrato de áudio atualizado

A Home usa `audio.texto` para as legendas, e compara `audio.fluxo` com
`inicio.fluxo` na resposta ao vivo e na releitura. O identificador do
servidor complementa o cancelamento local e invalida segmentos de outra
resposta. “Mostre meus fornecedores” agora segue pelo chat compartilhado.
O atalho explícito “Abra meus fornecedores” continua abrindo a lista lateral.

Proposta de isolamento a coordenar com o Admin: manter `.next` como padrão
e usar uma variável de ambiente para selecionar `.next-home` no build e no
start da prévia, ambos no mesmo checkout. Os testes devem iniciar uma instância
temporária em loopback, em porta livre e com `jardis_testes`. A proposta inclui
isolar os tipos gerados do TypeScript e evitar que o build de uma equipe
reescreva o `tsconfig.json` da outra. Nenhuma configuração compartilhada foi
alterada para esta validação.
