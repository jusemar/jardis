# Comparativo: OpenJarvis × Jarvis do Matheus (Etapa 07)

> Base: código instalado e testes com dados fictícios nesta máquina (Etapas 04–07). Detalhes em
> `INVENTARIO-DE-RECURSOS.md` (OpenJarvis) e `JARVIS-MATHEUS.md`. Nenhum dos dois será a plataforma: os dois são
> **fornecedores de recursos** para o Jardis (Proposta C, ADR-001).

## 1. Natureza

| | OpenJarvis | Jarvis do Matheus |
|---|---|---|
| O que é | Framework completo de agentes: servidor, agentes, ferramentas, memória, voz, segurança, canais, scheduler | Camada de voz e interface (~2.600 linhas) sobre o **Claude Code**, que faz todo o trabalho |
| Revisão | `29b14ed` + 5 commits locais (`jardes-local`) | `9736f3b` + 1 commit local (`jardis-local`) |
| Licença | Apache-2.0 (upstream) | MIT |
| Tamanho instalado | ~13 GB (com venv, voz e modelos) | 2,6 MB (mais o Claude Code já instalado) |

## 2. Comparação por recurso e estratégia recomendada

| Recurso | OpenJarvis | Jarvis do Matheus | Estratégia para o Jardis |
|---|---|---|---|
| Arquitetura | Monólito Python modular com registries (agentes, ferramentas, memória, engines); API compatível com OpenAI | Servidor HTTP stdlib + 1 processo `claude -p` em stream-json; um pedido por vez | **Desenvolver no Jardis** (Next.js + fila). Ambos ficam atrás do `JardisEngineAdapter` |
| Modelos suportados | 15 engines (Ollama ✅, vLLM, nuvem…) | O que o Claude Code aceitar: Claude (assinatura ou API) e qualquer endpoint compatível com a Anthropic. **Ollama/qwen3.5:2b ✅ testado** | **Combinar:** roteador do Jardis escolhe o motor e o modelo por custo, privacidade e tarefa |
| STT | Faster-Whisper `small` local na GPU ✅ aprovado | whisper.cpp local (não instalado) ou ElevenLabs Scribe 💲 | **Reaproveitar do OpenJarvis** (já serve o Jarvis do Matheus pela adaptação) |
| TTS | Kokoro `pf_dora` local ✅ aprovado | ElevenLabs 💲 (8 vozes PT-BR) | **Reaproveitar do OpenJarvis**; ElevenLabs só com orçamento aprovado, como opção premium |
| Experiência de voz | Botão de microfone; sem push-to-talk, sem barge-in, sem conversa contínua sem mãos | Push-to-talk no espaço, interrupção imediata, aviso rápido falado, frases prontas, fala no `end_turn`, filtro de alucinação | **Reaproveitar do Jarvis do Matheus** (adaptar para Next.js) |
| Interface | Interface original React/Vite completa (chat, dados, configurações), preservada | Só a esfera (canvas 2D, 2.400 pontos, reage ao microfone e à saída) | **Combinar:** painel técnico = OpenJarvis; Home e modo voz = conceito da esfera do Matheus, refeito em Next.js (`HOME-PUBLICA.md`) |
| Memória | SQLite + BM25 ✅; grafo `kg_*` por código ✅; dense/hybrid não configurados; sem entidades, histórico ou deduplicação | Nenhuma própria: `CLAUDE.md` + notas Markdown escritas pelo Claude Code | **Desenvolver no Jardis** (PostgreSQL + pgvector + BM25 PT + grafo). Do Matheus: o padrão "agente mantém o vault"; do OpenJarvis: BM25 e grafo como referência |
| Aprendizado | `memory_store` por decisão do modelo; extrator automático gerou fatos errados com o 2B | O modelo edita notas seguindo o `CLAUDE.md` (atualizou preço com histórico ✅; criou entidade com desvios 🟠) | **Desenvolver no Jardis:** pipeline pós-tarefa com esquema validado e proveniência |
| Obsidian | Conector só de leitura (testado na Etapa 08: BM25 ✅; remoções, links e filtro por empresa ❌) | Compatível por formato (Markdown, frontmatter, links) | **Desenvolver no Jardis** a escrita (PostgreSQL → projeção Markdown por código); o Obsidian é a interface de inspeção e correção (`OBSIDIAN.md`) |
| Agentes | 22 registrados (2 testados) | Os do Claude Code (subagentes `Task`/`Agent`), configurados pelo usuário | **Reaproveitar do OpenJarvis** os agentes locais; o Claude Code como motor para tarefas de desenvolvimento e assistente pessoal, com orçamento |
| Skills | 20 modelos nativos (`SKILL.md`), não instalados | Skills do Claude Code do usuário (nenhuma no repositório) | **Combinar:** o formato `SKILL.md` é comum aos dois; um repositório de skills do Jardis serve aos dois motores |
| MCP | Cliente/servidor presente; pacote `mcp` não instalado | Nativo do Claude Code (nenhum servidor no repositório) | **Combinar:** MCP é o padrão de integração do Jardis; credenciais no cofre por empresa |
| Atalhos e pré-busca | — | Scripts de resposta pronta + gatilhos por palavra que já trazem o dado antes do modelo | **Reaproveitar do Jarvis do Matheus**: caminho rápido determinístico para perguntas frequentes (preços, estoque) |
| Automação e agendamento | Scheduler (só simulação nos testes), workflows e operators não testados | Nenhum | **Desenvolver no Jardis** (fila e agendamento próprios) |
| Pesquisa | `web_search` (DuckDuckGo) ✅ sob EgressGuard; `deep_research` não testado | `WebSearch` do Claude Code exige a API da Anthropic (indisponível via Ollama); `WebFetch` existe (bloqueado nos testes) | **Reaproveitar do OpenJarvis** (sob EgressGuard) |
| Marketing / redes | Canais externos não configurados; skills de texto | Métricas de Instagram, TikTok e YouTube via **Zernio** 💲 + skill não publicada | **Não utilizar agora** (serviço pago e código ausente); reavaliar na etapa da Netviu como fornecedor externo |
| Compras / fornecedores | Grafo e pesquisa como base; nada específico | Nada | **Desenvolver no Jardis** |
| Segurança | EgressGuard ✅, `allowed_dirs` ✅, taint, SSRF, scanner de injeção, ferramentas perigosas desligadas | Trava `PreToolUse` por lista negra + confirmação por voz; `bypassPermissions`; CSRF aberto (corrigido localmente) | **Combinar:** EgressGuard + sandbox + portão de aprovação inspirado na trava, com confirmação ligada à ação exata |
| Permissões | `allowed_dirs`; RBAC não configurado | Nenhuma (só a trava) | **Desenvolver no Jardis** (RBAC por empresa) |
| Escalabilidade | Executores sob demanda comprovados (ADR-001) | 1 processo Claude Code (100–212 MB) por sessão; 1 pedido por vez | **Desenvolver no Jardis** (pool de executores) |
| Multiempresa | Não tem | Não tem | **Desenvolver no Jardis** |
| Custos | Tudo local e grátis no modo atual | Grátis só no modo Ollama; padrão = assinatura (limites) + ElevenLabs (por caractere) | Controle de custos por empresa no Jardis |
| Desempenho local (qwen3.5:2b) | 0,5–4,6 s por pergunta pela API | 1,8 s (simples) a 132 s (tarefa de escrita); prompt de ~12,6 mil tokens | OpenJarvis para o modelo local; Claude Code só compensa com modelos maiores |
| Manutenção | Grande, upstream ativo; fork mínimo | Pequeno e legível; 2 commits; sem testes automatizados | Copiar ideias e trechos do Matheus para o código do Jardis em vez de depender do repositório |
| Compatibilidade com o Jardis | Alta como motor (API, SDK, voz) | Média: ótimo modelo de experiência de voz; motor depende do Claude Code | — |
| Facilidade de integração futura | Via API OpenAI e SDK (comprovado) | Via stream-json do Claude Code (comprovado aqui) ou reescrevendo o laço de voz no Jardis | — |

## 3. Recomendação consolidada

1. **Voz:** motor de STT/TTS do OpenJarvis (local, aprovado) + experiência de conversa do Jarvis do Matheus
   (push-to-talk, barge-in, aviso rápido, esfera reativa), reimplementada na interface Next.js do Jardis.
2. **Motores de execução:** OpenJarvis para tarefas locais e baratas. O **Claude Code** entra como segundo motor
   possível no `JardisEngineAdapter` (o stream-json, os hooks e as regras de permissão foram comprovados), mas só com
   API paga e orçamento por empresa, ou com um modelo local/hospedado mais capaz. Nunca com a assinatura pessoal
   para atender usuários.
3. **Memória:** própria do Jardis. O vault Markdown mantido pelo agente (padrão do Matheus) vira a visão legível no Obsidian.
4. **Segurança:** EgressGuard + sandbox + aprovações ligadas à ação. A trava do Matheus é referência de UX, não de isolamento.
5. **Não utilizar:** app de Mac (exclusivo do macOS), dependência do Zernio e rótulos de serviços pessoais do autor.

## 4. Situação na Etapa 10

- **Voz:** feito como recomendado: STT/TTS do OpenJarvis (executor do Jardis) + experiência de conversa inspirada no Matheus,
  na seção Conversas do painel Next.js.
- **Motor:** OpenJarvis atrás do contrato `MotorInteligencia` do Jardis (`src/features/motores`). O Claude Code continua só
  como candidato futuro (exige API paga ou modelo mais capaz).

