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
