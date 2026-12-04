# ADR-002 — Arquitetura híbrida de inteligência artificial (modelos locais + OpenAI via API)

| Campo | Valor |
|---|---|
| Estado | **Aprovada pelo proprietário** (2026-12-04). **Preparação técnica implementada**; uso da OpenAI **não ativado** |
| Data | 2026-12-04 (correções finais da Etapa 11) |
| Decisores | Proprietário do projeto |
| Relaciona-se com | [ADR-001](ADR-001-proposta-c-arquitetura-hibrida.md) (o Jardis é a plataforma; motores são substituíveis) |

## 1. Contexto

- O Jardis roda hoje com o `qwen3.5:2b` local (Ollama, pelo executor OpenJarvis). Ele é gratuito, mas limitado em interpretação e raciocínio.
- O proprietário não pretende comprar hardware agora (GTX 1660 SUPER, 6 GB).
- O Jardis será hospedado num servidor remoto, acessível pelo celular, e precisa funcionar com o computador pessoal desligado.

## 2. Decisões aprovadas pelo proprietário

1. O Jardis utilizará uma **arquitetura híbrida de IA**.
2. O ambiente local priorizará **modelos gratuitos executados pelo Ollama**.
3. A **OpenAI poderá ser utilizada localmente** para tarefas mais complexas, mediante autorização.
4. O futuro **ambiente remoto utilizará inicialmente a OpenAI via API**, sem exigir Ollama nem GPU no servidor.
5. O ambiente remoto deverá **funcionar independentemente do computador pessoal**.
6. **A memória e o aprendizado pertencem ao Jardis**, não aos modelos.
7. A **comunicação por voz** permanecerá **independente do provedor** de IA.
8. A utilização de **serviços pagos dependerá de autorização e controle de custos**.
9. O proprietário terá **acesso integrado a todas as suas empresas numa única conversa**.
10. Futuros usuários terão **permissões restritas**. As interfaces de administração deles não são prioridade agora.

**Diretriz fundamental:** o modelo de linguagem é um componente substituível. A troca de modelo não pode exigir a
reconstrução do sistema nem provocar perda de conhecimento.

## 3. Desenho

### 3.1 Contrato comum (`src/features/motores/types/motor.ts`)

Todo motor declara:

- `provedor` e `modelo`;
- `local` e `pago`;
- `capacidades`: conversar, fluxo, estruturado, extrair, interpretar, planejar, ferramentas.

Ele implementa:

- conversa;
- geração progressiva (fluxo);
- cancelamento por `AbortSignal`;
- verificação de saúde e aquecimento (aquecimento só nos locais).

A resposta traz `provedor`, `modelo`, `duracaoMs` e `uso` (tokens). Os erros são tipados: `indisponivel`,
`tempo_esgotado`, `interrompido`, `resposta_invalida`, `nao_autorizado`, `limite_atingido` e `sem_credencial`.

### 3.2 Cliente único (`cliente-compativel-openai.ts`)

O executor OpenJarvis e a OpenAI falam a mesma API (`/v1/chat/completions`). Por isso existe **um só cliente**, e cada
provedor é apenas uma configuração: URL, modelo, cabeçalhos e o **portão `autorizar()`**, chamado antes de qualquer envio.

- **Resposta estruturada:** pedida com `response_format: json_object` e validada com Zod. JSON fora do contrato vira erro, nunca dado.
- **Instâncias atuais:**
  - `motor-openjarvis.ts`: **ativo**, Qwen 3.5 2B, somente `127.0.0.1`.
  - `motor-openai.ts`: **preparado e não registrado**.

### 3.3 Política (`politica-ia.ts`): modos local, OpenAI e automático

- **Variáveis de ambiente do servidor (só do Jardis):**
  - `JARDIS_IA_MODO`: `local` por padrão.
  - `JARDIS_IA_EXTERNO_AUTORIZADO=sim`.
  - `JARDIS_OPENAI_API_KEY` e `JARDIS_OPENAI_MODELO`.
  - `JARDIS_IA_DADOS_EXTERNOS`: `publico,geral` por padrão.
  - `JARDIS_IA_LIMITE_DIARIO_USD` e `JARDIS_IA_LIMITE_MENSAL_USD`: 0 por padrão, ou seja, nada autorizado.
  - `JARDIS_IA_EXTERNO_SUBSTITUI_LOCAL`.
- **Modos:**
  - **local:** só usa o modelo local. Se ele cair, não há resposta, e nunca uma chamada paga.
  - **openai:** usa o externo se todas as condições forem atendidas; caso contrário, cai para o local (gratuito). O contrário nunca acontece.
  - **automático:** tarefas complexas, planejamento e ferramentas vão ao externo quando permitido; o resto fica no local.
    Se o local estiver indisponível, o externo só é usado com a autorização própria `JARDIS_IA_EXTERNO_SUBSTITUI_LOCAL=sim`.
- **Critérios futuros já representados:** ambiente, complexidade, capacidade, disponibilidade, classe dos dados, limites e preferência (modo).
  O tempo de resposta e a qualidade × custo entram com a primeira medição real.

### 3.4 Custos e envio mínimo

- **`consumo.ts`:**
  - Eventos com provedor, modelo, tarefa, agente, empresa, usuário, tokens e custo.
  - Totais por período e filtro, e início do dia e do mês no fuso do proprietário.
  - Registro em memória por enquanto. A tabela no PostgreSQL entra com a primeira chamada paga autorizada.
  - Os preços **não são presumidos**: são definidos na autorização.
- **`envio-minimo.ts`:**
  - Classifica os dados do pedido (sensível > pessoal > empresarial > geral).
  - Remove o bloco de conhecimento das empresas quando "empresarial" não está autorizado.
  - Limita o histórico enviado.
  - Mascara e-mail, CPF, CNPJ, telefone, números longos e segredos.
  - Dados "sensível" **nunca** saem, nem se configurados.

### 3.5 Voz

Faster-Whisper (STT) → Jardis (qualquer provedor de texto) → Kokoro `pf_dora` (TTS). A voz não conhece o modelo de linguagem.
Por isso é possível usar um modelo mais inteligente pela API sem contratar áudio pago.

No servidor remoto, há duas opções:

- **(a)** Whisper e Kokoro no próprio servidor, em CPU. O Whisper `small` em CPU leva alguns segundos por frase; `base` é mais rápido e menos preciso. O Kokoro roda bem em CPU. Depende da capacidade e do custo da máquina.
- **(b)** Um serviço de voz separado, só se for autorizado.

## 4. Local × remoto e memória compartilhada (estratégia futura, nada implementado)

- **Uma fonte de verdade:** um **PostgreSQL oficial centralizado** (produção, remoto) guarda conversas, conhecimento, tarefas,
  auditoria e consumo. Bancos locais e remotos **não** são fontes independentes nem concorrentes.
- **Desenvolvimento local:** continua com o banco local e dados fictícios. **Nunca** é conectado diretamente ao banco de produção.
- **Uso pessoal em casa:** o navegador do PC acessa o Jardis remoto, como o celular. O Ollama local pode virar um "executor
  local" opcional, conectado **de saída** ao servidor por um canal autenticado, sem expor portas. Se o PC estiver desligado, o
  servidor usa o provedor configurado.
- **Continuidade entre dispositivos:** conversas e tarefas vivem no servidor. O dispositivo é só interface.
- **Identificação única:** UUID das entidades, fatos e alterações, já usados hoje (`jardis_id` nas notas do Obsidian).
- **Conflitos:**
  - Fatos com validade (`valido_de`/`valido_ate`) e histórico, como hoje.
  - Edição simultânea vira pendência, nunca sobrescrita (já implementado no Obsidian).
  - Escritas idempotentes por id de origem.
- **Obsidian:** o vault do proprietário sincroniza com o servidor por um agente local de sincronização, no mesmo laço atual
  (projeção + leitura das correções), com fila de pendências enquanto estiver offline.
- **Migração do conhecimento local para a produção:** exportação/importação controlada (`npm run conhecimento -- exportar`),
  com auditoria. Sem replicação bidirecional automática.
- **Tarefas com o proprietário ausente:** a fila persistente no PostgreSQL e os workers no servidor (ADR-001) entram com os agentes.

## 5. Consequências

- **Positivas:**
  - Trocar de modelo é só configuração.
  - A memória, as regras e as permissões continuam no Jardis.
  - Os custos ficam controlados por padrão (nada pago sem autorização explícita).
- **Negativas e riscos:**
  - Modelos diferentes respondem de formas diferentes. As regras determinísticas (intenção, confirmações, histórico
    comercial, responsáveis) existem justamente para não depender do modelo.
  - Mandar dados empresariais para a OpenAI exige uma decisão explícita do proprietário (`JARDIS_IA_DADOS_EXTERNOS`).
- **Não implementado nesta etapa:**
  - Chamadas reais.
  - Tabela de consumo.
  - Painel de custos.
  - Seleção automática ligada à conversa.
  - Servidor remoto e sincronização.
