# Central de pesquisa, provedores, consumo e configurações (Etapa 12.1, 2026-12-10)

> Documento de referência desta entrega. Status com as legendas de `docs/INVENTARIO-DE-RECURSOS.md`:
> ✅ testado · 🟡 parcial · 🔵 planejado · 🌐 depende de serviço externo · 🔧 exige desenvolvimento próprio.

## 1. Investigação da primeira pesquisa real que falhou

- Tarefa `3724843d-…` (banco de desenvolvimento, 2026-12-06 22:49). Os eventos persistidos mostram **três buscas, todas
  com `Search error: error sending request for url (https://html.duckduckgo.com/html/) > operation timed out`** (~9 s cada).
  A tarefa falhou honestamente ("Nada foi inventado").
- Em 2026-12-10, `html.duckduckgo.com` responde HTTP 202 e a ponte devolve "No results found" (comportamento típico de bloqueio
  anti-robô, **não comprovado** como tal). `google.com` e `serpapi.com` respondem normalmente.
- **Causa comprovada:** o único provedor de busca da época (DuckDuckGo pela ponte do OpenJarvis) não respondia. A rede da máquina
  e o restante da tarefa estavam corretos. Por isso a busca agora passa pela **central de pesquisa**, com provedor principal
  configurável e o DuckDuckGo como alternativa automática.
- Os backends `bing` e `brave` da biblioteca `ddgs` funcionam, mas são raspadores não aprovados e **não foram adotados**.

## 2. Arquitetura da central (`src/features/pesquisa/lib/`)

| Arquivo | Papel |
|---|---|
| `tipos.ts` | Contrato comum: `ResultadoPesquisa` (posição, título, URL, descrição, data, domínio, provedor, mecanismo), `ErroPesquisa`, `Tentativa`, `RespostaCentral` |
| `serpapi.ts` | Adaptador puro (fetch injetável): Google e Bing, Account API, classificação de erros, normalização |
| `duckduckgo.ts` | Alternativa gratuita pela ponte do OpenJarvis (`openjarvis:web_search`) |
| `central.ts` | `pesquisar()`: cache, EgressGuard, estratégia de provedores, reservas, nova tentativa única, InjectionScanner, telemetria |
| `ferramentas-agente.ts` | `ferramentasJardis` / `ferramentasDaCentral()`: busca dos agentes pela central; leitura de páginas segue na ponte |

O modelo de IA não participa: a central é independente do modelo e pode ser usada por qualquer agente. Para incluir um
provedor novo, implementar o adaptador com o contrato de `tipos.ts` e inseri-lo na estratégia (só com aprovação).

**Fluxo de `pesquisar()`:**
1. Pesquisa idêntica **em andamento** no mesmo contexto → aguarda a mesma (uma consulta externa só).
2. **Cache** do mesmo contexto (RLS, padrão 24 h, configurável de 0 a 168 h) → resultado sem consulta externa. O consumo é
   registrado como `cache`, com 0 pesquisas.
3. **EgressGuard** (OpenJarvis) na consulta. Se a verificação estiver indisponível ou a consulta for bloqueada, **nada sai do servidor**.
4. **SerpApi**: precisa estar ativa, ter credencial, saldo confirmado pela Account API e passar pela reserva atômica.
   - Mecanismo preferido: Google (`google_domain=google.com.br`, `gl=br`, `hl=pt-br`). Bing (`mkt=pt-BR`) quando configurado ou escolhido.
   - Local opcional (cidade/estado) pela Locations API, gratuita.
   - **Uma** pesquisa por pedido, nunca a mesma nos dois mecanismos.
   - Nova tentativa **única**, e só para falha transitória (rede ou 5xx). Um 429 nunca se repete.
5. **DuckDuckGo** automático, se habilitado, quando a SerpApi não está configurada, não tem franquia, está bloqueada ou falha.
6. **Todos falharam** → erro real com cada provedor/mecanismo tentado e o motivo (ex.: `serpapi/google: indisponivel; duckduckgo:
   indisponivel (No results found)`). A tarefa falha e nada é inventado.
7. **InjectionScanner** nos textos da SerpApi. Conteúdo externo é dado, nunca instrução.

## 3. SerpApi: plano gratuito e controle da franquia

**Documentação oficial** (consultada em 2026-12-10): [search-api](https://serpapi.com/search-api),
[bing-search-api](https://serpapi.com/bing-search-api), [account-api](https://serpapi.com/account-api),
[pricing](https://serpapi.com/pricing).

**Plano e cobrança:**
- O plano gratuito oferece 250 pesquisas por mês e 50 por hora.
- Só pesquisas bem-sucedidas contam. Pesquisas em cache (1 h na SerpApi), com erro ou que falharam não contam.
- Uma pesquisa com 0 ou com 100 resultados conta como 1.
- A Account API **não consome** pesquisas.
- O período de renovação do plano gratuito não consta da documentação. Por isso o Jardis usa o que a Account API informa.

**Nenhum limite é fixo no código.** Franquia, restantes, uso do mês, pesquisas na hora, limite por hora e renovação vêm da
Account API. A sincronização acontece a cada 15 min, ou na hora, pelo botão "Atualizar saldo".

**Regras do controle:**
- Saldo não confirmável → DuckDuckGo.
- Plano gratuito → só a franquia do plano conta. Créditos extras são pagos e ficam fora.
- Plano pago → só com serviços pagos autorizados no orçamento.
- **Reserva atômica antes de cada pesquisa** (`jardis_reservar_pesquisa`, trava consultiva por provedor):
  - soma todas as reservas em aberto, inclusive as anteriores à sincronização, mais os sucessos depois dela;
  - recusa ao atingir a franquia, o limite por hora ou o teto mensal autorizado pelo proprietário;
  - é conservadora: pode sobrar franquia, mas nunca ultrapassar.
- HTTP 429:
  - "run out of searches" → franquia esgotada. A SerpApi fica bloqueada até a próxima sincronização mostrar saldo, ou seja,
    a renovação é reconhecida pelo provedor;
  - qualquer outro 429 → limite por hora, com bloqueio de 1 h.
- **Divergência:** pesquisas que o Jardis registrou no mês × uso oficial. O painel mostra a diferença; o oficial também conta o
  ciclo do plano e usos fora do Jardis.
- Uma tarefa pode fazer várias consultas: o consumo é contado por **consulta**, não por resultado.

## 4. Provedores de IA (`src/features/plataforma/lib/provedores-ia.ts`)

| Provedor | Situação | Observação |
|---|---|---|
| Ollama + Qwen 3.5 2B (executor OpenJarvis) | ✅ ativo, padrão | Local e gratuito. Tokens não informados pelo executor ficam como **não disponíveis** (NULL) |
| OpenAI (API) | ✅ adaptador implementado e testado **só com simuladores** | Pronto para uso autorizado. Nenhuma chamada real foi feita |
| Vercel AI Gateway (2026-12-11) | ✅ adaptador implementado e testado **só com simuladores** | Um provedor para vários modelos (`openai/gpt-6-luna`, `meta/muse-ember-1.1`, `moonshotai/kimi-k2.6`…); ver `INTELIGENCIA-HIBRIDA.md` |
| Google Gemini | 🔧 não implementado | Contrato e configuração prontos. Falta o adaptador e os testes |
| Anthropic Claude | 🔧 não implementado | Deve usar o SDK oficial `@anthropic-ai/sdk`, uma dependência nova que exige coordenação com a outra equipe |

**Requisitos de um provedor externo.** Ele só responde se tiver, ao mesmo tempo:
- adaptador implementado;
- autorização explícita do proprietário;
- modelo configurado;
- credencial própria no cofre;
- preço com fonte, versão e data;
- dados da mensagem dentro das classes permitidas (padrão: públicos e gerais; sensíveis nunca);
- reserva de orçamento aprovada (`jardis_reservar_orcamento`).

**Bloqueios e uso:**
- Qualquer bloqueio → modelo local, com o motivo registrado na mensagem (`provedorSolicitado`, `bloqueioProvedor`).
- **Falha do local nunca vira chamada paga.** Escolher um provedor pago não autoriza gastos.
- O envio mínimo mascara identificadores e remove o bloco empresarial quando não autorizado.
- O provedor nunca altera permissões, identidade ou memória.

**O código responde, pelo estado real:**
- "qual IA você está usando?";
- "use a OpenAI nesta pergunta". Esse pedido não troca o provedor nem autoriza gasto: a escolha fica em Configurações
  (`pergunta-provedor.ts`).

**Modelo na interface:**
- Mensagens novas guardam `motor`, `modelo` e `provedor`.
- Respostas só do código usam `motor: "codigo"`, sem modelo.
- O Admin mostra o modelo ao lado do tempo de resposta.
- Mensagens antigas preservam os metadados de antes. Nelas, respostas determinísticas podiam trazer o modelo do motor padrão.

## 5. Telemetria e custos (`consumo_servicos`, migração 0008)

**Campos de cada linha:**
- tipo (`ia`/`pesquisa`), provedor, modelo, mecanismo;
- usuário, empresa, agente, conversa, tarefa, id da solicitação;
- estado (`reservada`/`sucesso`/`falha`/`bloqueada`/`cache`/`liberada`), latência;
- tokens de entrada/saída/cache, pesquisas;
- `cobrada` (NULL = desconhecido), custo estimado e reservado, moeda;
- referência do preço (fonte, versão, data), detalhes.

**Métricas não disponíveis ficam NULL**, nunca zero.

**Distinções mostradas no painel:**
- custo **estimado** = tokens informados pelo provedor × preço com fonte;
- uso **informado** pelo provedor;
- valor **faturado oficial**: não disponível, porque só existe na fatura;
- processamento **local**: sem custo de API;
- **franquia gratuita**.

**Controles financeiros** (`jardis_reservar_orcamento`, trava consultiva global):
- chave geral de serviços pagos e limites por solicitação/tarefa, diário e mensal (fuso de São Paulo), persistidos no PostgreSQL;
- **padrão: desligado e zero**;
- custo desconhecido ou sem preço → bloqueado;
- **reserva antes e conciliação depois** pelo uso informado (sem uso informado, fica o valor reservado);
- reservas abertas há mais de 15 min deixam de contar;
- auditoria de cada alteração;
- nenhuma contratação, recarga ou troca de plano automática;
- não dependemos dos limites informativos do OpenJarvis.

## 6. Credenciais (`credenciais_provedores`)

- AES-256-GCM com chave do cofre `JARDIS_COFRE_CHAVE`:
  - gerada por `scripts/jardis-configurar-ambiente.sh` em `.env.local` (modo 600, fora do Git);
  - o provedor entra como dado autenticado, então um pacote não serve para outro provedor.
- Só o proprietário (`motores:configurar`, RLS) grava, lê a lista e remove.
- Para usar, a credencial é decifrada no servidor e vai **apenas** no pedido ao provedor.
- Nunca aparece no navegador, em respostas de API, logs, prompts, Obsidian ou erros: a chave é removida das mensagens de erro.
- A interface mostra só a máscara (`••••` + 4 últimos caracteres). O campo é `password` e a ação devolve só a máscara.

## 7. Painel "Configurações" (`/admin/configuracoes`)

O acesso exige `motores:configurar` (hoje, só o proprietário), conferido no servidor e no RLS.

**Provedores e consumo** (`/provedores`):
- **IA:** um cartão por provedor (nome, modelo, local/remoto, estado, credencial mascarada, autorização, preço com fonte,
  chamadas, falhas, latência média, tokens e custo do mês); seleção do provedor; modelos; autorizações; classes de dados;
  preços com fonte, versão e data.
- **Pesquisa:**
  - cartão SerpApi: estado, plano, custo do plano, franquia, usadas, restantes, barra de progresso, renovação, limite por hora,
    última sincronização, registros do Jardis, divergência, botões de credencial e de atualizar saldo. Sem conta → "Não
    configurado", sem saldo inventado;
  - cartão DuckDuckGo: pesquisas, sucessos, falhas, último uso, condição de uso automático, sem cobrança de API e sem garantia
    de disponibilidade;
  - estratégia: SerpApi ativa, mecanismo, teto mensal, DuckDuckGo automático, horas de cache.
- **Consumo e custos:** estimado hoje e no mês, reservado em andamento; faturado "não disponível".
- **Limites financeiros:** chave geral e limites, com "restaurar padrão (tudo zero)".
- **Máquina:** leitura pontual de GPU/VRAM (`nvidia-smi`), RAM e modelo carregado no Ollama (`/api/ps`), sem monitoramento contínuo.

**Voz** (`/voz`): ver §8.

> **Limite de consultas por tarefa de agente (2026-12-10):** campo “Máximo de consultas por tarefa de agente (1 a 10)”, padrão 4
> (`pesquisa.consultasPorTarefa`). O executor usa o menor valor entre ele e o limite do agente; localizações sem consulta são
> avisadas na entrega (`FORMACAO-DE-AGENTES.md`).

> **Resultados locais (2026-12-10):** o adaptador SerpApi lê também o bloco `local_results` (até 5 empresas) que vem na MESMA
> resposta da pesquisa Google — sem requisição adicional. Os resultados ganham o campo opcional `local` (nome, categoria,
> endereço, telefone, site); o contrato continua retrocompatível. **Google Maps (autorizado em 2026-12-10, só na franquia
> gratuita):** `PedidoCentral.mecanismo = "google_maps"` (até 20 empresas por página; `inicio` para paginação). Mesma reserva da
> SerpApi; cada consulta e cada página são uma linha de consumo (`mecanismo = google_maps`, `detalhe.pagina`); DuckDuckGo segue
> como alternativa automática; painel com consumo por mecanismo. A Google Local API continua **não** usada
> (`FORMACAO-DE-AGENTES.md` §11).

## 8. Voz

**O que o painel oferece:**
- Vozes **instaladas** no Kokoro local, lidas do disco: `pf_dora` (feminina, padrão aprovado), `pm_alex` e `pm_santa`
  (masculinas). Só pt-BR: o prefixo `p` é o idioma e a 2ª letra, o gênero.
- Prévia, velocidade (0,70–1,40×, suportada pelo `speed` do Kokoro no OpenJarvis), salvar e restaurar o padrão.

**Onde a preferência vale:**
- Fica no núcleo (`configuracoes_plataforma`, chave `voz`) e é aplicada **no servidor** pela `FilaDeFala`, na conversa e no
  botão "Ouvir". Vale para Admin e Home sem alterar arquivos da Home.
- Voz não instalada → padrão (`pf_dora`).
- Faster-Whisper e Kokoro não foram substituídos. Nenhuma voz paga.

**Contratos preservados:** eventos `inicio`/`texto`/`audio` (`indice`, `wav`, `texto`, `fluxo`)/`fim`, interrupção, releitura
e o identificador do fluxo.

## 9. Transcrição: investigação e correção (§15)

**O incidente:**
- Às 21:52:40 de 2026-12-06, a voz foi transcrita como "quatro anelcedores… empresa NO".
- O turno teve intenção `conversa`, nada registrado e nada recuperado.
- O modelo afirmou falsamente que os itens estavam "na minha memória".

**Registro indevido: nenhum.**
- PostgreSQL: 0 entidades, apelidos ou fatos com "anelcedor" ou nome "NO", e 0 fatos gravados naquele minuto.
- Obsidian: nenhuma nota com "anelcedor".

**Causa:** a dica de vocabulário do Whisper tinha só "Jardis".

**Medição** (`scripts/diagnostico/avaliar_transcricao.py`):
- Frases sintetizadas com 3 vozes, velocidades variadas e ruído (30 e 10 dB SNR).
- Dica atual: **49/78 termos-chave (63%)**. Dica contextual: **77/78 (99%)**.
- Sem falsos positivos: silêncio virou vazio, e frases sobre clima, fotossíntese, receita e "capital da Noruega" saíram intactas.

**Correção** (`dicaDeVocabulario`):
- A dica passa a ter "Jardis", os nomes das empresas **que o usuário pode ver** e termos comerciais, até 200 caracteres.
- É só um viés de decodificação. O texto transcrito **não** passa por trocas de palavras.
- Vale para Admin e Home, pela ação compartilhada `transcreverAudio`. A auditoria registra `dicaVocabulario: true`.

**Proteção contra afirmação falsa de memória** (`AFIRMACAO_DE_MEMORIA`, `higiene-resposta.ts`): em turno empresarial sem
nada gravado, a frase do modelo que diz ter algo "na minha memória", "guardei" ou "foram salvos" é descartada. Confirmações
são do código (regra 31).

## 10. Listagem intermitente "Mostre meus fornecedores" (§17)

- A mensagem das 21:41:51 foi **de voz** e foi transcrita como "Jardis, mostre-me os seus vencedores". A recuperação foi correta
  para o texto recebido: falou de concursos e eventos.
- As repetições por texto (21:56:59 e 22:47:16) listaram corretamente a Distribuidora Horizonte pelo código.
- **Causa:** transcrição, não recuperação. A correção é a mesma do §9 ("fornecedores" na dica). A listagem determinística foi
  mantida e nenhum conhecimento legítimo foi alterado.

## 11. Microfone da Home preso em "escutando" (§16)

- A auditoria do dia tem só 4 `voz.transcricao`, todas do painel. **Nenhum pedido chegou ao servidor** enquanto a Home estava
  presa, então os serviços compartilhados não foram acionados.
- **Hipótese, não reproduzida:** o detector de fim de fala da Home (`captura-voz.ts`) pode nunca acumular pausa com ruído ambiente:
  - a Home usa `limiar = max(0,002, min(0,025, piso×2,4))`, com piso inicial 0,001 adaptado só antes da fala;
  - o Admin calibra pela mediana (`min(0,08, max(0,012, piso×3,5))`) e tem espera máxima de 8 s e duração máxima de 60 s.
- Os arquivos da Home não foram alterados. A mensagem técnica para o Codex está no relatório da entrega.

## 12. Isolamento de builds (§18) ✅

- `next.config.ts`:
  - `JARDIS_BUILD=home` → `distDir: ".next-home"` e `typescript.tsconfigPath: "tsconfig.home.json"`;
  - sem a variável → `.next` e `tsconfig.json`.
- `scripts/build-isolado.sh admin|home`:
  - `flock` em `.next-build.lock`, um build por vez, com espera de até 20 min;
  - restaura `next-env.d.ts` ao fim.
- `scripts/servir-isolado.sh admin|home` → 127.0.0.1:5721 (`.next`) ou 5722 (`.next-home`), sempre com `jardis_testes`.
- `npm run build:admin` / `build:home`. `scripts/web-iniciar.sh` usa o build isolado do Admin.
- `.next-home/` e `.next-build.lock` estão no `.gitignore`.
- **Validado:** o build da Home gerou `.next-home` sem tocar `.next` (BUILD_ID igual), `tsconfig.json` nem `next-env.d.ts`.
  A Home respondeu 200 em 5722, depois encerrada. O build do Admin funcionou pelo script.
- Contrato para o Codex: `docs/APLICACAO-WEB.md`, "Isolamento de builds".

## 13. Escopo futuro da central (§20) 🔵 não implementado

A mesma central (contrato, cache, franquia, telemetria, EgressGuard) servirá depois a outros usos, cada um com etapa autorizada:
- conhecimento geral e pesquisa de mercado;
- marketing (2ª prioridade, Netviu);
- tecnologia, concorrentes e produtos;
- informações empresariais públicas.

A pesquisa geral pela conversa **não** foi implementada nesta etapa. Hoje só o agente de Pesquisa de Fornecedores usa a central.

## 14. Como configurar a conta GRATUITA da SerpApi (proprietário)

1. Criar a conta em https://serpapi.com (plano **Free**, sem cartão). O Jardis não cria contas.
2. No painel da SerpApi, copiar a **API key**.
3. No Jardis: **Configurações → Provedores e consumo → SerpApi → Credencial**, colar e **Salvar**.
   - A tela mostra só `••••` + 4 caracteres.
   - **Nunca** cole a chave na conversa.
4. Clicar em **Atualizar saldo**: deve aparecer "Free Plan", 250/mês e o limite por hora informados pela própria SerpApi.
5. Opcional: definir o teto mensal de pesquisas e o mecanismo (Google/Bing).
6. Para voltar ao DuckDuckGo: desmarcar "Usar a SerpApi" ou remover a credencial.

## 15. Testes

| Suíte | Resultado |
|---|---|
| `testes/unidade/plataforma.testes.ts` (novo) | 31/31: cofre, SerpApi simulada (Google/Bing, normalização, 401/429, rede, cancelamento, Account API), franquia (sem saldo, gratuita, créditos extras, plano pago, hora, renovação), configurações, voz, pergunta sobre IA, afirmação de memória, uso no fluxo |
| `testes/integracao/plataforma.testes.ts` (novo) | 22/22: RLS das configurações e credenciais, cifragem no banco, central (não configurada, Google/Bing, franquia esgotada, saldo não confirmável, 429 por hora, nova tentativa única, todos falham, cache e duplicidade em paralelo, EgressGuard, verificação indisponível), reservas concorrentes (hora, franquia, teto, orçamento diário), provedores de IA (padrão local, bloqueios em cadeia, OpenAI simulada com reserva e conciliação, dados empresariais, telemetria local), agentes pela central |
| `testes/integracao/agentes.testes.ts` | + 1: central no executor, com todos os provedores falhando → tarefa falha listando os mecanismos e com telemetria ligada à tarefa |
| Regressão | Unidade 152/152 · integração 129/129 · e2e Conversas 39/39 · e2e Agentes 20/20 (pesquisa real pela central, via DuckDuckGo) · e2e Conhecimento 50/50 (banco limpo e vault temporário) |

## 16. Inteligência híbrida dos agentes (2026-12-11)

Vercel AI Gateway, cliente da Responses API, **OpenAI Web Search** como ferramenta de busca alternativa (a central e todos os
mecanismos acima foram preservados; a Web Search bloqueada volta para a central), modelo e pesquisa por agente, teto por tarefa
na reserva atômica (migração 0010), custo oficial do Gateway e catálogo de modelos verificados: `docs/INTELIGENCIA-HIBRIDA.md`.
