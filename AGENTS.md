# AGENTS.md — Diretrizes permanentes do projeto Jardis

> Leia este arquivo inteiro antes de qualquer tarefa neste projeto.
> Ele vale para qualquer agente de desenvolvimento (humano ou IA) e para todas as etapas.
> Criado na Etapa 05 (2026-11-29), atualizado nas Etapas 06, 07, 08, 09, 10, 11 (prioridades, memória, arquitetura híbrida de IA e aprendizado generalizado) e 12.1 (multiagentes, núcleo compartilhado, central de pesquisa e provedores, formação profissional do agente 01, inteligência híbrida dos agentes). Atualize-o sem apagar o histórico.
> **Metodologia:** uma nova sessão para cada grande etapa; a documentação em `docs/` preserva o contexto entre sessões.

## 1. Identidade

- O nome oficial e definitivo da plataforma é **Jardis**.
- Não use "Jardes", "Jards" ou "Jarvis" para nomear a nossa plataforma.
- Preserve os nomes de terceiros, especialmente **OpenJarvis** (infraestrutura de agentes que usamos) e
  **Jarvis do Matheus** (projeto de terceiros avaliado na Etapa 07, `docs/JARVIS-MATHEUS.md`).
- **Não renomeie diretórios existentes** só por causa do nome: `~/jardes-stack/` e os scripts
  `jardes-*.sh` mantêm o nome antigo de propósito, porque configurações e caminhos dependem dele.
  O nome novo vale para código, documentação e interface novos.

## 1.1 Prioridade estratégica permanente (Etapa 11, determinação do proprietário)

**O Jardis existe para trabalhar efetivamente para o proprietário.** Nenhuma funcionalidade secundária pode desviar o
desenvolvimento desta ordem:

1. **Primeira prioridade — compras e operação comercial (inicialmente na Nooo):** aprender sobre fornecedores; pesquisar e
   descobrir novos fornecedores; cadastrá-los automaticamente; realizar cotações; comparar preços e condições; negociar;
   acompanhar solicitações e respostas; auxiliar decisões de compra; comprar mediante as autorizações necessárias; atualizar
   preços, disponibilidade e informações dos produtos nos catálogos (inclusive sem intenção imediata de compra).
2. **Segunda prioridade — marketing (da Netviu, para Nooo, Vincis e ela mesma):** pesquisa de mercado, campanhas, conteúdo,
   divulgação, gestão e acompanhamento, redes sociais e análise de resultados. É urgente, mas começa **depois** da primeira.

## 1.2 Ecossistema empresarial integrado (Etapa 11)

- O proprietário administra um ecossistema de empresas e projetos interligados: **Nooo**, **Netviu**, **Vincis**, **Jaaa**,
  futuras empresas e o seu **contexto pessoal**. A Netviu presta marketing, desenvolvimento e tecnologia às demais; o Jaaa
  conecta clientes e atendimentos vindos dos sites do ecossistema; a Nooo tem fornecedores, produtos, compras e catálogo próprios.
- **A separação por empresa existe para organização, rastreabilidade e controle de permissões — não para limitar a
  inteligência nem as tarefas autorizadas pelo proprietário.**
- O proprietário conversa com o Jardis num **único chat ("Geral")**, por texto ou voz, sem selecionar empresa. O Jardis
  identifica as empresas envolvidas e pede esclarecimento quando a ambiguidade for relevante.
- A autorização transversal é **explícita** (`perfis_plataforma.acesso_transversal`), validada no servidor e no RLS.
  Futuros usuários terão acesso restrito às empresas e funções autorizadas. **Um agente nunca recebe mais permissões que o
  usuário responsável.**

## 1.3 Arquitetura híbrida de IA (decisões aprovadas pelo proprietário em 2026-12-04; ADR-002)

1. O Jardis utilizará uma arquitetura híbrida de inteligência artificial.
2. O ambiente local priorizará modelos gratuitos executados pelo Ollama.
3. A OpenAI poderá ser utilizada localmente para tarefas mais complexas, mediante autorização.
4. O futuro ambiente remoto utilizará inicialmente a OpenAI via API.
5. O ambiente remoto deverá funcionar independentemente do computador pessoal.
6. A memória e o aprendizado pertencem ao Jardis, não aos modelos.
7. A comunicação por voz permanecerá independente do provedor de inteligência artificial.
8. A utilização de serviços pagos dependerá de autorização e controle de custos.
9. O proprietário terá acesso integrado a todas as suas empresas em uma única conversa.
10. Futuros usuários terão permissões restritas, mas suas interfaces de administração não são prioridade agora.

O modelo de linguagem é substituível. A arquitetura híbrida deve **facilitar** a operação comercial (1ª prioridade), não atrasá-la.

## 1.4 Desenvolvimento paralelo: equipes Codex e Claude Code (2026-12-06, determinação do proprietário)

- **Codex — Home pública:** interface e navegação públicas, experiência visual, animações, representação visual da IA,
  componentes da Home e consumo dos serviços por contratos definidos (`src/app/(publico)`, `src/app/(demonstracao)`,
  `src/features/home`, `public/`, `docs/HOME-PUBLICA.md`, `testes/*/home.*`).
- **Claude Code — administração e IA:** área administrativa, conversas, IA, modelos e provedores, memória e conhecimento,
  PostgreSQL e Obsidian, APIs internas, agentes e orquestração, ferramentas e integrações, segurança e permissões, monitoramento
  e custos, automação empresarial.
- Regras de convivência:
  - um único projeto em `/home/junior/jardis` (Next.js obrigatório), sem branches, worktrees ou clones sem autorização;
  - conferir o `git status` antes de começar; **não presumir que todo arquivo modificado é da própria sessão**;
  - nunca modificar, reverter, apagar ou sobrescrever o trabalho da outra equipe; sem limpeza/restauração global do repositório;
  - commits só com os próprios arquivos;
  - não interromper serviços usados pela outra equipe sem coordenação;
  - dependências, configurações globais, autenticação, contratos compartilhados e infraestrutura: avaliar o impacto nas duas;
  - conflito real de responsabilidade: preservar o trabalho existente e informar o proprietário;
  - documentação compartilhada só com alterações pontuais, preservando o que a outra equipe acrescentou.
- Detalhes: `docs/ARQUITETURA.md` §14.

## 2. O que é o Jardis

O Jardis é uma plataforma de IA agêntica, multiusuário e multiempresa, que atua como assistente
pessoal e empresarial. Ela é uma inteligência central que:

- entende objetivos, planeja, coordena agentes especializados e escolhe ferramentas e modelos;
- executa tarefas de forma autônoma **dentro das permissões**, acompanha o que está em andamento e
  continua o trabalho mesmo com o navegador fechado;
- recupera conhecimento anterior, aprende com experiências e registra descobertas sozinha;
- comunica resultados por voz e por texto e pede autorização quando necessário.

Empresas iniciais, além de um **ambiente pessoal** independente. Novas empresas entram sem duplicar a infraestrutura.

| Empresa | Natureza e responsabilidades |
|---|---|
| **Nooo** | E-commerce: produtos, catálogo, fornecedores, cotações, compras, negociações, preços, disponibilidade, vendas |
| **Netviu** | Tecnologia, desenvolvimento e serviços. **O departamento de marketing é da Netviu**, que presta o serviço à Nooo, à Vincis e a si mesma |
| **Vincis** | Contabilidade e consultoria empresarial |
| **Jaaa** | Conecta clientes e atendimentos originados nos sites do ecossistema (contexto fictício no Jardis desde a Etapa 11; o projeto `~/jaa` não é tocado) |

**Delegação:**
- Nooo e Vincis **contratam ou autorizam** a Netviu.
- O conteúdo produzido pertence à empresa atendida.
- A autorização de marketing não dá acesso a finanças, fornecedores ou negociações.
- Nunca represente a Nooo ou a Vincis como donas do marketing.

**Direção arquitetural preferencial (em validação):** Proposta C. O Jardis é a plataforma; o OpenJarvis
é um motor de execução substituível. Ver [docs/adr/ADR-001-proposta-c-arquitetura-hibrida.md](docs/adr/ADR-001-proposta-c-arquitetura-hibrida.md).
O OpenJarvis e o Jarvis do Matheus são **fornecedores de recursos**; o Jardis não fica dependente de nenhum deles.

Detalhes nestes documentos:

| Documento | Assunto |
|---|---|
| [docs/ARQUITETURA.md](docs/ARQUITETURA.md) | Arquitetura, multiempresa, escalabilidade, stack obrigatória |
| [docs/ROADMAP.md](docs/ROADMAP.md) | Etapas concluídas e próximas, prioridades comerciais |
| [docs/MEMORIA-E-APRENDIZADO.md](docs/MEMORIA-E-APRENDIZADO.md) | Memória, Obsidian, fontes oficiais, proveniência, aprendizado |
| [docs/SEGURANCA.md](docs/SEGURANCA.md) | Regras de segurança, EgressGuard, isolamento, credenciais |
| [docs/HOME-PUBLICA.md](docs/HOME-PUBLICA.md) | Diretrizes visuais e de produto da Home pública |
| [docs/INVENTARIO-DE-RECURSOS.md](docs/INVENTARIO-DE-RECURSOS.md) | O que está instalado, testado, parcial ou planejado; auditoria de recursos nativos |
| [docs/JARVIS-MATHEUS.md](docs/JARVIS-MATHEUS.md) | Auditoria, instalação isolada e avaliação do Jarvis do Matheus (Etapa 07) |
| [docs/COMPARATIVO-MOTORES.md](docs/COMPARATIVO-MOTORES.md) | OpenJarvis × Jarvis do Matheus e estratégia de reaproveitamento por recurso |
| [docs/APLICACAO-WEB.md](docs/APLICACAO-WEB.md) | Aplicação web própria em Next.js: arquitetura consolidada, estrutura, convenções, comandos e referência Nooo (Etapa 09) |
| [docs/OBSIDIAN.md](docs/OBSIDIAN.md) | Obsidian, vault fictício, conector nativo, testes de aprendizado e arquitetura recomendada da memória (Etapa 08) |
| [docs/AVALIACAO-MODELOS-LOCAIS.md](docs/AVALIACAO-MODELOS-LOCAIS.md) | Qwen 3.5 2B × 4B: qualidade, desempenho, voz e recomendação (2026-12-06) |
| [docs/REAPROVEITAMENTO-OPENJARVIS-E-MATHEUS.md](docs/REAPROVEITAMENTO-OPENJARVIS-E-MATHEUS.md) | Levantamento de recursos reaproveitáveis do OpenJarvis e do Jarvis do Matheus, licenças (2026-12-06) |
| [docs/adr/](docs/adr/) | Registros de decisão arquitetural (ADR); [ADR-002](docs/adr/ADR-002-arquitetura-hibrida-de-ia.md): arquitetura híbrida de IA |
| [docs/PESQUISA-E-PROVEDORES.md](docs/PESQUISA-E-PROVEDORES.md) | Central de pesquisa (SerpApi/DuckDuckGo), provedores de IA, consumo, limites financeiros, cofre, voz, isolamento de builds (2026-12-10) |
| [docs/AGENTES.md](docs/AGENTES.md) | Multiagentes (Etapa 12.1): orquestrador, contrato, tarefas, fila do modelo, ferramentas, aprovações, Pesquisa de Fornecedores e Análise Comercial |
| [docs/INTELIGENCIA-HIBRIDA.md](docs/INTELIGENCIA-HIBRIDA.md) | Inteligência híbrida dos agentes (2026-12-11): Vercel AI Gateway, OpenAI Web Search, modelo e pesquisa por agente, teto por tarefa, modelos verificados, metodologia de comparação |
| [docs/FORMACAO-DE-AGENTES.md](docs/FORMACAO-DE-AGENTES.md) | Formação profissional de agentes (2026-12-10): ficha versionada, metodologia do Especialista em Sourcing, entrega em lista, experiência aprovada, avaliação profissional |

Memória e conversa Geral (Etapa 11): `docs/MEMORIA-E-APRENDIZADO.md` §19, `docs/OBSIDIAN.md` §12, `docs/ARQUITETURA.md` §10,
`docs/SEGURANCA.md` §3.7.

## 3. Regras de trabalho para agentes de desenvolvimento

1. **Uma etapa por vez.** Execute somente o que a etapa autorizada pede. Não avance sem autorização.
2. **Honestidade de status.** Sempre diferencie: *instalado*, *testado*, *parcialmente funcional*,
   *planejado*, *depende de serviço externo* e *exige desenvolvimento próprio*. Nunca apresente algo
   planejado como concluído. Use as legendas de `docs/INVENTARIO-DE-RECURSOS.md`.
3. **Aproveite o nativo primeiro.** Use os mecanismos do OpenJarvis antes de escrever código próprio.
   Alterações no OpenJarvis vão em commits pequenos na branch local `jardes-local`, com testes,
   e são registradas em `docs/INVENTARIO-DE-RECURSOS.md`.
4. **Sem complexidade antecipada.** Nada de microserviços, Kubernetes ou filas distribuídas antes
   que a demanda real exija. Prefira módulos substituíveis.
5. **O local é só desenvolvimento e testes.** A produção será hospedada externamente. Nunca exponha
   serviços locais à internet: sem túnel (`jarvis tunnel`), sem bind fora de `127.0.0.1` e sem
   alterar o firewall.
6. **Dados fictícios em testes.** Nunca use dados reais de Nooo, Netviu, Vincis ou do proprietário.
7. **Preserve os outros projetos.** Não altere `~/jaa`, `~/nuu`, `~/vincis2`, `~/netviu`, os bancos
   `jaa-postgres-local` e `nooo-postgres-local`, o Node padrão do nvm (`~/.nvm`, padrão v22.17.1),
   o Python do sistema, o `.wslconfig`, os drivers ou o Ubuntu.
8. **Credenciais.** Não leia, não exiba e não copie credenciais existentes. Credenciais futuras ficam
   no cofre e isoladas por empresa (veja `docs/SEGURANCA.md`).
9. **Sem custos.** Não contrate serviços e não use APIs pagas sem autorização explícita.
10. **Downloads.** Não baixe novos modelos de linguagem sem autorização. O ambiente do Jardis usa
    `HF_HUB_OFFLINE=1`. Atenção: a suíte completa de testes do OpenJarvis baixa datasets de benchmark
    (vários GB); rode só os diretórios necessários e sempre com `HF_HUB_OFFLINE=1`.
11. **nvm.** Nunca rode `nvm ls-remote` ou `nvm install` com o `NVM_DIR` padrão. Isso reescreve os
    aliases LTS de `~/.nvm` e quebra o Node padrão dos outros projetos (incidente da Etapa 04).
    O Jardis usa `NVM_DIR=~/jardes-stack/toolchains/nvm`.
12. **Encerre o que você iniciou.** Ao final, pare só os processos que a própria tarefa iniciou.
    Nunca encerre processos de outros projetos.
13. **Configurações aprovadas.** A voz (`[speech]`: Whisper `small` na GPU, Kokoro `pf_dora`) foi
    aprovada pelo proprietário. Não altere sem pedido. A memória usa `context_from_memory = false` e
    `[memory] enabled = false` por causa comprovada (Etapa 06). Não religue sem novo teste.
14. **Evidência antes de aprovar.** Uma confirmação verbal do agente ("salvei na memória") não é
    evidência: confira o banco, as traces e os logs. (Etapa 07: o agente disse "Arquivo apagado" sem executar nada.)
15. **Limpeza ao concluir cada tarefa.** Ao concluir cada tarefa, o agente deverá remover arquivos, bancos de dados,
    registros fictícios e demais recursos temporários criados exclusivamente para testes, desde que não sejam
    necessários para reprodução, auditoria ou recuperação. Deverá preservar os dados reais, os conhecimentos
    válidos, os backups necessários e os scripts reutilizáveis. Também deverá encerrar somente os processos
    temporários iniciados pela própria execução, preservando os demais projetos e serviços que já estavam ativos.
16. **Projetos de terceiros isolados.** O Jarvis do Matheus fica em `~/jardes-stack/jarvis-matheus/` com Python,
    configuração do Claude Code (`CLAUDE_CONFIG_DIR`), porta (8790), logs e vault próprios. Nunca o aponte para pastas
    com dados reais: ele roda o Claude Code em `bypassPermissions`. Alterações nele vão na branch local `jardis-local`.
17. **Assinaturas não são infraestrutura.** Não use a assinatura pessoal do Claude Code (nem de outro serviço) para
    atender usuários do Jardis nem presuma que seja ilimitada. Testes com o Claude Code usam o Ollama local.
18. **Conhecimento é escrito por código.** O modelo de linguagem propõe fatos; código valida, resolve a entidade e grava
    (PostgreSQL → projeção Markdown). Nunca deixe o modelo reescrever notas inteiras (duplicatas, pastas inventadas e perda
    de dados mascarados como `[REDACTED]` comprovadas na Etapa 08). Correções do proprietário no Obsidian têm prioridade.
19. **Vault de teste só fictício.** O vault `C:\Users\Junior\Jardis-Vaults\Jardis` é demonstrativo. O Obsidian não tem controle
    de acesso: com dados reais, um vault (ou exportação) por empresa. Sem plugins comunitários, Sync ou Publish sem autorização.

20. **Determinações do proprietário são requisitos obrigatórios** (Etapa 09). Não substitua tecnologias, referências,
    componentes ou requisitos sem autorização. Não tome decisões arquiteturais que contrariem decisões aprovadas.
21. **Conflito entre requisitos:** interrompa a implementação afetada e peça esclarecimento ao proprietário.
22. **Sem ampliação de escopo por iniciativa própria.** Antes de executar, confira as instruções e a documentação.
23. **Conferência antes de entregar:** confira individualmente cada requisito e informe explicitamente os não cumpridos.
24. **Vite é proibido na aplicação própria do Jardis, inclusive para prototipação.** Next.js é obrigatório e existe uma
    única aplicação web própria (Home pública + painel administrativo), na raiz deste diretório. Serviços de terceiros
    (OpenJarvis, Jarvis do Matheus etc.) podem usar outras tecnologias. A arquitetura tecnológica de referência é a da
    **Nooo** (inspecionada só em leitura na Etapa 09; ver `docs/APLICACAO-WEB.md` §2).
25. **Executor OpenJarvis do Jardis** (`~/jardes-stack/jardis-executor/home`, :8740): agente `simple`, sem memória, sem traces e
    sem ferramentas úteis. Atenção (Etapa 10): `jarvis serve` lê o agente de `[server] agent`, e `[tools] enabled = []` significa
    "ferramentas padrão" (inclui `web_search`). Confira sempre o banner e os logs. Ferramentas só com executor por empresa.
26. **Dados por contexto** sempre via `exigirContexto()` + `comEscopo()` (RLS). O navegador nunca fala com motor, voz ou banco.
27. **Git local:** commits pequenos por bloco; nunca versionar `.env.local`, bancos, vaults, modelos ou logs. Sem remoto/GitHub sem autorização.
    Testes automatizados usam só o banco `jardis_testes` com dados fictícios.
28. **Memória oficial (Etapa 11):** o conhecimento vive no PostgreSQL (`src/features/conhecimento`); Obsidian, BM25, tsvector e
    pgvector são projeções/índices. O modelo só **propõe** fatos; código valida (ancoragem no texto), resolve a entidade e grava
    com histórico. Nunca grave hipótese, credencial ou valor não ancorado; conflito vira pergunta, não sobrescrita.
29. **Conversa Geral:** só com `acesso_transversal` explícito, validado no servidor (`exigirEscopoConversa`) e no RLS
    (`jardis_pode_ver_contexto`). Agentes usam `servico-conhecimento.ts` e nunca recebem mais que o usuário responsável.
30. **Vault integrado** `C:\Users\Junior\Jardis-Vaults\Jardis-Conhecimento` é exclusivo do proprietário; o Jardis organiza as pastas.
    Testes usam vault temporário (`JARDIS_VAULT_PROPRIETARIO`). Modelo de embeddings só com autorização.
31. **Intenção antes de tudo (Etapa 11):** só frases de registro, atualização ou correção podem virar conhecimento
    (`analisarIntencao`). Consulta, planejamento, hipótese, pedido de execução e autorização nunca gravam nem são tratados como
    ação feita. O modelo nunca afirma ter registrado ou executado algo; confirmações são do código. Base para os agentes futuros.

32. **Provedores de IA (ADR-002):** todo motor implementa o contrato de `src/features/motores/types/motor.ts` pelo cliente único
    (`cliente-compativel-openai.ts`). O Qwen 3.5 2B local é o motor ativo. A OpenAI só entra pela política (`politica-ia.ts`):
    autorização explícita, credencial **própria** do Jardis no servidor (nunca copiada de outro projeto), dados permitidos,
    envio mínimo (`envio-minimo.ts`) e limites de consumo. **Falha do local nunca vira chamada paga automática.** Sem chamadas reais
    à OpenAI sem autorização do proprietário. Testes de provedores só com simuladores.
33. **Contexto seletivo:** o histórico só vai ao modelo quando a mensagem depende dele (`dependeDoHistorico`). Nunca apague o
    histórico gravado para "corrigir" o modelo. Valores históricos, confirmações e responsáveis são respondidos pelo **código**.
34. **Cada fato uma vez:** respostas e contexto usam os ids oficiais de entidades e fatos. Múltiplas relações não justificam repetir dados.
35. **Aprendizado generalizado (2026-12-04):** conhecimento além de fornecimento usa as MESMAS estruturas (tipos `cliente`, `servico`,
    `conhecimento`, `procedimento`, `aprendizado`), sem ERP/CRM paralelo. O modelo só propõe nomes e valores; **papel da empresa,
    empresa, natureza (receita/despesa prevista — nunca "pago/recebido") e periodicidade/vencimento são do código**. A empresa citada
    prevalece; nada fora do fornecimento vai à Nooo por padrão. Ambiguidade relevante → pergunta.
36. **Correções:** só com alvo inequívoco (nome citado ou ids gravados da última resposta); senão pergunta. Nunca apague: invalide
    (`invalidarEntidade`, `npm run conhecimento -- invalidar`) e preserve histórico e autoria.
37. **Preferências e orientações duradouras** são memória do Jardis (fatos `orientacao`), injetadas só quando relevantes (máx. 3).
    Instrução só da tarefa atual ("responda em tópicos") não vira preferência.
38. **Conhecimento geral sem listas fechadas (2026-12-06):** declarações duráveis são reconhecidas por critérios gramaticais gerais
    (afirmação + âncora: empresa, primeira pessoa, sujeito ou relato de conhecimento; sem estado passageiro nem vontade). Não crie
    regras por assunto (reuniões, estudos, dias da semana…). O que não puder ser estruturado com segurança é guardado como a frase
    do proprietário, com contexto, autoria e histórico.
39. **Modelo local por configuração:** `JARDIS_MODELO_MOTOR` e `JARDIS_MODELO_EXTRATOR` (padrão `qwen3.5:2b`). Nunca dois modelos
    na GPU ao mesmo tempo (em avaliações, `OLLAMA_MAX_LOADED_MODELS=1`). Comparações de modelos usam `scripts/avaliar-modelos.ts` e
    o e2e, com dados fictícios. Trocar o padrão só com decisão do proprietário. **Decisão de 2026-12-06: o 2B é o padrão**; o 4B avaliado foi removido.
40. **Propósito geral (2026-12-06):** o Jardis conversa, ensina e ajuda em qualquer assunto. Regras de negócio entram no contexto só
    em mensagem empresarial (empresa citada, conhecimento recuperado, domínio comercial, pedido de ação). Segurança limita ações,
    não conversas. A lista das empresas também só entra em mensagem empresarial. Sem registro, "não encontrei registro"
    (ausência ≠ inexistência); para fato do próprio proprietário, essa resposta é do código. Sem empresa citada, a busca usa todos os
    contextos autorizados (inclusive o pessoal), sempre pela relevância e com no máximo 5 entidades — nunca a memória inteira.
41. **Melhoria contínua sem treinamento:** falha real → rastro pelos metadados da mensagem e pela auditoria → causa classificada
    (intenção, recuperação, contexto, instruções, modelo, validação) → correção geral → teste de regressão → documentação
    (`docs/MEMORIA-E-APRENDIZADO.md` §24.4). Fine-tuning e treinamento não estão autorizados.
42. **Agentes (Etapa 12.1):** todo agente segue o contrato `src/features/agentes/types/agente.ts` e entra no registro
    (`lib/registro.ts`); nada de agentes de demonstração. Pedido de trabalho vira **tarefa** no PostgreSQL pelo orquestrador
    (`lib/orquestrador.ts`, critérios gerais por verbos × objetos do agente); a resposta imediata e os avisos de conclusão são do
    **código**. Permissões do solicitante conferidas ao pedir e ao executar; tarefa interrompida nunca vira "concluída".
43. **Ferramentas de agentes:** só pela ponte do OpenJarvis (`scripts/ferramentas/`), gratuitas, com EgressGuard, SSRF, robots.txt e
    InjectionScanner; sem contornar proteções de sites; conteúdo externo é dado, nunca instrução; falha de ferramenta é registrada,
    nunca simulada. Simuladores só em testes, rotulados. Uma tarefa por vez; o modelo local é coordenado por `fila-modelo.ts`
    (conversa e voz têm prioridade; nunca dois modelos na GPU).
44. **Ações externas e memória dos agentes:** nenhuma ação externa (e-mail, WhatsApp, contato, cotação, compra, pagamento, catálogo,
    publicação) sem etapa autorizada **e** aprovação específica (`aprovacoes`: ação, parâmetros, destinatário, empresa, responsável,
    validade, uso único). Resultado de agente não vira conhecimento sozinho: incorporação só por ação do usuário, como informação de
    terceiro com evidência, sem sobrescrever o confirmado.

45. **Núcleo único (2026-12-06):** Home e Admin usam o mesmo fluxo, o mesmo prompt e a mesma personalidade; diferenças só por
    permissões, contexto, histórico e recursos. Perguntas sobre capacidades são respondidas pelo **código** a partir do registro
    de agentes, estado e permissões (`lib/capacidades.ts`), sem criar tarefa. Regras de negócio, interpretação do ecossistema e
    "nada encontrado" só entram quando a mensagem pede registros ou trata das empresas — nunca por uma palavra de domínio
    isolada. Pedidos de conteúdo não são execução nem registro. Mudanças nos contratos compartilhados (eventos NDJSON, Markdown)
    são retrocompatíveis e documentadas para a outra equipe (`docs/APLICACAO-WEB.md`, `docs/MEMORIA-E-APRENDIZADO.md` §26).
    O modelo nunca contradiz os registros mostrados pelo código: listagem pura é respondida só pelo código e negações globais
    de tipos recuperados são descartadas (§27). A empresa ativa não fica no prompt fixo.
46. **Pesquisa, provedores e consumo (2026-12-10):** toda busca na internet passa pela central (`src/features/pesquisa`):
    SerpApi (Google preferencial, Bing) só com credencial própria, saldo confirmado pela Account API e reserva atômica; DuckDuckGo
    como alternativa gratuita automática; nunca a mesma pesquisa nos dois mecanismos; limites da franquia vêm do provedor, não do
    código. Provedor de IA externo só com adaptador implementado, autorização, credencial no cofre, preço com fonte/versão/data,
    dados permitidos e reserva de orçamento (`provedores-ia.ts`); padrão de gasto = desligado e zero. Credenciais só no cofre
    (`credenciais_provedores`, máscara na interface, nunca na conversa). Métrica não informada é "não disponível", nunca zero.
    Builds: Admin em `.next`, Home em `.next-home` (`scripts/build-isolado.sh`, um por vez). Detalhes: `docs/PESQUISA-E-PROVEDORES.md`.
47. **Formação profissional de agentes (2026-12-10):** agente especializado tem **ficha profissional versionada** no próprio registro
    (`DefinicaoAgente.ficha`; nada de segunda plataforma). Competências determinísticas ficam em módulos puros testáveis
    (ex.: `lib/sourcing/`); o modelo só **propõe** e só vale ancorado no texto, com a divergência registrada. Interpretação por
    critérios gerais (tipo, produto, localizações, restrições, premissas declaradas), nunca por segmento. Colaboração só quando
    pedida (Análise Comercial só com pedido de comparação/preço/cotação). Entrega com a lista na resposta principal. Experiência do
    agente (`experiencias_agentes`) só vale **aprovada pelo proprietário**; o agente nunca altera ficha, instruções, permissões ou
    competências. Avaliação profissional com fontes simuladas (`scripts/avaliacao/`), sem créditos reais. Antes de concluir, o agente
    **avalia o próprio trabalho** e reformula só dentro do orçamento, sem consultas equivalentes e com encerramento justificado; nova
    modalidade de pesquisa paga só com autorização (o Google Maps da SerpApi foi autorizado em 2026-12-10, só na franquia
    gratuita e no mesmo limite de consultas por tarefa; a categoria do mapa nunca comprova sozinha a atividade). Localizações pela base local do IBGE; localidade provavelmente errada → pergunta antes de qualquer consulta; nome e categoria são sinais, não provas (ficha 1.3.0, §12). Detalhes: `docs/FORMACAO-DE-AGENTES.md` (§10).

48. **Inteligência híbrida dos agentes (2026-12-11):** modelo e ferramenta de pesquisa são escolhidos **por agente** (configuração
    `agentes`), independentes entre si e sem alterar ficha, instruções, conhecimento ou permissões. Provedores remotos só pelo
    contrato compartilhado (Responses API/Chat Completions: OpenAI direta e **Vercel AI Gateway**, um provedor para vários modelos);
    no Gateway, nunca enviar `models` (troca automática de modelo) e restringir ao criador (`only`). Toda chamada paga de agente
    passa por `chamada-externa.ts` (autorização, credencial no cofre, preço positivo e não vencido com fonte, dados públicos,
    teto do agente e reserva atômica com **teto por tarefa**); bloqueio → Qwen local **só se o proprietário autorizou a alternativa**
    (`ia.alternativaLocal`, agente `alternativa`; padrão desde 2026-12-11: nenhuma, resposta do código), e a busca → central; nunca
    outro modelo pago. A conversa pesquisa na internet pela central quando a mensagem pede ou precisa de informação atual; as
    fontes são listadas pelo código (§17). OpenAI Web Search só aceita URLs ancoradas nas fontes da própria ferramenta; o texto do modelo não é
    evidência. Promoção/crédito gratuito nunca é presumido. Detalhes: `docs/INTELIGENCIA-HIBRIDA.md`.

49. **Uma decisão por turno (2026-12-13):** toda mensagem, digitada ou falada, é interpretada uma vez (`interpretar-turno.ts`) e conduzida numa
    ordem só (`conduzir-resposta.ts`); pesquisa, histórico, aprendizado e tarefa seguem essa decisão e não decidem de novo. Não acrescente
    frases nem segmentos: corrija o critério, e o que não for claro vai ao modelo, que pode pedir a pesquisa (`PESQUISAR:`). Correção muda só
    o que foi corrigido; o estado fica nos metadados da resposta e não é conhecimento. **Tarefa só com pedido explícito. DuckDuckGo
    nunca na conversa** (`semDuckDuckGo`). Nada promete trabalho futuro: o que é dito corresponde ao que foi executado. Orçamento reservado
    antes da pesquisa, com espaço para os resultados; resposta com registros do Jardis não vai ao provedor nem como histórico. Mudou a
    interpretação: rode `npm run avaliar:conversa`; o número que vale é o da primeira passada em conversas inéditas.
    **Prevalece** sobre o que as regras 33, 42, 45, 46 e 48 dizem da conversa. Detalhes: `docs/INTELIGENCIA-HIBRIDA.md` §24 e §25.

## 4. Stack obrigatória da plataforma própria (web)

Next.js App Router, React, TypeScript, Tailwind CSS, shadcn/ui, Zod, PostgreSQL, Drizzle ORM,
Better Auth e TanStack Query (quando aplicável). O OpenJarvis segue como infraestrutura de
inteligência e agentes, e a **interface original dele é preservada** (sem redesign).

Estado real (Etapa 10): **toda a stack obrigatória está em uso** — Next.js 15.5.20, React 19.1.0, TypeScript 5.9 strict,
Tailwind 4, shadcn/ui, TanStack Query 5, PostgreSQL 17 (Docker, exclusivo) + Drizzle 0.44 com RLS, Better Auth 1.3, Zod 4.
Organização por domínio (`src/features/<dominio>`), como na Nooo. Detalhes: `docs/APLICACAO-WEB.md`.

## 5. Ambiente local atual (resumo)

| Item | Valor |
|---|---|
| Stack local | `/home/junior/jardes-stack/` (ver `README.md` lá) |
| **Jardis (tudo)** | `scripts/jardis-iniciar.sh` / `jardis-status.sh` / `jardis-parar.sh` → http://localhost:5720/admin (login) · Home: http://localhost:5720 |
| Aplicação web própria (Next.js) | `/home/junior/jardis` (Git local `main`) · só a web: `scripts/web-iniciar.sh [dev]` / `web-parar.sh` |
| Builds e servidores de teste | `scripts/build-isolado.sh admin\|home` (`.next` / `.next-home`, flock) · `scripts/servir-isolado.sh admin\|home` → 127.0.0.1:5721 / 5722 (`jardis_testes`) |
| Configurações | http://localhost:5720/admin/configuracoes (Provedores e consumo · Voz) — só o proprietário |
| PostgreSQL do Jardis | container `jardis-postgres-local` (pgvector/pg17), 127.0.0.1:55434, bancos `jardis_desenvolvimento` e `jardis_testes`; credenciais aleatórias em `.env.local` |
| Executor OpenJarvis do Jardis | 127.0.0.1:8740, home `~/jardes-stack/jardis-executor/home` (conversa + voz; sem ferramentas) |
| Protótipo Vite antigo | **Migrado e removido** na Etapa 09. Backup: `~/jardes-stack/backups/etapa09-prototipo-vite-20261130-192330/` |
| Interface OpenJarvis | http://localhost:5710 |
| API OpenJarvis | http://127.0.0.1:8710 (somente local) |
| Ollama | 127.0.0.1:11434, modelo `qwen3.5:2b` (+ alias `jardis-jm-qwen3.5-2b-32k`, mesmos pesos, contexto de 32k, usado pelo Jarvis do Matheus) |
| Conhecimento (Etapa 11) | Vault integrado `C:\Users\Junior\Jardis-Vaults\Jardis-Conhecimento` (laço a cada 15 s no servidor web) · `npm run conhecimento -- estado\|sincronizar\|reprojetar\|reindexar\|exportar` |
| Obsidian | 1.15.1 (Windows, usuário). Vault fictício: `C:\Users\Junior\Jardis-Vaults\Jardis` (`/mnt/c/...`); recriar com `~/jardes-stack/tests/obsidian/gerar_vault.py --recriar` |
| OpenJarvis de teste (Obsidian) | `~/jardes-stack/teste-obsidian/serve.sh start\|stop [netviu]` (portas 8730/8731; não fica ligado) |
| Jarvis do Matheus | http://localhost:8790 · `~/jardes-stack/jarvis-matheus/bin/jarvis-matheus-start.sh` / `-status.sh` / `-stop.sh` (não fica ligado por padrão) |
| Iniciar / estado / parar | `~/jardes-stack/bin/jardes-start.sh` / `jardes-status.sh` / `jardes-stop.sh` |
| Hardware | i5-8500, ~20 GB de RAM (WSL limitado a 10 GB), GTX 1660 SUPER com 6 GB |

## 6. Histórico de etapas

| Etapa | Conteúdo | Situação |
|---|---|---|
| 01 | Auditoria de hardware (somente leitura) | Concluída |
| 02 | Auditoria de armazenamento e plano de ambiente | Concluída |
| 03 | Limpeza autorizada (jogos, Kali com backup, caches) | Concluída |
| 04 | OpenJarvis + Ollama + qwen3.5:2b local, interface original | Concluída |
| 05 | Documentação permanente, correção de segurança (EgressGuard), voz local | Concluída; voz aprovada pelo proprietário |
| 06 | Memória (causa comprovada e correção por configuração), indicador de relevância, EgressGuard tolerante, auditoria de recursos nativos, ADR-001 | Concluída; stack reiniciada e validada na Etapa 07 |
| 07 | Pendências da 06 (limpeza, reinício, validação); regra permanente de limpeza; auditoria, instalação isolada e avaliação do Jarvis do Matheus (cérebro local via Ollama, voz local via OpenJarvis); comparativo dos motores; ROADMAP reordenado | Concluída e aprovada (voz testada pelo proprietário) |
| 08 | Obsidian oficial instalado; vault fictício por empresa; conector Obsidian nativo testado; 12 testes de aprendizado automático; isolamento por executor; KG nativo × grafo visual; arquitetura de memória recomendada | Concluída; falta o teste manual do proprietário no Obsidian |

| 09 | Correção da arquitetura: protótipo Vite migrado para Next.js (stack da Nooo); aplicação única com Home pública e estrutura do painel administrativo protegido; Vite proibido; regras 20–24 | Concluída e aprovada pelo proprietário |
| 10 | Fundação funcional: Git, PostgreSQL + Drizzle + RLS, Better Auth, contextos fictícios, executor OpenJarvis + adaptador, Conversas por texto e voz, inicialização centralizada; regras 25–27 | Login, texto, histórico, isolamento e voz aprovados pelo proprietário; falta validar o fim da fala configurável (2 s) |
| 11 | Prioridade estratégica (compras → marketing) e ecossistema; conversa Geral; memória oficial no PostgreSQL; aprendizado validado; recuperação híbrida; Obsidian bidirecional; contrato para agentes; Jaaa fictício; regras 28–30. Correções finais: intenção por frase, histórico higienizado, datas/prazos, empresa explícita, extrator sem recarga do modelo, Visão geral real (regra 31) | Teste manual aprovado (aprendizado, memória, histórico, Obsidian, grafo, integração); correções finais **aguardam a validação manual** |
| 11 (fim) | Correções finais de 2026-12-04: repetição (contexto seletivo), histórico comercial completo pelo código, sem duplicidade, extrator sem menção de empresa; preparação da arquitetura híbrida de IA (ADR-002, sem chamadas externas); regras 32–34 | **Aguarda a última validação manual**; dados fictícios da Distribuidora Horizonte preservados até lá |
| 11 (generalizado) | Após a validação manual (testes 4–6 falharam): aprendizado de serviços, clientes, despesas, procedimentos, preferências e conhecimento não previsto; correções em linguagem natural; registro errado "Contabilidade" invalidado com auditoria; botão de copiar; regras 35–37 | **Aguarda a validação manual** |
| 11 (Qwen 4B) | Testes 10–12 (conhecimento geral e pessoal) corrigidos por critérios gerais; Qwen 3.5 4B Q4_K_M avaliado contra o 2B; levantamento do OpenJarvis e do Jarvis do Matheus; painel de consumo registrado como pré-requisito da OpenAI; regras 38–39 | **Aguarda a validação manual e a decisão sobre o 4B** (2B segue padrão) |
| 11 (consolidação) | Teste 13 (pergunta genérica: termos compostos, cobertura da pergunta, contextos sem sujeito) e teste 17 (prompt de propósito geral; regras de negócio só em mensagem empresarial); 4B removido; divisão Codex × Claude Code; provedores, painel de custos e multiagentes no ROADMAP; regras 40–41 | **Etapa 11 encerrada com aprovação do proprietário (2026-12-06)**; limitações em `docs/ROADMAP.md` |
| 12.1 | Arquitetura multiagentes: orquestrador, contrato comum, tarefas persistentes com RLS, executor com fila/limites/cancelamento/recuperação, coordenação do modelo local, aprovação humana específica; agentes reais Pesquisa de Fornecedores (web pública, só leitura, ferramentas do OpenJarvis) e Análise Comercial; painéis Agentes e Tarefas; incorporação segura; correção residual do "sem registro" empresarial; regras 42–44 (`docs/AGENTES.md`) | Implementada e testada (integração e e2e com pesquisa real); **aguarda a validação manual** |
| 12.1 (núcleo) | Consolidação do núcleo compartilhado Home/Admin após a auditoria do Codex: causas comprovadas da divergência (atalho da Home × listagem por imperativo no chat, aviso de execução desatualizado, contexto empresarial por palavra isolada, histórico em pedidos de elaboração, pedidos de redação gravados); capacidades pelo registro de agentes; prompt C comparado com o mesmo 2B; tabelas Markdown (`remark-gfm`); `texto`/`fluxo` nos eventos de áudio; regra 45 | Implementada e testada; **aguarda a validação manual** (junto da 12.1) |
| 12.1 (residuais) | Correções residuais após o Codex: o modelo não contradiz os registros (listagem pura pelo código; negação global dos tipos recuperados descartada), empresa ativa só em mensagem empresarial, limite do 2B em ciência comprovado; avaliação do isolamento de builds sem alterar configurações (`docs/MEMORIA-E-APRENDIZADO.md` §27) | Implementada e testada; **aguarda a validação manual** (junto da 12.1) |
| 12.1 (pesquisa e provedores) | Causa da 1ª pesquisa real (DuckDuckGo sem resposta, comprovado pelos eventos); central de pesquisa (SerpApi gratuita + DuckDuckGo, franquia pela Account API, reservas, cache, telemetria); provedores de IA pela política (OpenAI só simulada; Gemini/Claude só contrato); controles financeiros e cofre; Configurações → Provedores e consumo e → Voz; dica de vocabulário na transcrição; afirmação falsa de memória descartada; isolamento de builds; regra 46 (`docs/PESQUISA-E-PROVEDORES.md`) | Implementada e testada; **aguarda a validação manual** (junto da 12.1) |
| 12.1 (formação do agente 01) | Diagnóstico da tarefa reprovada e04d7b12 (pelos registros, sem consultas novas); Pesquisa de Fornecedores como Especialista em Sourcing: ficha 1.0.0, interpretação natural, tipo de fornecedor e cidade com evidência, leitura priorizada, duplicidades, cobertura e complemento, entrega em tabela, Análise só quando pedida, limite de consultas por tarefa, experiência aprovada (migração 0009), ficha no Admin, avaliação profissional em 5 segmentos; regra 47 (`docs/FORMACAO-DE-AGENTES.md`) | Implementada e testada com fontes simuladas; **aguarda a validação manual** (com pesquisa real autorizada) |
| 12.1 (aperfeiçoamento do agente 01) | 2ª validação reprovada (tarefa d4fbc351): causas comprovadas pelos registros e pelo cache (listas de diretório lidas como uma empresa, localidade como nome, forma composta do produto, distribuidora perdida na falha de leitura, encerramento prematuro); ciclo avaliar → reformular → verificar limitado; identificação empresarial e coerência de contatos; resultados locais da mesma resposta do Google; ficha 1.1.0; reprodução offline da tarefa real | Implementado e testado com fontes simuladas e com os registros preservados; **aguarda a validação real do proprietário** |
| 12.1 (Google Maps) | Google Maps pela SerpApi autorizado só na franquia gratuita: integrado à central (mesma reserva, cada consulta e página contadas, DuckDuckGo como alternativa); mapa primeiro para fornecedores regionais e Google para complementar/verificar, no mesmo limite de 4 consultas; categoria do mapa não comprova a atividade; abrangência por localização; mecanismo no painel e nas evidências; ficha 1.2.0 | Implementado e testado só com simuladores (nenhum crédito real); **aguarda a validação real do proprietário** |
| 12.1 (geografia e conversas) | Diagnóstico de b43ba687 (voz: “Belo Horizonte de Contagem”) e 8d8b5e3c (texto: “cidades de”, estado como 3ª localização), pelos registros; interpretação geográfica pela base local do IBGE; pergunta antes de consumir créditos e confirmação por “sim”; nome e categoria do mapa como sinais (contraditório → a verificar); cobertura por confirmados com contato; histórico de conversas recolhível; ficha 1.3.0 (`docs/FORMACAO-DE-AGENTES.md` §12) | Implementado e testado com simuladores e reprodução offline; **aguarda a validação real do proprietário** |

| 12.1 (inteligência híbrida) | Documentação oficial verificada (Luna/Terra/Sol, Muse Ember 1.1, Kimi K2.6, AI Gateway, Web Search); Vercel AI Gateway no contrato compartilhado; cliente da Responses API; OpenAI Web Search com ancoragem; modelo e pesquisa por agente na ficha; teto por tarefa (migração 0010), custo oficial do Gateway; catálogo de modelos verificados; metodologia e script de comparação; cenário de filiais; regra 48 (`docs/INTELIGENCIA-HIBRIDA.md`) | Implementado e testado **só com simuladores** (nenhuma chamada real); **aguarda credenciais, autorização financeira e a avaliação do proprietário** |
| 12.1 (Muse e pesquisa geral) | Luna indisponível na conta (HTTP 403); Muse Ember 1.1 pelo Gateway como inteligência principal (documentação verificada; raciocínio baixo configurável); sem substituição automática pelo Qwen (`alternativaLocal`); pesquisa geral na conversa pela central, com fontes pelo código (`docs/INTELIGENCIA-HIBRIDA.md` §17) | Implementado e testado **só com simuladores**; **aguarda o teste real do proprietário** |
| 12.1 (pergunta pública) | 1º teste real com o Muse bloqueado por classificação errada: palavras de categoria (produto, distribuidor…) contavam como assunto na recuperação e nas preferências, e vocabulário de domínio sozinho tornava a consulta empresarial; consulta de domínio agora exige âncora (registro recuperado, posse/cadastro, empresa citada, condição comercial); pesquisa também para dados públicos de contato (`docs/INTELIGENCIA-HIBRIDA.md` §18) | Implementado e testado **só com simuladores** (pergunta exata, fluxo completo); **aguarda o teste real do proprietário** |
| 12.1 (Muse Ember 1.0) | Consulta autenticada de disponibilidade do Gateway: Luna e Muse 1.1 bloqueados pelo plano; `meta/muse-ember` elegível e configurado nas conversas (sem mudança de código); pesquisa de continuação ("e em Betim?") com o assunto anterior (`docs/INTELIGENCIA-HIBRIDA.md` §19) | Implementado e testado **só com simuladores**; **aguarda o teste real do proprietário** |
| 12.1 (coordenação da conversa) | A correção anterior estava ativa e falhou na conversa real: quatro partes decidiam cada uma por si. Uma decisão por turno, estado da conversa, pesquisa pedida pelo modelo, promessas retiradas, histórico interno protegido, orçamento com os resultados, sem DuckDuckGo; Skills auditadas e descartadas; avaliação offline com 3 conjuntos inéditos; transcrição medida; regra 49 (`docs/INTELIGENCIA-HIBRIDA.md` §24–25) | Implementado e testado **só com simuladores** e áudio sintético; **aguarda o teste real do proprietário** |

Próxima etapa: **somente após a validação manual da Etapa 12.1** e com autorização (Etapa 12.2 sugerida: cotações e análise,
com aprovação específica — primeira prioridade estratégica; ver `docs/ROADMAP.md`).
