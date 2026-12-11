# Formação profissional de agentes — Agente 01: Pesquisa de Fornecedores

> Criado em 2026-12-10 (Etapa 12.1, formação profissional). Vale para todo agente que receber ficha profissional.
> Situação: **implementado e testado com fontes simuladas; aguarda a validação manual do proprietário** (com uma pesquisa real
> autorizada). Nenhuma consulta real e nenhum crédito da SerpApi foram usados nesta etapa.

## 1. Diagnóstico da tarefa reprovada `e04d7b12-9fe5-4291-a402-bb04e76fbed3`

Pedido: “Jardis, pesquise distribuidores de motopeças em Belo Horizonte e Contagem para a empresa Nooo.” Execução técnica
aprovada, qualidade profissional reprovada. Fatos levantados **só dos registros** (`tarefas`, `tarefa_eventos`,
`consumo_servicos`, `mensagens`), sem nova consulta externa:

| Item | O que os registros mostram |
|---|---|
| Motor | SerpApi / Google (conta gratuita configurada pelo proprietário em 2026-12-10 19:51; Free Plan, 250/mês) |
| Consumo | 3 consultas, todas com sucesso (1 pesquisa da franquia cada; 1,3 s, 13,0 s, 14,1 s). Foram as únicas consultas SerpApi |
| Entrada gravada | `produto = "motopeças em Belo Horizonte e Contagem para a empresa Nooo"`, `regiao = null` |
| Consultas | “<frase inteira> fornecedor”, “… distribuidor atacado”, “… loja comprar”. O nome da empresa foi enviado ao Google |
| Leitura | 6 páginas no máximo, na ordem intercalada dos resultados: Instagram e Facebook (robots), Waze, e só 3 sites. Montanna, Motofort, R2 Distribuidora e as listas CNAE ficaram sem leitura |
| Classificação | O 2B só respondia “vende o produto: sim/não/incerto”. **Não existia** classificação de tipo de fornecedor nem verificação de cidade |
| Resultado | “Nacional” (telefones de SP/RJ/MG, locais Guarulhos-SP etc.) e “Expressinho Moto Alfa” (tipo errado) |
| Análise Comercial | `proxima: analise-comercial` era **incondicional** quando havia fornecedores. A tarefa filha 9f595d16 concluiu “sem preços publicados suficientes” |
| Entrega | A conversa recebeu só contagens (“2 possível(is) fornecedor(es)…”), sem nomes, cidades nem telefones |

**Causas das empresas inadequadas:**
1. A interpretação não separava as várias cidades nem a forma “para a empresa X”.
2. Faltava a competência de tipo de fornecedor.
3. Faltava a verificação de localização.
4. A ordem de leitura gastava o limite com redes sociais e mapas.

**Causa da Análise desnecessária:** a delegação era fixa no código, sem considerar o que foi pedido.

## 2. Arquitetura (sem segunda plataforma)

O mesmo contrato e o mesmo registro de agentes recebem, de forma opcional, a **ficha profissional** e a **experiência aprovada**:

| Peça | Onde |
|---|---|
| Tipo `FichaProfissional`, `ExperienciaAprovada`; `ContextoExecucao.experiencias`; `DefinicaoAgente.ficha`; `reconhecimento.perguntas`; `prepararEntrada → entendimento` | `src/features/agentes/types/agente.ts` |
| Ficha versionada do agente 01 (1.0.0) | `src/features/agentes/definicoes/ficha-pesquisa-fornecedores.ts` |
| Competências puras (sem banco/rede) | `src/features/agentes/lib/sourcing/` — `interpretacao.ts`, `classificacao.ts`, `qualificacao.ts`, `entrega.ts`, `tipos.ts` |
| Agente (fluxo de 5 etapas) | `src/features/agentes/definicoes/pesquisa-fornecedores.ts` |
| Memória profissional | tabela `experiencias_agentes` (migração 0009), `lib/experiencias.ts`, `actions/experiencias.actions.ts` |
| Limite de consultas por tarefa | `configuracoes_plataforma.pesquisa.consultasPorTarefa` (1–10, padrão 4), aplicado pelo executor |
| Interface | `/admin/agentes/[slug]` (ficha) e `/admin/tarefas/[id]` (entrega profissional e correção) |

O modelo de linguagem é um **apoio**: ele propõe se a página oferece o produto, o tipo e o nome. O código só aceita o tipo e o nome
quando estão **ancorados no texto**; evidência determinística prevalece e a divergência fica registrada (evento `modelo_proposta`).

## 3. Ficha profissional (resumo; texto integral na própria ficha e em `/admin/agentes/pesquisa-fornecedores`)

- **Identidade:** Pesquisa de Fornecedores · Especialista em Sourcing · Departamento de Compras. É compartilhado entre as empresas
  e trabalha com qualquer segmento.
- **Missão:** identificar fornecedores reais e relevantes para qualquer segmento e entregar uma lista organizada, verificável e
  honesta sobre o que foi e o que não foi confirmado.
- **Demais seções:** responsabilidades; competências; conhecimentos (tipos de fornecedor, fontes públicas, sinais de atacado,
  fonte × evidência); instruções permanentes; procedimentos; ferramentas autorizadas; contratos de entrada e de saída; critérios
  de qualidade; permissões; limites de autonomia (decide sozinho / só com aprovação / nunca); colaboração; memória especializada;
  exemplos esperados; exemplos de falhas (incluindo a tarefa e04d7b12); indicadores; histórico de versões.
- **Mudança de ficha:** só por nova versão, revisada e registrada no histórico. O agente nunca altera a própria ficha.

## 4. Metodologia (12 passos da determinação → 5 etapas registradas)

1. **Compreender o pedido e planejar.**
   - `interpretarPedido` identifica objetivo, produto, tipo (fabricante, distribuidor, atacadista, importador, varejista,
     representante, prestador ou fornecedor genérico), localizações (cidades, UF, estados, apelidos como BH/Sampa), restrições,
     informações esperadas e o pedido de análise.
   - Não há regras por segmento. A empresa do ecossistema não entra no produto nem nas consultas.
   - As premissas adotadas são declaradas. A única pergunta é sobre o produto, quando ele está ausente.
2. **Buscar na web.**
   - Uma consulta por localização, pela central de pesquisa, dentro do limite da tarefa.
   - Localizações que ficarem de fora são avisadas.
3. **Ler e qualificar.**
   - Cada fonte é categorizada: site, marketplace, post, perfil, ficha de mapa, diretório ou conteúdo.
   - Os sites são lidos por prioridade (sinais do tipo e da cidade). Perfis e fichas viram “a verificar”, só pelo resumo do buscador.
   - Para cada empresa: tipo com evidência; oferta do produto; localização (confirmada, mencionada, divergente ou não confirmada);
     contatos (telefone ≠ WhatsApp); endereço; CNPJ; preços publicados.
4. **Complementar**, só para localizações sem resultado compatível e se ainda houver consultas disponíveis.
5. **Consolidar.**
   - Duplicidades são unidas por domínio, núcleo do nome, CNPJ ou telefone. Fontes contraditórias rebaixam a empresa para
     “a verificar”.
   - A saída separa confirmados, a verificar e descartados (com motivo), com cobertura, consumo e motivo do encerramento.

Princípios:
- mencionar o produto não é fornecer;
- loja não é distribuidora;
- não ter site próprio não exclui a empresa;
- uma fonte existir não prova que a empresa atende ao pedido;
- não há quantidade fixa de fornecedores.

## 5. Contratos de comunicação

- **Jardis → agente:** tarefa com `entrada` validada pelo Zod (produto, tipo, localizacoes, restricoes, analise,
  informacoesExtras, premissas). É retrocompatível: `regiao` antigo continua aceito.
- **Agente → Jardis:** `ResultadoPesquisa` com `fornecedores[]` (situação, tipo, evidências, cidade/UF, endereço, telefone,
  WhatsApp, e-mail, site, CNPJ, fontes, data, pendências, não encontrado), `descartados[]`, `cobertura[]`, `consumo`,
  `encerramento` e `versaoFicha`.
- **Agente → Análise Comercial:** `proxima` **somente** quando a mensagem pede comparação, cotação, preço, análise ou negociação
  (`interpretacao.analise`). Não há conversa livre entre agentes.

## 6. Formato da entrega

A resposta principal da tarefa (aviso na conversa, em Markdown) contém:
- título com as contagens;
- **tabela de confirmados**: Fornecedor | Tipo | Cidade | Telefone | WhatsApp | Site;
- lista “A verificar”, com o que falta confirmar;
- descartados com motivo;
- localizações sem cobertura;
- premissas;
- consumo de consultas;
- link para as evidências.

Preço e CNPJ não são exigidos. A página da tarefa mostra cartões com cada informação, a fonte e a condição de cada dado.

## 7. Memória profissional (aprendizado sem treinamento)

- Tabela `experiencias_agentes`. Tipos: correção, procedimento, estratégia, falha, conhecimento e exemplo.
- Estados: proposta → aprovada / rejeitada / arquivada. Não há DELETE.
- RLS: só o proprietário grava e decide. Os demais leem só experiências aprovadas, dos contextos que podem ver.
- Correção feita na página da tarefa (“Corrigir classificação”: tipo correto ou “não é fornecedor”):
  - cria uma **proposta**;
  - vale nas pesquisas seguintes só depois de aprovada na ficha;
  - o motivo do descarte ou da reclassificação aparece como “correção aprovada”.
- Separação dos três tipos de informação:
  - conhecimento empresarial: incorporação pelo usuário, como antes;
  - experiência do agente: esta tabela;
  - informação externa temporária: o resultado da tarefa, com data.
- O agente nunca grava experiência sozinho e nunca altera instruções, permissões ou competências.

## 8. Avaliação profissional (fontes simuladas)

- Cenários em `scripts/avaliacao/pesquisador-cenarios.ts`. Domínios `.test` e nomes “Fictícia”.
- Segmentos: motopeças, embalagens, colchões, material hospitalar e informática.
- Casos cobertos:
  - distribuidor × varejista;
  - prestador × fornecedor;
  - cidade errada;
  - duplicidades;
  - telefone ausente;
  - sem site próprio;
  - fontes contraditórias;
  - resultados insuficientes;
  - pedidos naturais;
  - pesquisa sem pedido de análise;
  - orçamento de consultas esgotado.

Indicadores medidos: relevância, precisão de descarte, cobertura, qualidade dos contatos, rastreabilidade e consumo.

```
NODE_OPTIONS=--conditions=react-server npx tsx scripts/avaliacao/avaliar-pesquisador.ts [--sem-modelo] [--json saida.json]
```

| Execução | Resultado (2026-12-10) |
|---|---|
| Sem modelo (competências do código) | 5/5 cenários: relevância, descarte, cobertura e rastreabilidade de 100%; 0 falhas profissionais |
| Com o Qwen 3.5 2B local | 0 falhas profissionais na entrega. Das 18 propostas do modelo: tipo igual à decisão final em 13, diferente em 4, indeterminado em 1. Disse “oferece” em 4 páginas que o código descartou (loja, oficina, assistência) |
| Teste de integração | `testes/integracao/pesquisador.testes.ts` (cenários, memória/RLS, limite de consultas, reconhecimento natural) |

**Limitações do 2B (comprovadas):**
- não distingue bem os tipos (chamou distribuidora de “varejista” e oficina de “atacadista”);
- diz “oferece” em páginas que só mencionam o produto;
- às vezes não devolve o nome.

Por isso o modelo só propõe, e a decisão é da evidência. Os cenários são simulados: a qualidade em páginas reais (layouts
variados, páginas sem texto, bloqueios) só será conhecida na validação com pesquisa real autorizada.

## 9. Pendências conhecidas

- Correções em linguagem natural pela conversa (“a Fulana é varejista”) ainda não viram proposta. Por enquanto a correção é feita
  na página da tarefa.
- Qualificação aprofundada (agente próprio): não criado, por determinação.
- Validação real com a SerpApi: depende do proprietário.
- A interpretação deixa expressões como “na cor preta” dentro do produto (não inventa localização).

## 10. Aperfeiçoamento após a 2ª validação reprovada — ficha 1.1.0 (2026-12-10)

### 10.1 Diagnóstico da tarefa `d4fbc351-8c0b-4d8d-8fa8-178ba3f1e701`

Fonte: só os registros (tarefa, eventos, `consumo_servicos` e o cache da central). Nenhuma consulta nova.

**O que funcionou:**
- interpretação: tipo distribuidor, produto motopeças, Belo Horizonte (MG) e Contagem;
- sem Análise Comercial;
- a Nooo não apareceu nas consultas, e nada do conhecimento interno foi enviado.

**Consumo:**
- 2 consultas SerpApi/Google, ambas pagas pela franquia (`doCache = 0`): “distribuidora de motopeças Belo Horizonte MG” (8 resultados) e “distribuidora de motopeças Contagem” (7);
- o cache **não influenciou** esta execução. Ele expira em 24 h: a mesma consulta repetida nesse prazo viria do cache, sem custo e com os mesmos resultados.

**O que o Google devolveu:**
- **Nenhum site próprio de distribuidora.** Vieram:
  - guias de empresas (fichas e listas);
  - listas por CNAE de varejo;
  - perfis e posts do Instagram e do Facebook;
  - um mapa (maptons) com a “Nacional Distribuidora de Motopeças Contagem”.
- Os resultados locais (`local_results`) não eram lidos pela central. Não dá para saber se vieram, porque a resposta bruta não foi guardada.

**Causas comprovadas:**

| # | Falha | Classificação |
|---|---|---|
| 1 | Listas de várias empresas (`guia.contagem.br/…/pagina2`, “223 endereços”) e fichas de guia foram tratadas como site próprio de **uma** empresa. Telefones e endereços de empresas diferentes foram misturados: “MG MOTO PECAS” ficou com um telefone (11) e um endereço no PA | extração/categorização (código) |
| 2 | Nomes de localidade apresentados como empresa (“Belo Horizonte MG”, “Belo Horizonte, MG”): na escolha do nome pelo título, a parte “cidade UF” vencia | identificação (código) |
| 3 | “Moto peças” / “MOTO PECAS” não era reconhecido como “motopeças”, o que gerou a pendência “oferta não confirmada” | extração (código) |
| 4 | A única distribuidora clara (Nacional, no mapa) foi **perdida**: a leitura falhou e o resumo do buscador, com nome, endereço e telefone, foi descartado | estratégia (código) |
| 5 | “Cobertura atendida” contou prováveis **sem tipo comprovado** e encerrou com 2 de 4 consultas, sem reformular | avaliação/encerramento (código) |
| 6 | Na consolidação, duas fichas do mesmo guia foram unidas pelo domínio | consolidação (código) |
| 7 | O 2B classificou 4 páginas de guia como “varejista”. Ancorado numa palavra da página inteira, deu “distribuidor” a uma ficha (a palavra vinha de outra parte da página) | modelo (limitação) + ancoragem ampla (código) |

A maior parte das falhas é do código e da estratégia, não do modelo.

### 10.2 Correções (gerais, sem regra por segmento ou cidade)

- **Ciclo profissional limitado:** compreender → planejar → executar → **avaliar** → **reformular** → verificar → entregar (`lib/sourcing/estrategia.ts`).
  - **Avaliação por localização:** “atendida” = ao menos 1 confirmado; “parcial” = só compatíveis a verificar; “sem resultado”.
  - **Reformulação:** outra formulação do tipo, sinônimos comerciais e sinais B2B (“para lojistas”, “para revenda”), e fontes locais (“telefone endereço”). Começa pela localização menos tentada.
  - **Verificação:** pesquisa o candidato promissor pelo nome e pela cidade.
  - **Limites:** nunca uma consulta equivalente (mesmas palavras relevantes), no máximo 6 rodadas, e dentro do orçamento da tarefa.
  - **Encerramento sempre justificado:** qualidade suficiente, orçamento esgotado, duas rodadas sem novos, estratégias esgotadas ou franquia indisponível.
- **Identificação** (`lib/sourcing/identidade.ts`):
  - localidade × nome;
  - ficha × lista de diretório;
  - leitura só do **trecho da empresa** numa ficha de guia;
  - DDD de outro estado e endereço em outra UF são **apontados** (o contato não é descartado);
  - domínios de guias e mapas não unem empresas;
  - títulos truncados (“…”);
  - “Cidade (UF)” no pedido.
- **Falha de leitura** não apaga o candidato: o resumo do buscador é avaliado (`site_nao_lido`).
- **Confirmação por terceiros** (guia/mapa), só quando:
  - o tipo está no próprio nome da empresa (ou na categoria do mapa);
  - a localidade está confirmada;
  - o produto aparece;
  - há contato coerente com a região.

  A entrega rotula esses casos (“confirmado por guia/mapa”).
- **Produto:** formas compostas e com hífen (“moto peças” = “motopeças” = “moto-peças”).
- **Limites do agente:** 12 páginas e 12 chamadas ao modelo. As consultas continuam limitadas pela configuração (padrão 4).
- **Entrega:** mostra reformulações, motivo do encerramento e confirmação por terceiros. Os eventos novos (`avaliacao`, `reformulacao`) aparecem na página da tarefa.

### 10.3 Pesquisa empresarial local pela SerpApi

Documentação consultada em 2026-12-10: `serpapi.com/local-pack`, `/google-maps-api`, `/google-local-api` e `/pricing`.

| Modalidade | Custo | Decisão |
|---|---|---|
| `local_results` dentro da resposta da pesquisa Google já feita | Documentado como parte do mesmo JSON: nenhuma requisição adicional | **Aproveitado** pela central (até 5 empresas: nome, categoria, endereço, telefone, site) |
| Google Maps API (`engine=google_maps`) | Requisição própria; cada resposta bem-sucedida conta 1 pesquisa da mesma franquia (250/mês no plano gratuito); paginação provavelmente também (não documentado) | **Não habilitada.** Pode ser a melhor fonte para empresas regionais, mas depende de autorização e de um orçamento por tarefa |
| Google Local API (`engine=google_local`) | Requisição própria (1 pesquisa) | **Não habilitada** (mesmo motivo) |

A página de preços não informa se o plano gratuito cobre todas as APIs. Pesquisas em cache (1 h, parâmetros idênticos) não contam.

### 10.4 Avaliação

- **Cenários fictícios:** 9 cenários (`scripts/avaliacao/pesquisador-cenarios.ts`), 0 falhas profissionais, sem modelo e com o Qwen 3.5 2B.
  - Do 2B: 23 propostas; tipo igual à decisão final em 18, diferente em 4, indeterminado em 1.
  - Casos novos:
    - nenhum confirmado na 1ª tentativa, depois reformulação;
    - resultados irrelevantes;
    - cobertura geográfica insuficiente;
    - nomes de localidade;
    - ficha de diretório com dados de outra empresa;
    - DDD de outro estado;
    - resultados locais;
    - franquia esgotada;
    - encerramentos justificados.
- **Reprodução offline da tarefa real** (`scripts/avaliacao/reproduzir-tarefa-real.ts`): usa os resultados preservados no cache. As reformulações recebem “sem resultados”, porque não foram feitas, e as páginas não são lidas, porque os textos não foram preservados. Com as mesmas evidências:
  - os nomes saem corretos;
  - a Nacional Distribuidora é mantida (a verificar, com telefone 31) em vez de perdida;
  - o WhatsApp com DDD de outro estado é apontado;
  - as empresas do mesmo guia não se misturam;
  - as 4 consultas são usadas (2 reformulações/verificações), com o motivo do encerramento.

  **Não é prova de qualidade em pesquisa real.**

## 11. Google Maps pela SerpApi — ficha 1.2.0 (2026-12-10)

**Autorização:** o proprietário autorizou o Google Maps pela SerpApi **exclusivamente dentro da franquia gratuita**. Nenhuma cobrança foi habilitada e nenhum crédito real foi consumido na implementação.

**Fontes:** `serpapi.com/google-maps-api` e `/maps-local-results`, consultadas em 2026-12-10.

### 11.1 Integração à central de pesquisa

- **Requisição:** `engine=google_maps`, `type=search`, `hl=pt-br`, `google_domain=google.com.br`. A cidade vai no próprio `q`: a documentação diz que `location` exige zoom (`z`/`m`) e não combina com `ll`.
- **Resposta:** `local_results` (lista de empresas) ou `place_results` (um único lugar).
- **Dados aproveitados:** nome, categoria, endereço, telefone, site e o CID do Maps (`data_cid`, que vira o link público).
- **Franquia e consumo:**
  - a reserva atômica é por provedor (`serpapi`), então o Maps usa a **mesma franquia** e as mesmas proteções (saldo oficial, limite por hora, teto autorizado);
  - cada consulta é uma linha em `consumo_servicos`, com `mecanismo = google_maps`;
  - a paginação (`start` = 20, 40…) é **outra requisição e outra reserva**, registrada com `detalhe.pagina`. O agente não pagina, porque o limite de 4 consultas é compartilhado.
- **Cache:** a chave inclui o mecanismo e a página. A mesma frase no mapa e na web são pesquisas diferentes.
- **Falhas:** sem SerpApi, sem franquia ou com falha, a central usa o **DuckDuckGo automaticamente** com a mesma frase. O agente então registra essa consulta como pesquisa na web e não a repete.
- **Painel:** Configurações → Provedores e consumo mostra a SerpApi “por mecanismo” (Google, Google Maps, Bing), com sucessos, falhas e cache.

### 11.2 Estratégia do agente

- **Ordem das fontes:**
  - **Fornecedores regionais** (cidade ou estado): o plano começa pelo mapa em cada localização. Depois vem a pesquisa normal do Google, para complementar (sites próprios e guias) e verificar (nome + cidade).
  - **País inteiro:** só a pesquisa normal.
- **Orçamento:** o limite da tarefa (padrão 4) é **compartilhado** entre os mecanismos. Não foi aumentado.
- **Quando uma localização está suficientemente pesquisada** (relevância e abrangência):
  - com **3 confirmados**; ou
  - com ao menos **1 confirmado depois de pesquisadas todas as fontes pertinentes** (mapa e web).

  Um único achado no mapa não encerra a cidade.
- **Categoria do mapa:**
  - é **indício de conteúdo, não identidade**: sozinha, não comprova a atividade (por exemplo, “Atacadista de…”) e não permite a confirmação por terceiros;
  - a empresa fica “a verificar”, com a ressalva “Tipo indicado só pela categoria do mapa…”;
  - a confirmação por terceiros continua exigindo o tipo no próprio nome, a localidade confirmada, o produto e um contato coerente.
- **Empresa do mapa com site:** o **site próprio é lido**, sem consumir pesquisa (confirmação por site próprio). O telefone e o endereço do mapa completam o que a página não publicou, marcados como trecho do buscador.
- **Separação das empresas:** cada empresa do mapa é um candidato próprio, chaveado pelo nome. DDD de outro estado continua apontado.
- **Mecanismo nas evidências:**
  - por consulta (`dados.buscas`, página da tarefa e entrega);
  - por fornecedor (“Encontrado em”, selo na página da tarefa);
  - por reformulação.

### 11.3 Testes

- **Unidade (187):** parâmetros e respostas do Maps, categoria × identidade, abrangência, equivalência por mecanismo, complemento do mapa.
- **Integração (147):**
  - Maps pela mesma franquia: cada consulta e página contadas, dados estruturados, mesma frase na web ≠ cache do mapa;
  - Maps sem SerpApi cai no DuckDuckGo;
  - novo cenário `eletricos-mapa`: mapa primeiro, web para complementar, 4 consultas, categoria “atacadista” não confirma, varejista descartado, DDD apontado, site lido, mecanismo nas evidências.
- **Avaliação:** 10 cenários fictícios, 0 falhas sem o modelo.
- **Reprodução offline da tarefa d4fbc351:** como não há dados do mapa preservados, cai na pesquisa normal. Não comprova a qualidade do Maps real.

### 11.4 Limitações

- A qualidade real do Maps para cada segmento só será conhecida na validação do proprietário.
- A cobertura das APIs no plano gratuito e o custo da paginação não constam da documentação. A conta do proprietário (Account API) mostrará o consumo.
- A categoria “Loja de…” no mapa ainda leva ao descarte por varejo, com a evidência mostrada. Uma distribuidora cadastrada como “loja” no Google pode ser descartada.

## 12. Interpretação geográfica, sinais da atividade e cobertura — ficha 1.3.0 (2026-12-10)

### 12.1 Diagnóstico comprovado (pelos registros, sem consultas novas)

| Tarefa | Origem | Localizações gravadas | Efeito |
|---|---|---|---|
| `b43ba687-38f2-4493-b7b3-e7d0bdeaafe4` | voz | `["Belo Horizonte de Contagem"]` | A transcrição trocou “e” por “de”; o intérprete aceitava qualquer sequência curta de palavras como cidade. As 4 consultas usaram o lugar inexistente; distribuidoras reais de BH e Contagem (R2, Kalango, Nacional) foram descartadas como “fora da localização pedida”. 0 confirmados. |
| `8d8b5e3c-e577-4e10-bf97-0b22e6a2277b` | texto | `["Cidades de Belo Horizonte", "Contagem", "Em Minas Gerais"]` | A expressão introdutória (“cidades de”) e a preposição (“em”) ficaram no nome; o estado virou uma 3ª localização e gastou uma consulta; distribuidoras de BH (R2, LFX, Ciclone, Automarcas) foram descartadas pela verificação de localização. |

As duas tarefas rodaram com a ficha 1.1.0 (o Google Maps entrou depois). As transcrições originais continuam preservadas nas mensagens.

### 12.2 Interpretação geográfica (`lib/sourcing/geografia.ts`)

- Base **local** de municípios do IBGE (`lib/sourcing/dados/municipios-ibge.ts`, 5.571 municípios em 27 UFs, obtida uma vez da API
  pública de Localidades do IBGE; o cabeçalho explica como regenerar). Nenhuma consulta externa por pedido.
- Cada trecho é classificado como país, estado, região (“região metropolitana de X”, “Grande X”, “região sul”), bairro,
  “Cidade - UF”/“Cidade (UF)”, município do IBGE, apelido (BH, Sampa, POA…) ou desconhecido. Preposições, conjunções e
  expressões introdutórias (“nas cidades de”, “em”, “no”) nunca fazem parte do nome.
- Um estado citado junto de cidades **qualifica** as cidades (premissa declarada) e não vira outra localização. Um estado ou país
  sozinho continua sendo pesquisa ampla (estadual, nacional, internacional).
- Homônimos: o estado citado ou o das outras cidades decide; sem contexto, premissa “existe em N estados; pesquisei sem filtrar”.
- Limitação conhecida: um nome estrangeiro que também é município brasileiro (ex.: “Buenos Aires”, PE) só é entendido como exterior
  com o país citado.

### 12.3 Validação antes de consumir créditos (voz e texto)

- Trecho desconhecido que é a junção de dois lugares (“A de B”, ambos municípios/estados) ou que difere de um único município por
  1–2 letras (“Contajem”) → `prepararEntrada` devolve uma **pergunta** (“Você quis dizer Belo Horizonte e Contagem?”), o
  orquestrador não cria tarefa e nada é consultado. A resposta traz o “Pedido sugerido”, que troca só o trecho da localização.
- “Sim” (ou “isso”, “pode pesquisar”…) na mensagem seguinte usa o pedido sugerido (`pedidoConfirmado`); a mensagem original e a
  transcrição continuam gravadas como foram. Nomes reais com “de” (Rio de Janeiro, Ribeirão das Neves) não disparam a pergunta.
- Voz: Faster-Whisper e Kokoro não foram alterados. A dica de vocabulário (`vozes-texto.ts`) só influencia a decodificação; a troca
  de “e” por “de” é acústica e é tratada pela validação acima (sem substituição de palavras às cegas).

### 12.4 Sinais da atividade (revisão de duas decisões da 1.2.0)

- Nome, categoria do mapa, resumo do buscador e texto da página são **sinais independentes** (`sinaisDoTipo`). O tipo no nome
  deixou de ser obrigatório: a confirmação por terceiros exige **dois sinais compatíveis e nenhum contrário** (ex.: categoria
  “Distribuidor de autopeças” + resumo “venda no atacado para lojistas”).
- Categoria “Loja” não descarta mais sozinha: com sinal compatível (ex.: nome “Distribuidora”), a empresa fica **a verificar**, com
  a ressalva “Evidências contraditórias sobre a atividade… — confirme”. Sem nenhum sinal compatível, o descarte continua.
- Novos sinais de atacado: “atendemos lojistas/revendedores”, “para revenda”, “seja revendedor”, “cadastro de clientes CNPJ”,
  “pedido mínimo”. Um único sinal gera a pendência “atividade indicada por um único sinal”.
- As palavras do produto pedido não viram nome de empresa (“Atacado de Motopeças e Distribuidor de Motopeças” → “LFX MOTOPARTS”).

### 12.5 Cobertura e encerramento

Uma localização é atendida com 3 confirmados **com contato comercial** (referência operacional, não cota) ou com ao menos um
confirmado com contato depois de todas as fontes pertinentes e **sem candidato compatível ainda a verificar**. Caso contrário, o
orçamento restante (limite de 4 consultas, inalterado) vai para verificar candidatos; nada é inventado para completar a lista.

### 12.6 Testes e reprodução

- Unidade e integração: formulações naturais, nomes compostos, estados diferentes, estado/país/região/exterior, homônimos,
  erros de transcrição e grafia, pergunta sem tarefa e confirmação por “sim”, sinais contraditórios, loja sem sinal, um único sinal.
- Cenário simulado `autopecas-sinais` (distribuidor sem a palavra no nome confirmado pelo site; distribuidora cadastrada como loja
  → a verificar; loja descartada; estado no fim do pedido).
- `reproduzir-tarefa-real.ts` usa agora a **mensagem original** da conversa: b43ba687 → pergunta de esclarecimento (nenhuma
  consulta); 8d8b5e3c e d4fbc351 → as duas cidades corretas; os resultados preservados são reaproveitados por cidade
  (aproximação declarada, sem leitura de páginas), por isso não há confirmados na reprodução. **Reprodução simulada não comprova a
  qualidade real**; a validação real fica com o proprietário.
