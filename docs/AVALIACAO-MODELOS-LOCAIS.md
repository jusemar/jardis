# Avaliação de modelos locais: Qwen 3.5 2B × 4B (2026-12-06)

Comparação controlada com dados fictícios, sem chamadas externas.

> **Decisão do proprietário (2026-12-06): o Qwen 3.5 2B continua padrão.** O `qwen3.5:4b-q4_K_M` foi removido do Ollama no
> mesmo dia (nenhum serviço dependia dele; 3.170 MiB recuperados). Os resultados abaixo ficam como registro. Para avaliar outro
> modelo no futuro: baixar com autorização e usar `scripts/avaliar-modelos.ts` + e2e com `JARDIS_MODELO_MOTOR`/`JARDIS_MODELO_EXTRATOR`.
Script reutilizável: `scripts/avaliar-modelos.ts` (fases 1–3); fases 4–5 pelo e2e (`testes/e2e/conhecimento.e2e.ts` e
`conversas.e2e.ts`), trocando só `JARDIS_MODELO_MOTOR`/`JARDIS_MODELO_EXTRATOR`. Ollama com `OLLAMA_MAX_LOADED_MODELS=1`
durante a avaliação (nunca dois modelos na GPU).

## 1. Modelos

| | 2B (padrão) | 4B (avaliado) |
|---|---|---|
| Identificador Ollama | `qwen3.5:2b` (= `qwen3.5:2b-q8_0`, digest `0689d44085e0`) | `qwen3.5:4b-q4_K_M` (digest `d8b0f5e9760c`) |
| Parâmetros / quantização | 2B / Q8_0 | 4,2B / Q4_K_M |
| Arquivo | 2,7 GB | 3,3 GB |
| Por que essa quantização | — | A tag `qwen3.5:4b` do catálogo não declara a quantização; q8_0 (5,2 GB) e bf16 (9,3 GB) não cabem com a voz em 6 GB de VRAM |

Hardware: GTX 1660 SUPER 6 GB (voz Whisper `small` + Kokoro ocupa ~1,3 GB), WSL com 9,7 GiB de RAM, 6 CPUs.

## 2. Qualidade (mesmas mensagens, contratos e contexto)

| Fase | 2B | 4B |
|---|---|---|
| 1. Resposta direta, prompt neutro (18 casos) | Sem datas inventadas; frases menos naturais ("Você está corretamente informando…"), perguntas desnecessárias, ofereceu ajuda num pedido de compra | Sem invenção; mais fiel e natural; recusou corretamente executar a compra |
| 1b. Prompt real **antigo** + intenção `conversa` (testes 10/12, 5 repetições) | Inventou em **4/5** (teste 10) e 1/5 (teste 12) | 0/5 e 0/5 |
| 1c. Prompt real **novo** (mesmo cenário) | 0/5 e 1/5 | 0/5 e 0/5 |
| 2. Classificação de intenção pelo modelo (18 casos) | 13/18 (usa "orientacao" demais) | 16/18 |
| 2b. Classificação determinística do Jardis (independe do modelo) | 17/18 depois das correções (uma atualização aparece como "registro"; o histórico é criado do mesmo jeito) | idem |
| 3. Extração estruturada (29 campos esperados) | 25/29 (falhou frase curta — o fallback cobre; "trimestral" virou "mensal") | 26/29 (perdeu fornecedor numa atualização e produto numa frase curta; periodicidade nula) |
| Ambos | Inventaram `prestador = Netviu` numa despesa: ignorado, porque papéis são decididos pelo código | |
| 4–5. e2e de conhecimento (43 verificações, código final) | **42/43** (a falha era o critério do teste: "não estão registradas" não era reconhecido; corrigido) | **40/43**: o extrator não obteve "resmas de papel A4 R$ 28" nem "cartões de visita R$ 120"; a correção F dependia desse registro |
| e2e de conversas, texto e voz (38) | 38/38 | 38/38 |
| Recuperação em outra conversa (testes 11 e pessoal) | Correta; um erro de português ("Você estudia") | Correta e natural |
| Pedido ambíguo "Organize isso para mim." | Não grava; resposta prolixa | Não grava; mencionou "clientes Jaaa e Nooo" sem base |

**Leitura:** o 4B conversa melhor e inventa menos sob prompt carregado, mas **extraiu pior** dados comerciais curtos neste
conjunto — a primeira prioridade (compras) depende justamente da extração. Maior não foi melhor em tudo.

## 3. Desempenho e recursos

| Medida | 2B | 4B |
|---|---|---|
| Carga fria (`load_duration`) | 7,5 s | 6,7 s |
| Resposta direta (mediana / máx.) | 561 / 1654 ms | 960 / 1534 ms |
| Velocidade de geração | 75 tok/s | 56 tok/s |
| Classificação de intenção (mediana) | 422 ms | 942 ms |
| Extração (mediana; fornecimento) | 1,9 s; 3,3 s | 3,5 s; 4,2 s |
| VRAM do modelo (`ollama ps`, ctx 16k, 100% GPU) | 2479 MiB | 3391 MiB |
| VRAM total com voz — mediana / pico no e2e | 4559–4623 / 5089 MiB | 5475 / **5867 MiB de 6144** |
| RSS do runner | 1,2–1,9 GB | 1,2–3,2 GB |
| CPU durante a geração | ~1 núcleo | ~1 núcleo |
| Texto: primeiro texto visível (curta/média/longa) | 2,1–2,3 / 1,3 / 1,2–1,3 s | 5,4 / 2,4 / 2,4 s |
| Texto: resposta completa longa | 3,3–7,6 s | 10,2 s |
| Estabilidade | Sem erros, 25/25 camadas na GPU | Sem erros, 33/33 camadas na GPU; só avisos informativos de pressão de RAM (também ocorrem com o 2B) |

## 4. Impacto na voz

- A latência fala→áudio é dominada pela transcrição, pela espera do fim da fala e pela síntese: **2B 6,2–9,6 s; 4B 6,8–8,4 s**
  (mesma faixa, com variação entre execuções maior que a diferença entre modelos).
- "Ouvir" (resposta longa): 2B 4,6–7,1 s; 4B 5,9 s.
- **Risco do 4B:** com a voz ligada, o pico chegou a **5867 de 6144 MiB** (sobram ~280 MiB). Qualquer aumento de contexto,
  outro processo na GPU ou um segundo modelo leva a descarga para a CPU ou falha. O 2B deixa ~1 GB livre.

## 5. Recomendação

**Manter o 2B como padrão por enquanto.** O 4B melhora a naturalidade e reduz a invenção, mas:
1. extraiu pior dados comerciais (1ª prioridade);
2. dobra a latência de texto;
3. deixa a VRAM no limite com a voz.

As causas dos testes 10–12 foram resolvidas **no código** e valem para os dois. Se o proprietário preferir a conversa do 4B,
a opção intermediária é usar o 4B só no motor de conversa e manter o 2B no extrator — **mas isso troca de modelo na GPU a cada
mensagem com aprendizado** (carga de ~7 s), por isso não é recomendada sem novo teste. A troca é só por configuração
(`JARDIS_MODELO_MOTOR`, `JARDIS_MODELO_EXTRATOR` e `default_model` do executor).

## 6. Limitações conhecidas do Qwen 2B (modelo padrão)

- Cede a instruções carregadas (por isso as regras de negócio só entram em mensagens empresariais).
- Sem conhecimento recuperado, tende a "completar" com fatos plausíveis: a resposta "não encontrei registro" depende do bloco
  dinâmico e não é 100% garantida.
- Erros ocasionais de português ("Você estudia") e de periodicidade na extração (trimestral → mensal).
- Contexto curto para planejamento longo; raciocínio de múltiplas etapas limitado — adequado para conversa, consulta e extração
  com validação do código; agentes complexos poderão exigir um provedor mais capaz, mediante autorização.

## 7. Limitações da avaliação

Amostras pequenas (18 + 8 casos, um e2e completo por modelo), temperatura de produção, um único computador. A variação entre
execuções do mesmo modelo foi da mesma ordem de algumas diferenças medidas.

## 8. Painel de consumo (pré-requisito da OpenAI)

Ver `ROADMAP.md` (arquitetura híbrida) e `REAPROVEITAMENTO-OPENJARVIS-E-MATHEUS.md` §1. Em resumo: a telemetria do OpenJarvis
serve de referência de **esquema**; seus limites de orçamento não bloqueiam nada e seus preços são fixos no código, então os
controles do Jardis serão próprios, persistentes e com bloqueio antes do envio.
