# ADR-001 — Proposta C: arquitetura híbrida (Jardis como plataforma, OpenJarvis como motor)

| Campo | Valor |
|---|---|
| Estado | **Proposta preferencial em validação** (NÃO implementada) |
| Data | 2026-11-29 (Etapa 06) |
| Decisores | Proprietário do projeto |
| Substitui | A recomendação provisória da Etapa 05 de "uma instância de OpenJarvis por empresa" |
| Revisão prevista | Na etapa de fundação da plataforma, após a prova de conceito da camada de adaptação |
| Complementado por | [ADR-002](ADR-002-arquitetura-hibrida-de-ia.md) — arquitetura híbrida de IA (modelos locais + OpenAI via API), aprovada em 2026-12-04 |

## 1. Contexto

- O Jardis é uma plataforma multiusuário e multiempresa (Nooo, Netviu, Vincis e o ambiente pessoal).
- Comparações entre ChatGPT, Claude Code e Gemini levaram a três propostas:
  - **A:** uma instância permanente de OpenJarvis por empresa.
  - **B:** uma plataforma própria que reescreve tudo.
  - **C:** um híbrido entre as duas.
- A Etapa 06 analisou o código instalado do OpenJarvis (commit `29b14ed` mais os commits locais) e fez provas de conceito com dados fictícios.

## 2. Decisão proposta

1. **Uma única plataforma Jardis.** O núcleo é o Next.js, com controle central de autenticação, empresas, permissões, credenciais, custos e delegações.
2. **A fonte oficial é o PostgreSQL** (dados permanentes, memória, proveniência e histórico), com integração Markdown/Obsidian.
3. **A memória é independente do motor de execução.** O Jardis decide o que é lembrado e entrega ao motor apenas o contexto autorizado para cada execução.
4. **Fila persistente de tarefas e executores isolados sob demanda**, com workers escaláveis.
5. **O OpenJarvis é um motor de execução e fornecedor de recursos** (agentes, ferramentas, skills, MCP, voz), acessado por uma **camada de adaptação**.
   - O OpenJarvis não é dono de usuários, empresas, memória ou regras comerciais.
   - A camada de adaptação permite trocar o motor no futuro.
6. **Instâncias dedicadas são exceção**, justificada por segurança, desempenho ou requisito específico. Não é obrigatório manter um OpenJarvis permanente por empresa.

```
Jardis (Next.js) ─ autenticação · empresas · permissões · delegações · custos
   └─ Orquestrador + fila persistente (PostgreSQL)
        └─ Executores isolados sob demanda (processo/worker com home própria)
             └─ Adaptador → OpenJarvis (ou outro motor): agentes, skills, MCP, ferramentas
                  └─ Serviços de IA compartilhados (Ollama/modelos, STT, TTS)
                       └─ Memória permanente e dados oficiais do Jardis (PostgreSQL + vault Markdown)
```

## 3. Evidências técnicas (Etapa 06)

| Pergunta | Resposta comprovada | Evidência |
|---|---|---|
| Multi-tenancy nativo? | **Não.** A única menção a "tenant" no código é um token do Feishu | `grep tenant` (6 ocorrências, nenhuma de isolamento) |
| Estado global compartilhado? | **Sim, por processo.** `OPENJARVIS_HOME` é resolvido na importação (`DEFAULT_CONFIG_DIR`), e há barramento de eventos, registries de classes, auditoria, telemetria, `SOUL.md`/`MEMORY.md`/`USER.md` e política do EgressGuard por home | `core/config.py`, `core/registry.py`, PoC |
| Memória individual por execução? | **Sim.** `[tools.storage] db_path` por config. Dois executores no mesmo processo usaram bancos diferentes, sem vazamento | `tests/memoria/poc_executores.py` |
| Diretórios e bancos independentes? | **Sim, por home/processo.** Um servidor com `OPENJARVIS_HOME` próprio na porta 8720 funcionou isolado do principal | `teste-memoria/serve.sh` |
| Executar agentes por programa? | **Sim.** SDK `Jarvis(config=...)` e `.ask()`; API OpenAI-compatível `/v1/chat/completions` | PoC |
| Instanciar sob demanda? | **Sim.** 2 executores no mesmo processo em 0,12 s (~300 MB de RSS no processo); servidor separado em ~7 s (~600 MB sem voz) | PoC e medição |
| Iniciar e encerrar executores independentemente? | **Sim** (processo próprio; `Jarvis.close()`) | PoC |
| Compartilhar o Ollama? | **Sim.** Os três executores (principal, :8720 e PoC) usaram o mesmo Ollama. A GPU atende uma inferência por vez | medição |
| Memória externa? | **Parcialmente.** Backends registráveis (`MemoryRegistry`: sqlite, bm25, hybrid, dense, knowledge) e ferramentas que aceitam qualquer `MemoryBackend`. Um backend PostgreSQL exigiria escrever um adaptador | código |
| Substituir componentes sem fork? | **Em boa parte, sim**, via registries (ferramentas, agentes, memória, engines) e via API. Correções de segurança no `ToolExecutor` exigiram commits locais | branch `jardes-local` |
| Integração por API ou biblioteca? | **Ambas** | SDK + servidor |

## 4. Comparação de alternativas

| Alternativa | Vantagens | Desvantagens e riscos |
|---|---|---|
| Instância permanente por empresa | Isolamento forte e simples | RAM ociosa (~0,6 GB sem voz, ~2 GB com voz por instância); não escala para muitas empresas; configuração duplicada; memória presa ao motor |
| Processo compartilhado com isolamento lógico | Menor custo | **Arriscado nesta revisão:** home, auditoria, persona, política de saída e barramento de eventos são globais por processo; um erro de configuração mistura empresas |
| **Executores isolados sob demanda** | Isolamento por execução; nenhum recurso ocioso; o motor é trocável | Latência de partida (~7 s por processo novo; ~0,1 s por executor em processo já carregado); exige orquestrador e fila |
| Pool de workers | Amortiza a partida e controla a concorrência | Reaproveitar um processo exige limpar o estado (sessão do EgressGuard, histórico, home) entre execuções de empresas diferentes |
| Instâncias dedicadas | Útil para requisitos especiais (voz, cliente grande, dados sensíveis) | Custo fixo |

**Recomendação:**
- Usar executores sob demanda com um pool de workers **por empresa ou nível de sensibilidade**. Um processo reaproveitado só atende a mesma empresa.
- Usar instâncias dedicadas apenas quando houver justificativa.
- A voz fica como serviço compartilhado sem dados de empresa.

## 5. Riscos conhecidos

- **Reaproveitar processos:** o estado da sessão do EgressGuard, traces e telemetria fica no home do processo. A fila deve fixar o processo por empresa ou reiniciá-lo entre empresas.
- **Memória nativa:** não serve como fonte oficial (só acrescenta registros, sem entidades, deduplicação ou histórico; detalhes em `MEMORIA-E-APRENDIZADO.md`).
- **O agendador de tarefas nativo** (`jarvis scheduler`) executou apenas em simulação nos testes. O agendamento será do Jardis.
- **Fork:** manter as alterações no OpenJarvis pequenas, com testes e isoladas (hoje: EgressGuard, idioma da voz, indicador de relevância).

## 6. Consequências

- Será preciso criar a **camada de adaptação** (`JardisEngineAdapter`): executar uma tarefa, entregar contexto autorizado, capturar resultados, traces e custos, e aplicar política de ferramentas por empresa.
- O EgressGuard deve receber a política **da empresa da execução** (hoje é global por home).
- A memória do Jardis (PostgreSQL) entrega o contexto por execução; a memória nativa do OpenJarvis vira cache local opcional.

## 7. Validações pendentes antes de aceitar

- [ ] PoC do adaptador com fila no PostgreSQL e 2 empresas fictícias, incluindo testes de isolamento.
- [ ] Medir o pool de workers com reaproveitamento por empresa.
- [ ] Prova de um backend de memória externo (PostgreSQL) ou entrega de contexto pelo adaptador.
- [ ] Decidir o modelo de produção (o 2B não basta para agentes comerciais).
