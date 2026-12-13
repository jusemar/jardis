# Inteligência híbrida e qualidade profissional dos agentes (2026-12-11)

> Referência desta fase. Legendas de `docs/INVENTARIO-DE-RECURSOS.md`:
> ✅ testado · 🟡 parcial · 🔵 planejado · 🌐 depende de serviço externo · 🔧 exige desenvolvimento próprio.
> **Nenhuma chamada real** a modelos externos, ao Gateway ou à OpenAI foi feita. Tudo foi validado com simuladores.
> Testes técnicos **não** são aprovação profissional.

## 1. Decisão de arquitetura (reaproveitamento)

O Jardis já tinha os pontos de extensão certos. Esta fase só os completou:

| Já existia | O que foi acrescentado |
|---|---|
| Cliente único compatível com OpenAI (`cliente-compativel-openai.ts`) | Cliente da **Responses API** (`cliente-responses.ts`). Atende a OpenAI direta e o Gateway: saída estruturada (`json_schema`), ferramenta `web_search`, citações e uso |
| Catálogo de provedores e cofre (`provedores-ia.ts`, `credenciais_provedores`) | Provedor **`vercel`** (Vercel AI Gateway), com credencial própria no cofre e endereço em `URL_PROVEDOR` |
| Reserva atômica de orçamento (`jardis_reservar_orcamento`) | **Teto acumulado por tarefa** na mesma função (migração 0010) e teto do agente por tarefa (`chamada-externa.ts`) |
| Telemetria `consumo_servicos` | Uso de pesquisa (`pesquisas`, `mecanismo = openai_web_search`), tokens de raciocínio e id externo no `detalhe`, custo oficial do Gateway |
| Configurações no núcleo (`configuracoes_plataforma`) | Chave **`agentes`**: modelo e ferramenta de pesquisa por agente |
| Central de pesquisa (SerpApi/DuckDuckGo) | **Preservada inteira**. A OpenAI Web Search entra como ferramenta alternativa de busca e, quando bloqueada, a busca volta para a central |

**Um contrato para todos os modelos.** O Gateway é *um* provedor com muitos modelos (`criador/modelo`). Luna, Muse Ember e Kimi
usam o mesmo adaptador. Não foi criado adaptador direto da Meta nem da Moonshot, porque não há vantagem comprovada (§4).

## 2. Modelos verificados (documentação oficial, 2026-12-11)

Catálogo informativo: `src/features/motores/constants/modelos-verificados.ts`, exibido em Configurações → Provedores e consumo.
Os preços abaixo são de **referência**. O que vale para a reserva é o preço que o proprietário registra, com fonte.

| Modelo | Identificadores | USD/1M (entrada / cache / saída) | Observações |
|---|---|---|---|
| Qwen 3.5 2B | `qwen3.5:2b` (Ollama) | local, sem custo de API | padrão; nada sai do computador |
| **GPT-6 Luna** | `gpt-6-luna` · Gateway `openai/gpt-6-luna` | 0,10 / 0,01 / 0,50 | 1,05M de contexto; Responses API; funções; **web search**; raciocínio `none…max`; conhecimento até 2026-05-18 |
| GPT-6.1 Terra | `gpt-6.1-terra` · `openai/gpt-6.1-terra` | 1,00 / 0,05 / 5,00 | 10× o Luna |
| GPT-6.2 Sol | `gpt-6.2-sol` · `openai/gpt-6.2-sol` | 2,00 / 0,10 / 10,00 | 20× o Luna; raciocínio sem `none` |
| **Muse Ember 1.1** | Gateway `meta/muse-ember-1.1` (direto: `muse-ember-1.1` em `api.meta.ai/v1`) | 0,07 / 0,002 / 0,35 (Meta) | 1M de contexto; ferramentas; saída estruturada. O catálogo do Gateway exibia “Free” (§3) |
| **Kimi K2.6** | Gateway `moonshotai/kimi-k2.6` | 0,75 / n/d / 3,40 (Gateway) | 262k de contexto; **descontinuado na API direta** (§4) |

**Fontes:**
- OpenAI: [models](https://developers.openai.com/api/docs/models), [pricing](https://developers.openai.com/api/docs/pricing),
  [web search](https://developers.openai.com/api/docs/guides/tools-web-search), [your data](https://developers.openai.com/api/docs/guides/your-data).
- Vercel: [AI Gateway](https://vercel.com/docs/ai-gateway) (pricing, web-search, model-fallbacks, rest-api, zdr, faq) e
  [catálogo de modelos](https://vercel.com/ai-gateway/models).
- Meta: [Meta Model API](https://dev.meta.ai/products/meta-model-api) e [docs](https://dev.meta.ai/docs).
- Moonshot: [platform.kimi.ai/docs/models](https://platform.kimi.ai/docs/models). `platform.moonshot.ai` redireciona para lá.

**OpenAI Web Search.** Custa **US$ 10 por 1.000 chamadas**, mais os tokens do conteúdo pesquisado ao preço do modelo.
O contexto da pesquisa é limitado a 128k. `web_search_preview` é legado.

## 3. Condições gratuitas e promocionais (verificadas, não presumidas)

| Item | O que a documentação diz | Como o Jardis trata |
|---|---|---|
| OpenAI API | Nenhuma gratuidade para Luna, Terra ou Sol | Consumo pago |
| Vercel AI Gateway | Crédito mensal incluído para contas de equipe, num subconjunto de modelos, com limites menores. **O valor não é publicado**. Comprar créditos passa a conta para o plano pago e encerra o crédito gratuito. Sem saldo → HTTP 402. Recarga automática desligada por padrão | O Jardis não sabe a elegibilidade da conta. O saldo (`/v1/credits`) **não separa** crédito gratuito de comprado. Toda chamada passa pela reserva com preço positivo. O Jardis nunca compra, recarrega ou ativa recarga |
| Muse Ember 1.1 no Gateway | O catálogo mostrava “Free” em 2026-12-11. **Nenhuma data de término foi encontrada**, nem 15/12/2026, nem condições publicadas | É uma promoção não garantida. O preço registrado deve ser o da Meta (0,07/0,35), com `modalidade = credito_promocional` e `validoAte` quando houver fonte. Preço zero **nunca** libera chamada |
| Meta Model API direta | Sem gratuidade. Modelos “contributor” são mais baratos, mas “usados para melhorar os produtos” | Nunca usar os *contributor* com dados empresariais |
| Kimi | Sem crédito gratuito publicado | — |

**Modalidades registráveis no preço:** gratuidade permanente, franquia renovável, crédito promocional, crédito pré-pago e
consumo pago. A modalidade é informativa e auditável. A reserva **sempre** exige valor positivo, e uma promoção vencida
invalida o preço, o que resulta em bloqueio.

## 4. Viabilidade por modelo

- **Luna:** ✅ viável e prioritário. É o mais barato com web search nativa e funciona pela OpenAI direta ou pelo Gateway
  (mesmo preço). Na 1ª avaliação estimada (§9), custa cerca de US$ 0,009 para os 12 cenários.
- **Muse Ember 1.1:** ✅ viável pelo Gateway. É o menor custo de tabela (US$ 0,006 estimado) e oferece ferramentas e saída
  estruturada. **Não** tem a web search da OpenAI: com ele, a pesquisa é feita pela central (SerpApi) ou pela OpenAI Web Search
  com o Luna. A API direta da Meta não foi implementada: o Gateway já atende, e a direta não tem vantagem comprovada.
- **Kimi K2.6:** 🟡 viável só pelo Gateway. Na API direta foi descontinuado para contas novas, com fim previsto para o fim de
  dez/2026. A política de privacidade da plataforma Kimi permite treino com conteúdo, salvo pedido de exclusão. É 7,5× o Luna
  na entrada e ~10× no total estimado. Recomendação: só como comparação.

## 5. Vercel AI Gateway (`provedor = "vercel"`) ✅ simuladores

- **Endereço e autenticação:** `https://ai-gateway.vercel.sh/v1`, com `Authorization: Bearer <chave do AI Gateway>`.
  - A chave fica no cofre do Jardis e é decifrada só no servidor.
  - Não se usa OIDC, que é para código hospedado na Vercel. O Jardis continua no localhost.
- **APIs usadas:**
  - conversas: Chat Completions, pelo cliente existente;
  - agentes e web search: Responses API (`/v1/responses`);
  - conta: `GET /v1/credits` e `GET /v1/generation?id=gen_…`. Essas consultas não geram inferência.
- **Sem troca automática de modelo:** a troca entre modelos só acontece com a lista `providerOptions.gateway.models`, que o
  Jardis **nunca envia**. Nos agentes, o Jardis envia `providerOptions.gateway.only = [criador]`. Exemplos:
  `openai/…` → `openai`; `meta/…` → `meta`.
  - Isso impede o roteamento para outros hospedeiros (Azure, Bedrock, Novita…).
  - Preserva o preço registrado, a política de dados do criador e a ferramenta nativa.
  - Nas conversas (Chat Completions) esse campo **não** é enviado, porque a documentação só o mostra no corpo da Responses
    API. Ali vale a ausência de `models`.
- **Uso e custo:**
  - os tokens (entrada, cache, saída, raciocínio) vêm do `usage` da resposta;
  - o **custo oficial** vem de `/v1/generation`, pelo botão “Atualizar saldo e custos”;
  - o custo oficial **substitui** o estimado na mesma linha (`detalhe.custoInformadoUSD`) e nunca é somado de novo.
- **Dados:**
  - a Vercel não retém prompts nem respostas, só metadados;
  - o ZDR por pedido exige créditos pagos (“free credits don't count”) e **não** foi ativado;
  - a Meta e a Moonshot aparecem na tabela de ZDR do Gateway sem treino. Os modelos *contributor* da Meta ficam fora.
- **Limitações declaradas:**
  - campos do Gateway (`providerOptions`) e saída estruturada para modelos não OpenAI pela Responses API não foram confirmados
    com chamada real;
  - o id `gen_…` é documentado para Chat Completions. Na Responses API, o id pode ter outro formato: nesse caso o custo fica
    como estimado.

## 6. OpenAI Web Search (`pesquisa = "openai_web_search"`) ✅ simuladores

`src/features/pesquisa/lib/openai-web-search.ts` (ferramenta) e `ancoragem-web-search.ts` (regra pura).

**Requisição:**

```json
{"model":"gpt-6-luna","store":false,"tools":[{"type":"web_search","search_context_size":"low",
 "user_location":{"type":"approximate","country":"BR","timezone":"America/Sao_Paulo"}}],
 "tool_choice":"required","include":["web_search_call.action.sources"],"max_tool_calls":3,
 "text":{"format":{"type":"json_schema","name":"fornecedores","schema":{…},"strict":false}}}
```

**O que o modelo faz:** compreende o pedido e planeja e reformula **até 3 buscas** dentro da mesma chamada. Em seguida
consulta páginas e devolve empresas no formato JSON, com citações (`url_citation`) e fontes consultadas.

**O que o Jardis faz:**
1. Aplica o **EgressGuard** na consulta antes do envio. Consulta bloqueada não sai, nem pela central.
2. Reserva antes do envio: tokens estimados + conteúdo pesquisado (teto de 12k/30k/60k tokens por busca, conforme a
   abrangência) + 3 × preço por busca.
3. Aceita **só URLs ancoradas** nas fontes e citações da própria ferramenta. Nome, URL ou cidade sem fonte são descartados e
   registrados. O texto do modelo **não** é evidência: o resumo fica vazio e o agente lê e qualifica as páginas com a mesma
   formação profissional (ficha 1.3.0).
4. Grava consultas, citações, fontes e descartes na tarefa e no consumo.
5. Concilia pelo uso informado: tokens + `search` efetivamente feitos × preço.

**Gateway:** o repasse da ferramenta nativa `web_search` com modelos `openai/*` em `/v1/responses` está **documentado**,
com exemplo oficial. A rota é selecionável por agente (`rotaPesquisa`: `openai` ou `vercel`), com `only: ["openai"]`.
O Gateway também oferece buscas próprias (`vercel:perplexity_search`, `vercel:parallel_search`, Exa etc., de US$ 5 a 7 por
1.000). Elas **não** são a ferramenta da OpenAI e não foram integradas.

**Bloqueio ou falha:** sem autorização, credencial, preço da busca, orçamento ou limite do agente, a busca vai para a
**central de pesquisa** (SerpApi/DuckDuckGo), com o motivo registrado. Nunca vai para outra chamada paga.

**Preservado:** Google, Google Maps, Bing, DuckDuckGo, cache, franquia, telemetria e painel. O Google Maps continua disponível
para pesquisas regionais pela central. Com a OpenAI Web Search ativa, o pedido de mapa vira busca da OpenAI.

## 7. Seleção de modelo e ferramenta por agente ✅

Na ficha do agente (`/admin/agentes/<slug>` → “Inteligência e pesquisa”), editável só pelo proprietário:
- **modelo padrão:** provedor (`ollama`, `openai` ou `vercel`) e modelo exato;
- **ferramenta de pesquisa:** `central` ou `openai_web_search`, com rota, modelo e abrangência;
- **alternativa:** se o modelo for bloqueado ou falhar, segue com o Qwen local ou só com o código. **Nunca** vai para outro
  modelo pago;
- **limite do agente por tarefa** (padrão 0 = nada pago).

**O que a página mostra:** a combinação em uso e as pendências reais (“Ainda não operacional — sem credencial…”). Nada
aparece como operacional sem estar.

**Combinações possíveis:**
- Qwen + SerpApi (padrão);
- Luna + SerpApi;
- Luna + OpenAI Web Search;
- Muse + SerpApi;
- Kimi + SerpApi;
- Qwen + OpenAI Web Search (o Qwen classifica as páginas e o Luna só busca).

A troca de modelo **não** altera a identidade, a ficha, as instruções, o conhecimento nem as permissões. O modelo continua
só **propondo** (`oferece`, `tipo`, `nome_comercial`), e o código valida (ancoragem) e decide. O executor registra a
combinação no evento `inicio` e os desvios em eventos `inteligencia`.

## 8. Controle financeiro ✅

**Cadeia de bloqueio de uma chamada paga de agente** (`chamada-externa.ts`). Na falta de qualquer item, a chamada é
bloqueada:
1. modelo escolhido;
2. provedor autorizado;
3. dados públicos permitidos;
4. preço válido com fonte (não vencido nem zerado);
5. preço da busca (para web search);
6. limite do agente > 0;
7. credencial no cofre;
8. teto do agente na tarefa;
9. `jardis_reservar_orcamento`: chave geral, por solicitação, **por tarefa (novo)**, diário e mensal, com trava global.

**Padrões:** tudo desligado e zero. A configuração antiga de orçamento ganha `limitePorTarefaUSD = 0`.

**Contabilização:**
- provedor, modelo, mecanismo, agente, empresa e tarefa;
- tokens de entrada, saída e cache;
- tokens de raciocínio no `detalhe`. Eles **já estão** dentro da saída e não são somados de novo;
- chamadas de pesquisa;
- custo estimado e reservado; custo informado (Gateway).

**Nada automático:** sem migração automática de franquia para consumo pago, sem compra, sem recarga e sem troca de plano.

**Proposta do proprietário** (US$ 1,00 no total e US$ 0,25 por tarefa): **não habilitada**. Para habilitar:
- Configurações → Limites financeiros:
  - serviços pagos: ligado;
  - por solicitação: 0,25;
  - por tarefa: 0,25;
  - diário: 1,00;
  - mensal: 1,00;
- e o limite do agente na ficha.

## 9. Metodologia de comparação

### 9.1 Primeira avaliação: inteligência (mesmas evidências)

**Por que evidências simuladas:** os registros reais guardam só os resumos do buscador. Os textos das páginas não foram
preservados (`reproduzir-tarefa-real.ts`), e é sobre eles que o modelo trabalha. Por isso a comparação usa os **12 cenários
fictícios** do pesquisador (`scripts/avaliacao/pesquisador-cenarios.ts`), rotulados como simulados. Inclui o novo cenário
`filiais-campinas`, com matriz em outra cidade, central com DDD de outra cidade e razão social diferente do nome fantasia.
O agente atual o trata corretamente (filial aceita, sem tratar como erro).

**Papel do modelo no agente:** hoje o modelo só **classifica cada página lida** (oferece?, tipo, nome comercial).
Interpretação, plano, reformulação, qualificação e entrega são do código. Com a OpenAI Web Search, o modelo também planeja e
reformula as buscas.

```bash
NODE_OPTIONS=--conditions=react-server npx tsx scripts/avaliacao/comparar-modelos.ts
```

Esse comando é o **plano**: nada sai do computador. Estimativa (2026-12-11): 27 chamadas por modelo e, no máximo, cerca de
10,5k tokens de entrada e 16,2k de saída.

| Modelo | Custo estimado (teto) |
|---|---|
| Qwen | US$ 0 |
| Luna | US$ 0,0091 |
| Muse Ember | US$ 0,0064 |
| Kimi K2.6 | US$ 0,0629 |
| **Total dos pagos** | **≈ US$ 0,08** |

**Execução:**
- `--executar --modelos qwen`: roda o Qwen local, de graça;
- `--executar --modelos luna,muse-ember,kimi --usuario <id> --contexto nooo [--rota vercel|openai] [--teto 0.25]`: faz
  chamadas reais pelo **mesmo portão** (agente `avaliacao-modelos`, teto diário = `--teto`). Exige autorização prévia.

**Medido automaticamente, por modelo:**
- propostas válidas, fora do contrato e falhas;
- concordância do tipo com a classificação final do código;
- “oferece=sim” em empresa incompatível;
- relevância, cobertura e qualidade de contatos (indicadores da ficha);
- falhas profissionais;
- tempo;
- custo estimado e registrado.

**Linha de base medida (Qwen 3.5 2B local, 2026-12-11, gratuita):**
- 27 propostas, 0 fora do contrato e 0 falhas do modelo;
- concordância de tipo de 88%;
- 4 propostas “oferece=sim” para empresas incompatíveis, todas corrigidas pelo código: **0 falhas profissionais** na entrega;
- relevância e cobertura de 100%, contatos de 94%;
- 32 s no total.

O código compensa os erros do 2B. A comparação paga mede se um modelo maior **reduz** as propostas erradas (concordância e
falsos “oferece”). O ganho esperado na entrega final é pequeno, porque ela já está correta nesses cenários. O maior potencial
de ganho está na **pesquisa** (2ª avaliação). O falso “oferece” é uma heurística aproximada (domínio × palavra-chave do cenário).

### 9.2 Segunda avaliação: pesquisa real (pelo proprietário)

Combinações:
- Qwen + SerpApi;
- Luna + SerpApi;
- Luna + OpenAI Web Search.

Usar o **mesmo pedido**, com a combinação trocada na ficha do agente. Uma tarefa por combinação, com limite de US$ 0,25.

### 9.3 Critérios (planilha do avaliador, de 0 a 3 cada)

| Critério | Como observar |
|---|---|
| Compreensão natural | O “Entendi: …” bate com o pedido? Perguntou só o necessário? |
| Planejamento | As consultas fazem sentido para o tipo de fornecedor e a região? |
| Relevância dos fornecedores | Os confirmados oferecem de fato o produto? |
| Classificação comercial | Distribuidor, fabricante e varejista classificados corretamente? |
| Precisão das informações | Telefone, endereço e CNPJ conferem com a fonte? |
| Qualidade dos contatos | Contato comercial verificado na página? |
| Tratamento de filiais | Matriz, filial e central em outra cidade foram tratadas com evidência, sem descarte automático? |
| Evidências | Cada informação tem fonte e trecho? |
| Abrangência | Todas as cidades pedidas foram cobertas? |
| Reformulação | Reformulou quando o resultado era fraco, sem repetir consultas? |
| Tempo | Duração da tarefa |
| Consumo e custo | Linhas em Provedores e consumo; custo estimado × informado |
| Utilidade comercial | A lista serve para iniciar cotação? |

**A decisão segue os resultados**, não o tamanho nem o preço do modelo. Mais empresas não significa melhor resultado.

## 10. Segurança e privacidade

- **Credenciais:**
  - só no cofre (AES-256-GCM), com máscara na interface;
  - decifradas no servidor e enviadas apenas no cabeçalho;
  - nunca vão ao corpo, aos logs, à telemetria ou aos prompts (comprovado nos testes).
- **Envio mínimo:**
  - nas propostas, vai só o texto da página pública e o pedido, com e-mails, telefones, CPF, CNPJ e segredos mascarados;
  - na web search, vai só a consulta (que passa pelo EgressGuard);
  - conhecimento empresarial, financeiro e pessoal **não** vai;
  - exige “dados públicos” permitidos.
- **Retenção e treino:**
  - OpenAI: `store=false` (a Responses API guarda 30 dias por padrão); a API não treina com os dados; o ZDR exige aprovação
    da OpenAI;
  - Gateway: não retém o conteúdo;
  - Kimi direto: treino possível, então **não** usar;
  - Meta *contributor*: **não** usar.
- **Conteúdo externo** é dado, nunca instrução:
  - InjectionScanner nos títulos;
  - instruções do modelo e da ficha não mudam por conteúdo de terceiros;
  - páginas continuam lidas pela ponte segura do OpenJarvis (SSRF, robots.txt).
- **Auditoria:** cada alteração de configuração do agente, saldo e conciliação.

## 11. Configuração pelo proprietário

### 11.1 Vercel AI Gateway

1. Na conta Vercel já existente, abra **AI Gateway → API Keys** e crie uma chave **só para o Jardis**.
   - Não altere projetos nem configurações de outros projetos.
   - Não compre créditos e não ative recarga automática.
2. No Jardis, abra **Configurações → Provedores e consumo → Vercel AI Gateway → Credencial**, cole a chave e salve.
   **Nunca** cole a chave na conversa.
3. Clique em **Atualizar saldo e custos**. O saldo informado aparece, mas o crédito gratuito **não** é garantido.
4. Registre o preço de cada modelo em **Preços** (provedor `vercel`, modelo exato), com fonte, versão, data e modalidade.
   - Luna (`openai/gpt-6-luna`): 0,10 / 0,50 (cache 0,01) e web search 10.
   - Muse Ember (`meta/muse-ember-1.1`): 0,07 / 0,35 (cache 0,002), crédito promocional.
5. Em **Seleção e autorização**, marque “Autorizar o uso” do Vercel AI Gateway e mantenha “Dados públicos”.
6. Em **Limites financeiros**, ligue os serviços pagos e defina os limites (§8).
7. Na ficha do agente, escolha o modelo, a pesquisa e o limite do agente.

### 11.2 OpenAI direta

Mesmos passos, com a chave da OpenAI (platform.openai.com → API keys, num projeto só do Jardis) e o provedor `openai`.

- Preço do `gpt-6-luna`: 0,10 / 0,50 (cache 0,01), web search 10, fonte `developers.openai.com/api/docs/pricing`.
- Opcional: definir um limite de gasto no próprio projeto da OpenAI.

## 12. Primeiro teste profissional recomendado

1. Rodar a **1ª avaliação com o Qwen** (gratuita) como linha de base.
2. Autorizar US$ 0,25 e rodar a 1ª avaliação paga com o **Luna e o Muse Ember** pelo Gateway (custo estimado de US$ 0,016).
   O Kimi fica opcional (US$ 0,06).
3. Se o Luna for igual ou melhor, rodar uma tarefa real **Luna + OpenAI Web Search** com o mesmo pedido de uma validação
   anterior (ex.: motopeças em BH e Contagem). Limite: US$ 0,25 por tarefa.
4. Comparar com **Qwen + SerpApi** pela planilha do §9.3.

## 13. Testes

| Suíte | Resultado |
|---|---|
| `testes/unidade/inteligencia-hibrida.testes.ts` (novo) | 23/23: corpo da Responses API (store=false, web_search, BR, json_schema, `only`, sem `models`), leitura (citações, fontes, buscas cobradas, raciocínio), custo sem dupla contagem, erros HTTP 401/402/429/5xx, ancoragem, saldo e geração do Gateway, retrocompatibilidade das configurações, catálogo |
| `testes/integracao/inteligencia-hibrida.testes.ts` (novo) | 9/9: cadeia de bloqueios, preço vencido ou zerado, teto por tarefa atômico e do agente, modelo pelo Gateway com reserva e conciliação, envio mínimo e credencial fora do corpo, alternativa local com um aviso só, HTTP 402 sem segunda chamada, web search ancorada com consumo, bloqueio indo para a central, EgressGuard |
| Regressão | Unidade 218/218 · integração 160/160 (1 asserção atualizada: o padrão do orçamento ganhou `limitePorTarefaUSD: 0`) · avaliação do pesquisador sem modelo: 0 falhas profissionais nos 12 cenários |

## 14. Liberação do Gateway (2026-12-11)

- **Causa do "volta para Ollama":** o valor era gravado corretamente (`provedorPadrao: "vercel"`), mas os formulários de
  configuração usavam `<form action>`; no React 19 essa forma redefine os campos não controlados após o envio e o `<select>`
  voltava à 1ª opção (Ollama). Um novo envio gravaria Ollama. Correção: `onSubmit` nos formulários de configuração
  (provedores, pesquisa, limites e inteligência do agente). O estado "Configurado, não liberado" tinha outra causa: **nenhum
  preço registrado** para `openai/gpt-6-luna` (sem preço válido não há estimativa nem reserva).
- **Configuração local aplicada (auditada):** conversas pelo Gateway com `openai/gpt-6-luna`; Gateway autorizado; OpenAI direta
  não autorizada; dados `publico` e `geral`; preço 0,10 / 0,01 / 0,50 por 1M e Web Search US$ 10/1.000 (fonte
  developers.openai.com/api/docs/pricing, 2026-12-11; o Gateway não cobra acréscimo sobre tokens), modalidade
  `franquia_renovavel`; limites 0,25 por solicitação, 0,25 por tarefa, 0,50 por dia, 1,00 por mês; Pesquisa de Fornecedores
  com Luna pelo Gateway, OpenAI Web Search pelo Gateway (contexto `low`), alternativa Qwen local, teto do agente 0,25.
- **Herança:** os agentes não herdam o provedor das conversas; cada um tem a própria configuração (`agentes`) e, sem ela,
  usa o Qwen local. Hoje só a Pesquisa de Fornecedores usa modelo; a Análise Comercial é só código. Extrator de conhecimento,
  intenção e voz continuam locais.
- **Limitações:** acima de 272K tokens de entrada o Luna custa 2× (entrada/cache) e 1,5× (saída); o esquema de preço não tem
  faixas, mas os pedidos do Jardis ficam muito abaixo disso (conversa com contexto seletivo; agente com página mascarada e
  saída de 600 tokens). Não está confirmado se o crédito gratuito do Gateway cobre o Luna e a Web Search; sem saldo, o Gateway
  recusa (402) e o Jardis volta ao Qwen local e à central de pesquisa.

## 15. Roteamento das conversas para o Luna (2026-12-11)

- **Causa comprovada (metadados da 1ª mensagem do teste):** `provedorSolicitado: "vercel"`, `bloqueioProvedor: dados
  "empresarial" não podem sair do servidor`; o Gateway não recebeu nenhuma chamada. A pergunta conceitual ("diferença entre
  distribuidor, atacadista e fabricante…") era tratada como **consulta a registros** por conter palavras de domínio; o Jardis
  anexava o bloco interno (regras de negócio, ecossistema e, havendo cadastros, a lista de fornecedores pela "consulta por
  tipo") e a política de envio mínimo classificava o pedido como empresarial.
- **Correção:** critério gramatical geral `pedeExplicacaoGeral` (diferença, vantagens, "o que é", "como funciona", explique,
  defina) que **não** vale quando a frase aponta para registros (primeira pessoa, empresa do ecossistema, cadastro/registro,
  preço, prazo, estoque, cotação, pedido). Essas perguntas deixam de ser consulta de domínio e não disparam a listagem por
  tipo. Nomes encontrados pela busca continuam recuperados → bloco → modelo local. A proteção não foi afrouxada.
- **Transparência:** cada resposta mostra no rodapé o modelo que respondeu; havendo substituição, "no lugar de
  <modelo solicitado> (<motivo>)" (`substituicao` em `MensagemConversa`, campo opcional e retrocompatível). Resposta só do
  código aparece como "Jardis (código)". O cartão do provedor diz "Selecionado e liberado" (não "Em uso"): só a telemetria
  e o rodapé de cada mensagem comprovam execução.

## 16. Primeira falha real do Gateway (2026-12-11)

- **Registros:** duas tentativas do proprietário (conversas diferentes, 23:09:54 e 23:10:16 UTC), cada uma com uma chamada ao
  Gateway (`openai/gpt-6-luna`, Chat Completions em fluxo, `temperature: 0.5`), resposta de erro em 0,5–0,7 s, sem tokens e
  sem custo estimado; reserva conservadora de US$ 0,000596 cada (segue contando nos limites locais).
- **Causa não determinável pelos registros:** o cliente descartava o corpo de erro e gravava só `indisponivel`; o código HTTP e a
  mensagem do Gateway se perderam. Hipóteses abertas (não comprovadas): parâmetro não aceito pelo Luna em Chat Completions
  (`temperature`), modelo fora da franquia gratuita, ou recusa de crédito/orçamento (402).
- **Correção:** `ErroMotor.detalhe` (HTTP, `type`, `code` e mensagem do provedor, mascarada e com no máximo 300 caracteres; nunca
  cabeçalhos) nos clientes Chat Completions e Responses; gravado em `mensagens.metadados.erroProvedor`, no `detalhe` da
  telemetria de consumo e no log do servidor. A próxima tentativa revelará a causa exata.
- **Sem alternativa local na conversa:** a conversa só cai no Qwen quando o provedor é bloqueado ANTES do envio; falha durante
  a chamada termina em erro (comportamento existente; os agentes, ao contrário, seguem com o Qwen).

## 17. Muse Ember 1.1 como inteligência principal e pesquisa geral na conversa (2026-12-11)

- **Luna:** o proprietário informou **HTTP 403**: o modelo não está disponível para a conta atual da Vercel. O FAQ do Gateway
  dá três causas para um 403: verificação do cliente, modelo fora da franquia gratuita ou restrição do time. A mensagem
  exata fica agora em `erroProvedor` (§16). O Luna continua registrado, mas não é usado.
- **Muse Ember 1.1, documentação oficial (verificada em 2026-12-11):**
  - Gateway `meta/muse-ember-1.1`, contexto de 1.048.576 tokens, ferramentas, saída estruturada, raciocínio de `minimal` a `max`.
  - A tabela de modelos do Gateway mostra **"Free"** na entrada e na saída, sem data de término publicada.
  - Na API direta da Meta é gratuito até **15/12/2026, 23h59 (horário do Pacífico)**, com limite de 150 RPM; depois vale
    0,07 / 0,002 (cache) / 0,35 por 1M ([pricing-rate-limits](https://dev.meta.ai/docs/pricing-rate-limits)).
  - Pela Meta, o modelo aceita Responses, Chat Completions e Messages; `temperature` (0–2), `stream` e `max_tokens` (alias
    obsoleto de `max_completion_tokens`); `stream_options.include_usage` não é citado.
  - **O raciocínio padrão é `max`**, e os tokens de raciocínio contam no limite de saída e na cobrança
    ([reasoning](https://dev.meta.ai/docs/reasoning)).
  - O Gateway aceita `reasoning_effort` no Chat Completions, como alias de `reasoning.effort`
    ([reasoning](https://vercel.com/docs/ai-gateway/sdks-and-apis/openai-chat-completions/reasoning)).
- **Pesquisa nativa do Muse:** existe só na **API direta da Meta**, pela Responses API (`tools: [{type: "web_search"}]`, US$ 2,50
  por mil buscas). Não está disponível no Chat Completions. O Gateway não documenta repasse dessa ferramenta e não oferece busca
  independente de modelo pela API REST. Como **não há adaptador direto da Meta nem credencial da Meta**, a pesquisa da conversa
  usa a **central existente**, sem reconstrução: SerpApi na franquia, depois DuckDuckGo.
- **Configuração local (auditada):**
  - conversas: `vercel` / `meta/muse-ember-1.1`, autorizado;
  - preço registrado da Meta (0,07 / 0,35, cache 0,002), modalidade `credito_promocional`, sem `validoAte`: a reserva usa o preço
    de tabela e nunca presume gratuidade;
  - `alternativaLocal = false` e `esforcoRaciocinio = "low"`;
  - agente Pesquisa de Fornecedores: Muse com a central de pesquisa e alternativa `nenhuma`;
  - limites inalterados (0,25 por solicitação, 0,25 por tarefa, 0,50 por dia, 1,00 por mês); OpenAI direta não autorizada.
- **Sem substituição automática** (`ia.alternativaLocal`, desligada por padrão):
  - provedor bloqueado → nenhum modelo responde, e a resposta é do código (`textoSemAlternativa`), sem reserva nem telemetria de IA;
  - o rodapé mostra "Jardis (código) · no lugar de <modelo> (<motivo>)";
  - o Qwen só responde no lugar se o proprietário marcar a alternativa em Configurações → Provedores e consumo;
  - os agentes já tinham a mesma escolha (`alternativa: local | nenhuma`).
- **Componentes internos que usam o Qwen:**
  - o **extrator de fatos** (`extrator-ollama.ts`) segue local: só roda em frases de registro (`analisarIntencao`), mantém os dados
    das empresas no computador e, se falhar, não bloqueia a conversa (erro registrado, resposta segue);
  - intenção, recuperação, classificação de dados, orquestrador e capacidades são **código**, sem modelo.
  - Consequência da proteção mantida: perguntas que usam dados empresariais recuperados **não** vão ao Muse (só públicos e
    gerais são permitidos) e, sem alternativa autorizada, recebem a explicação do código.
- **Raciocínio:**
  - conversas enviam `reasoning_effort` pela configuração (padrão `low`; "padrão do modelo" não envia o campo);
  - agentes pedem `reasoning.effort = low` na Responses API, porque o raciocínio conta no limite de saída de 600 tokens.
- **Pesquisa geral na conversa** (`src/features/conversas/lib/pesquisa-conversa.ts`, chamada em `api/conversas/fluxo`):
  - **quando pesquisa:** pedido explícito (pesquise/procure/busque…, "na internet", "com fontes") ou pergunta por informação atual
    (hoje, notícias, cotação, recentes…). Critérios gerais, sem lista por assunto. Pergunta que aponta para os registros (meu,
    nosso, cadastrado…) fica com a memória, salvo pedido explícito de internet;
  - **sem o agente de fornecedores:** pedido de fornecedores continua indo ao orquestrador antes desta etapa;
  - **proteções:** consulta com dados pessoais ou sensíveis não sai; exige a permissão `tarefas:solicitar`; o contexto da
    telemetria e do cache é o da conversa (na conversa Geral, o pessoal);
  - **resultados:** até 6 vão ao modelo como dados de terceiros, nunca como instruções e sem URLs. As **fontes com links são
    acrescentadas pelo código**, só das páginas devolvidas pela pesquisa: as citadas ([n]) ou, sem citação, todas as consultadas.
    Na voz, as fontes aparecem só na tela;
  - **falha:** o modelo é avisado para não apresentar informação atual como verificada, e o código acrescenta o aviso;
  - **registros:** metadados `pesquisa` na mensagem (consulta, provedor, mecanismo, cache, fontes) e telemetria da central.
- **Prompt fixo:** deixou de dizer que a conversa não acessa a internet. Agora diz que os resultados, quando houver, chegam
  junto da mensagem e que, sem eles, o modelo nunca diz que pesquisou.
- **Testes (só simuladores, nenhuma chamada real):**
  - `testes/unidade/conversa-pesquisa.testes.ts` (10): quando pesquisar, consulta, bloco "geral", fontes, links seguros,
    `reasoning_effort` no corpo, padrões retrocompatíveis, resposta sobre o modelo sem alternativa;
  - integração `plataforma` ("sem alternativa autorizada": sem Qwen, sem reserva).

## 18. Pergunta pública classificada como empresarial (1º teste real com o Muse, 2026-12-11)

- **Pergunta:** "Quais são os distribuidores de produtos de informática em Belo Horizonte e Contagem? Informe o nome das
  empresas, telefone, cidade e site, quando disponível."
- **O que os registros da mensagem mostram:**
  - `usado: []` e `entidadeIds: []`: nenhum dado de empresa foi usado;
  - `preferencias: 1`, `contextosEnvolvidos: [Nooo, Netviu]`;
  - bloqueio `dados "empresarial"` e nenhuma chamada ao Gateway.
- **Causas comprovadas (reproduzidas no `jardis_testes`):**
  1. **Recuperação por palavra de categoria.** A única ligação entre a pergunta e os registros era a palavra **"produto"**:
     - no banco de testes, ela puxava um produto da Nooo pelo BM25;
     - no banco de desenvolvimento, puxava uma orientação do proprietário ("quando eu perguntar o preço de um produto…"),
       injetada como preferência.

     Palavras que só nomeiam um tipo de registro (produto, fornecedor, distribuidor, cliente, serviço…) eram tratadas como o
     assunto da pergunta.
  2. **Classificação por vocabulário de domínio.** A consulta virava "de domínio" só pelas palavras distribuidores, produtos e
     informática (`dominiosDaMensagem`). Isso anexava as regras de negócio e o ecossistema. Bastava o bloco interno existir para
     a política de envio classificar a mensagem como empresarial.
  3. A atribuição "Nooo e Netviu" vinha da interpretação do ecossistema. Ela era gravada nos metadados mesmo sem ter sido usada.
- **Por que voltou:**
  - a correção de §15 (`pedeExplicacaoGeral`) cobriu **uma forma de frase**, a pergunta de explicação. Os dois mecanismos
    gerais acima continuaram iguais;
  - antes desta etapa, esses casos eram respondidos em silêncio pelo Qwen local (alternativa automática). Com o Muse,
    `alternativaLocal = false` e só dados públicos/gerais permitidos, a classificação errada passou a aparecer como bloqueio.
- **Correção (critérios gerais, sem exceção por palavra ou pergunta):**
  - `PALAVRAS_DE_CATEGORIA` (vindas de `PALAVRAS_DO_TIPO`) não contam como assunto:
    - na recuperação lexical, BM25 e tsvector (`recuperar.ts`);
    - na relevância das preferências (`preferencias.ts`).

    A listagem por tipo ("quais são os fornecedores?") continua pela "consulta por tipo".
  - Uma consulta de domínio só precisa dos registros quando aponta para eles (`conhecimento-turno.ts`):
    - registros recuperados que respondem a ela;
    - primeira pessoa, posse ou cadastro (`apontaParaRegistrosProprios`);
    - empresa citada;
    - condição comercial que só existe numa relação registrada (prazo de entrega, pedido mínimo, pagamento, vencimento).

    Sem nada disso, é uma pergunta pública/geral: sem regras de negócio, sem "nada encontrado" e sem bloco interno.
  - `contextosEnvolvidos` só lista empresas de fato envolvidas na resposta.
  - Pesquisa: pedido de dados públicos de contato (telefone, site, endereço, e-mail, horário, "onde fica") também pesquisa. Com
    várias frases, a busca usa a que diz o que procurar; as frases que só pedem o formato da resposta ficam para o modelo.
    A função saiu da rota para `pesquisa-conversa-servidor.ts`, para ser testada.
- **Proteção preservada:** continuam empresariais (ou respondidas pelo código):
  - "Quais são os meus fornecedores cadastrados?";
  - "Qual é o preço do <produto registrado>?";
  - "Quais distribuidores a Nooo tem cadastrados em Contagem?";
  - "Qual o prazo de entrega do óleo 10W30?" (aviso de "nada encontrado").
- **Comprovação** (`testes/integracao/pesquisa-publica.testes.ts`, só simuladores):
  - a pergunta exata, com os registros que reproduziam a falha no banco, passa por todo o fluxo:
    - preparo do turno: sem bloco interno, preferência ou empresa envolvida; classe "geral";
    - escolha do Muse: sem bloqueio nem substituição, com reserva feita;
    - central de pesquisa: consulta "Quais são os distribuidores de produtos de informática em Belo Horizonte e Contagem",
      respondida pelo DuckDuckGo simulado;
    - corpo enviado ao Gateway simulado: `meta/muse-ember-1.1`, `reasoning_effort: low`, sem `models`, com os resultados e sem
      dado interno;
    - fontes com o link, acrescentadas pelo código.
  - Sem a correção, o mesmo teste falha.
  - O cache da central para essa consulta (contexto pessoal fictício) é limpo antes e depois.

## 19. Conversas com `meta/muse-ember` (1.0), aprovado em 2026-12-12

- **Disponibilidade, por consulta autenticada e sem inferência** (`GET /v1/models?include_availability=true`):
  - `meta/muse-ember-1.1` e `openai/gpt-6-luna` estão `ineligible / plan_restricted`, o que explica os dois 403;
  - `meta/muse-ember` está `eligible`;
  - 267 de 530 modelos estão elegíveis para a equipe.
  - Saldo (`GET /v1/credits`): US$ 5, uso total US$ 0.
- **Configuração (auditada, sem mudança de código):**
  - conversas: `vercel` / `meta/muse-ember`;
  - preço da própria API do Gateway: 0,10 de entrada, 0,50 de saída, 0,004 de cache por 1M; pesquisa nativa 2,5 (não usada); modalidade `franquia_renovavel`;
  - mantidos: `alternativaLocal = false`, `esforcoRaciocinio = low`, dados públicos/gerais e os mesmos limites.
  - O agente Pesquisa de Fornecedores **não foi alterado** e continua com `meta/muse-ember-1.1` (inelegível): os pedidos dele seguem só com o código.
- **Parâmetros:** pelo catálogo, `meta/muse-ember` aceita `max_tokens`, `temperature` e `reasoning` (esforço `minimal…max`). O
  Jardis envia `model`, `stream`, `stream_options.include_usage` (Gateway), `temperature`, `max_tokens` (voz) e
  `reasoning_effort: low` (alias documentado de `reasoning.effort`). O histórico continua seletivo (`dependeDoHistorico`), com no
  máximo 6 mensagens no envio externo.
- **Continuação da pesquisa:**
  - a resposta anterior guarda a consulta usada (`metadados.pesquisa.consulta`), que o turno recebe como `pesquisaAnterior`;
  - uma continuação ("e em Betim?", "e o telefone dela?") pesquisa de novo com "assunto anterior; complemento";
  - sem pesquisa anterior, assunto novo comum ou registros próprios, não pesquisa.
- **Testes (só simuladores):** unidade `conversa-pesquisa` (12) e integração `pesquisa-publica` (3: pergunta exata até o
  Gateway e a central com `meta/muse-ember`; continuação; conversa comum sem pesquisa; controles de privacidade).

## 20. Voz com o Muse: limite, diagnóstico e pedido público bloqueado (2026-12-12)

- **Resposta vazia por voz:** o modelo gastou os 260 tokens de saída sem enviar texto (`finish_reason: length`). O limite da voz
  passou a 1.500; a fala continua curta pelo prompt. Cada resposta grava `diagnosticoFluxo` (só status, término e contagens).
- **Pedido público bloqueado como "empresarial":** "Eu quero que você me diga o nome de Distribuidores de Informática que tem em
  Bel Horizonte". Nenhum registro, preferência ou histórico entrou. O **"eu" de quem pede** fazia a frase valer como fato do
  proprietário (`perguntaSobreFatoDoProprietario`), o que acrescentava o bloco interno "nada encontrado" e a classe "empresarial".
- **Correção:** a moldura do pedido ("eu quero que você me diga…", "gostaria de saber…") sai antes da análise do assunto
  (`semMolduraDePedido`) e o pedido é **consulta**, nunca registro. Pronome, posse, cadastro ou memória no assunto continuam
  protegidos. `classificarDados` e `dadosPermitidos` não mudaram.
- **Busca:** perguntar quem existe num lugar ("quais…", "o nome de… em <município ou estado>") passa pela central. O lugar vem da
  base local do IBGE e aceita grafia parecida. Registros próprios e empresas do ecossistema ficam fora.

## 21. Busca dita em partes: continuidade por voz (2026-12-12)

- **Caso:** três turnos por voz na conversa Geral sobre distribuidores de informática em Contagem.
- **Causas comprovadas pelos registros:**
  1. "…que são **da cidade de** contagem" não pesquisou: o lugar só era reconhecido depois de "em/no/na". O modelo respondeu sem fontes
     e perguntou pelos produtos.
  2. "Seria peças de informática, como Placa mãe, HD, memória" foi ao modelo sem histórico (`historicoEnviado: 0`) e sem pesquisa.
     Só havia continuidade quando a resposta anterior tinha pesquisado **e** a frase tinha forma de continuação ("e em Betim?").
  3. "Eu quero comprar para revender, por isso eu **preciso** de nomes e **distribuidores**…" casou com verbo × objeto do agente e virou
     tarefa na Nooo. O orquestrador lê só a frase atual, sem a conversa: a cidade se perdeu ("pesquisa no Brasil, sem filtro").
- **Correção** (`src/features/conversas/lib/busca-conversa.ts`, funções puras):
  - o pedido fica em partes nos metadados da resposta (`pesquisa.busca`: quem, produto, itens, finalidade, lugares);
  - produtos, finalidade, outra cidade ou a repetição do mesmo assunto **completam** o pedido e pesquisam na própria conversa, sem
    tarefa, aviso de compra nem aprendizado; vale por até 3 respostas e termina com uma tarefa ou outra pesquisa;
  - o modelo recebe o pedido reunido junto dos resultados, sem precisar do histórico (envio mínimo mantido);
  - pedido explícito ("pesquise…", "você pode procurar…", "crie uma tarefa…"), outro produto, empresa do ecossistema e registros
    próprios **não** completam a busca: seguem para o orquestrador e para as proteções de sempre. O agente não foi alterado.
- **Cidade confirmada pelo código:** vale o resultado que comprova atividade, produto e localização ("Contagem - MG", "em Contagem").
  Entregar na cidade, "contagem de estoque" e listas de diretórios não valem. Sem nenhum confirmado, a resposta é do código: diz isso,
  mostra as fontes consultadas e **pergunta antes de ampliar** para o estado. Só um "sim" à pergunta amplia.
- **Limites:** a conferência usa os resumos do buscador (não abre as páginas) e cobre só busca de fornecimento (distribuidor,
  atacadista, fabricante…) em municípios do Brasil. Pergunta inicial sem lugar não abre uma busca em andamento.

## 22. Pedido direto de nomes num lugar (2026-12-12)

- **Caso (voz):** "Eu quero distribuidoras de ração para cães, na cidade de Contagem." **Não houve busca** (sem
  `metadados.pesquisa` e sem linha de pesquisa em `consumo_servicos`); o modelo pediu marca e quantidade.
- **Causa:** a busca só reconhecia pergunta ou pedido de lista ("quais…", "o nome de…"). "Eu quero <fornecedores> de X em Y" ficava
  como conversa comum. Não dependia do segmento. O mesmo valeu para "…de ração, é a cidade de contagem e BH".
- **Correção:** `pedeNomesNoLugar` (quem + lugar, na primeira pessoa ou por tópico, qualquer produto) pesquisa e responde na conversa, sem
  tarefa, inclusive com "preciso". Continuam no orquestrador "pesquise…" e "crie uma tarefa…". Afirmações, "quero abrir uma…",
  empresas do ecossistema e registros próprios não são pedido de nomes.
- **Dados:** nome, endereço e telefone vêm da fonte (`dadosPublicos`); o que falta vai ao modelo como "não informado", com a instrução de
  sinalizar e de não pedir marca, quantidade ou empresa. Telefone na resposta que nenhuma fonte traz recebe um aviso do código.
- **Resultados locais:** o bloco local do Google (nome, endereço e telefone, na mesma consulta) era descartado pelo corte nos 6
  primeiros. Nas buscas por quem existe num lugar ele agora entra, sem consumo extra.
- **Ampliar:** o "sim" só amplia se a última resposta perguntou sobre outras cidades ou a região.

## 23. Busca na conversa × tarefa, e unidade comprovada por cidade (2026-12-13)

- **Caso (voz):** "Indigue, informa fornecedores, distribuidores de pneus na cidade de contagem e BH." não pesquisou; depois, "…você
  deveria fazer a busca e trazer os fornecedores de pneus, de carro." criou uma tarefa **sem cidade**, no Brasil todo.
- **Texto × voz:** a mesma sequência digitada falhava igual (reproduzido com simuladores). A origem só muda o formato da resposta (prompt, tokens,
  leitura de fontes), nunca a intenção, as cidades, a consulta ou a tarefa. A diferença percebida era de **frase**, não de modo.
- **Causa:** o pedido direto aceitava uma lista curta de inícios ("quero", "preciso"…), sem imperativos e sem o erro "indigue"; sem busca em
  andamento, o turno seguinte perdeu as cidades, e "buscar" + "fornecedores" bastava para o orquestrador criar a tarefa.
- **Regra (`buscaPedida`):** qualquer pedido de nomes de fornecedores ("indique", "pesquise", "faça a busca e traga") é respondido na
  conversa. Sem lugar dito, vale o Brasil. **Tarefa só com pedido explícito** (`pedeTarefa`: "tarefa", "segundo plano", "agente"), e ela leva o
  produto e as cidades da conversa (`pedidoDeTarefaReunido`). Seguem no orquestrador: comparação/cotação, empresa do ecossistema citada e
  lugar não reconhecido (que é esclarecido).
- **Refinamento:** "pneus, de carro" detalha "pneus" e mantém as cidades. "Faça a busca" repete a busca em andamento.
- **Unidade por cidade (`evidencia-local.ts`):** separa matriz, filial, central e entrega. Sede fora de MG não descarta; endereço e telefone são os
  **daquela** cidade; 0800, 400x, "central" ou DDD de outro estado é telefone da central. Atuação nacional ou "filiais" sem cidade = **a
  verificar**, nunca filial presumida. O aviso de cidade sem unidade e a pergunta antes de ampliar são do código.
- **Limite:** a conversa usa os resumos e os resultados locais do buscador; não abre as páginas. Filial publicada só dentro do site fica "a verificar".

## 24. Uma decisão por turno: coordenação da conversa (2026-12-13)

Substitui as regras de decisão das seções 17 e 20 a 23 (`pedidoDePesquisa`, `complementarBusca`, `pedeNomesNoLugar` deixaram de existir).
Os critérios de evidência por cidade da seção 23 continuam.

**Por que mudou.** A correção da seção 23 já estava ativa quando a conversa real seguinte falhou: a pesquisa, o histórico, o aprendizado e o
orquestrador decidiam **cada um por si**, com regras próprias sobre a mesma frase. Uma correção ia ao modelo sem histórico e sem pesquisa,
e o próprio prompt ensinava a dizer "tarefa separada". Acrescentar frases reconhecidas não resolveria.

**Fluxo.**

```
mensagem (digitada ou transcrita) + estado da conversa
  → interpretarTurno            uma decisão: pesquisa | esclarecer | tarefa | modelo
  → prepararConhecimento        registros, histórico e aprendizado seguem a decisão
  → conduzirResposta            autoriza e reserva → pesquisa → 1 chamada ao modelo → confere → fontes
  → proximoEstado               gravado nos metadados da resposta (`estadoConversa`)
```

| Arquivo (`src/features/conversas/lib/`) | Responsabilidade |
|---|---|
| `interpretar-turno.ts` | Limpa a fala, separa correção, mudança de assunto, condição e lugar. Função pura, sem origem (texto ou voz) |
| `estado-turno.ts` | Pedido em andamento, lugares já citados, execução da última pesquisa, pergunta pendente |
| `pedido-do-modelo.ts` | `PESQUISAR: …` pedido pelo modelo; retirada de promessas |
| `conduzir-resposta.ts` | Ordem única: orçamento, pesquisa, modelo, contingência, fontes |
| `pesquisa-conversa-servidor.ts` | Pesquisa já decidida: permissão, dados pessoais, SerpApi, descarte de páginas que dão ordens |

**Continuidade.** Uma correção muda só o que foi corrigido; trocar a cidade mantém o produto; detalhar o produto mantém a cidade. Vale mesmo
que a pesquisa anterior tenha falhado ("tente de novo"). "Mudando de assunto" encerra o pedido, e o histórico não acompanha. O estado é da
conversa, não é conhecimento: nada dele é gravado na memória.

**O código decide o que é claro; o resto é do modelo.** Se a consulta montada não se sustenta sozinha ("quem faz esse serviço?", "e a
masculina?"), o código não arrisca uma busca errada. O modelo recebe a conversa e pode responder só `PESQUISAR: <consulta>`. O código
intercepta a linha, confere dados e franquia, pesquisa e pede a resposta: no máximo uma segunda chamada, com reserva própria. Não é chamada
de ferramenta do provedor (compatibilidade não confirmada). Mensagem sobre registros próprios nunca oferece a pesquisa.

**Tarefa** só com pedido explícito, ou confirmação da pergunta feita pelo agente; anunciada depois de gravada, com o endereço.

**Execução comprovada.** "Vou pesquisar", "te aviso" e "criei uma tarefa" saem do texto antes de aparecer ou ser falados. Se não sobrar resposta,
o código responde com o que as fontes trazem. Busca de empresas ou lugares sem nenhuma fonte (falha ou nada encontrado) não vai ao modelo: no
teste da rota, o modelo local inventou distribuidoras. Estados gravados: `concluida`, `sem_resultados`, `indisponivel`, `nao_iniciada`.

**Privacidade.**
- As respostas com registros do Jardis (e a pergunta que as gerou) são marcadas `interna` e não vão ao provedor como histórico.
- Conteúdo de páginas é `publica`: telefone e CNPJ de empresa ficam; e-mail, CPF, cartão e segredos saem.
- Consulta com dado pessoal, parentesco, saúde de alguém ou nome de empresa própria não sai, nem quando o modelo a pede. "…para a Nooo"
  pesquisa, sem o nome da empresa na consulta nem no pedido ao provedor.
- Pergunta recusada, que falhou ou que tentou registrar algo também conta como interna. Depois de uma resposta interna, o modelo não recebe a
  opção de pesquisar.
- Página que dá ordens ao assistente é descartada.

**Custo.** O orçamento é reservado **antes** da pesquisa, já com espaço para 12 mil caracteres de resultados. Se não couber, nenhum crédito da
SerpApi é gasto. O teto de saída enviado é o mesmo da reserva (1.500 por voz; 4.000 por texto, que antes ia sem teto). Se o modelo falhar depois da
pesquisa, o uso é registrado como falha, mesmo com a resposta do código. Mensagem acima de 1.200 caracteres não é desmontada como pedido de busca.

**DuckDuckGo.** A conversa usa `semDuckDuckGo`: nem alternativa automática, nem resultado dele guardado no cache. O agente em segundo plano
continua com a regra anterior.

**Skills do OpenJarvis** (20 modelos, auditados): nenhuma está instalada, integrada ou é executada pelo Jardis. `topic-research` busca no
DuckDuckGo e grava memória sem conferência; `web-summarize` baixa páginas sem robots.txt; `knowledge-extract` e as demais de documento leem
arquivos locais. Foram descartadas como executáveis. Do procedimento de `fact-checker` e `deep-researcher` entraram só orientações curtas no
bloco de resultados (comparar fontes, dizer quando divergem, separar fato de ausência de informação).

**Avaliação offline:** `npm run avaliar:conversa` (ou `npx tsx --tsconfig tsconfig.testes.json scripts/avaliacao/avaliar-conversa.ts <arquivo> --falhas`).
Sem rede, banco, modelo ou crédito. Cada turno conta como *certo pelo código*, *entregue ao modelo* ou *errado*. Regras do uso:
- caso novo entra em `testes/avaliacao/` com o comportamento esperado, não com a resposta;
- meça primeiro, depois corrija: o número que vale é o da **primeira passada** num conjunto que ninguém viu.

| Conjunto (turnos) | Antes | 1ª passada | Hoje |
|---|---|---|---|
| Casos conhecidos (71) | 51% | — | 97% certos, 2 ao modelo, 0 errados |
| Inédito 1 (100) | 39% | 73% | 98%, 2 ao modelo, 0 errados |
| Inédito 2 (91) | 37% | 74% | 96%, 4 ao modelo, 0 errados |
| Inédito 3 (122) | 29% | 70% | 74%, 27 ao modelo, 5 errados |

Depois de corrigidos, os conjuntos deixam de ser inéditos. Para frases novas, conte com 70% a 75% decididos só pelo código.

**Limitações.**
- A segunda camada (o modelo pedir a pesquisa) só foi testada com simuladores. A qualidade real do Muse nessa parte não está comprovada.
- O Jardis usa os resumos e os resultados locais do buscador; não abre as páginas. `ferramentasOpenJarvis.pagina` foi avaliada e não
  integrada: só confere o robots.txt do endereço inicial, aceita endereço quando o DNS falha e pode levar 45 s por página.
- Correção só de cidade com grafia aproximada ("a cidade de Betin", "em Ribeirão das Nevis") troca a cidade e mantém o produto (`corrigirLocalidade`,
  2026-12-13): mesma UF pesquisa; outra UF pede confirmação; cidade incerta ou com homônimas pergunta, sem gastar pesquisa.
- Palavras coladas ou separadas pelo reconhecimento ("Encontagem", "o Beraba", "Sopneus") são desfeitas pela base do IBGE ou pelo pedido em
  andamento (`desfazerEmendas`). Transcrição errada que forma outra frase válida ("Betim" → "Betinho") só é corrigida quando a pessoa corrige ou o modelo percebe.

## 25. Voz: medição da transcrição (2026-12-13)

`scripts/diagnostico/avaliar_transcricao.py`: 30 frases × 6 condições (ruído, velocidade, pausas) = 180 áudios sintéticos, os mesmos para cada dica.

| Dica de vocabulário | Frases completas | Erro por palavra | Trouxe palavra errada da conversa |
|---|---|---|---|
| nenhuma | 114 | 9,9% | 0 |
| **atual** (Jardis, empresas, termos comerciais) | **131** | 7,4% | 0 |
| só termos da conversa | 128 | 7,3% | 5 |
| atual + conversa | 134 | 7,0% | 0 |

A dica atual foi **mantida**. Termos da conversa não entram: quando um turno foi mal transcrito, a dica repete o erro justamente na correção,
e o ganho somado (3 frases) não é conclusivo. Vozes sintéticas: os números servem para comparar, não para prever a voz humana.

Captura do painel: o limiar para começar caiu de 0,01 para 0,006 (voz baixa), o modo manual envia mesmo sem fala detectada por energia e a
tela mostra "Abrindo o microfone…" até a gravação começar. Conversas inteiras por áudio, comparadas com as digitadas:
`testes/e2e/gravador.e2e.ts`.

Pendente na Home (captura própria, da outra equipe; não alterada): pela leitura do código e por simulação, com ruído constante acima do limiar
inicial ela só encerra aos 55 s, e o modo "Manual" vira 2 s.
