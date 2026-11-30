# Roadmap do Jardis

> Atualize ao concluir cada etapa. Ordem das fases corrigida na Etapa 07 (2026-11-29); Etapas 08 e 09 em 2026-11-30.
> **Metodologia permanente:** uma nova sessão de desenvolvimento para cada grande etapa, com a documentação
> deste diretório atualizada ao final, para preservar o contexto e economizar tokens.

## Etapas preparatórias (concluídas)

| Etapa | Entregas | Data |
|---|---|---|
| 01 | Auditoria de hardware e software (somente leitura) | 2026-11 |
| 02 | Auditoria de armazenamento, WSL e Docker; plano de ambiente | 2026-11 |
| 03 | Limpeza autorizada com backups verificados | 2026-11-29 |

## Fases do projeto (ordem oficial)

| # | Fase | Etapas | Situação |
|---|---|---|---|
| 1 | **OpenJarvis**: instalação e validação inicial | 04, 05, 06 | ✅ **Concluída** (stack reiniciada e validada na Etapa 07) |
| 2 | **Jarvis do Matheus**: instalação e avaliação | 07 | ✅ **Concluída e aprovada** (teste manual de voz do proprietário OK) |
| 3 | **Obsidian**: instalação, avaliação e integração | 08 | ✅ **Concluída** (Obsidian 1.15.1 oficial, vault fictício, conector nativo e aprendizado avaliados; `OBSIDIAN.md`). Falta o teste manual do proprietário |
| 4 | Consolidação dos recursos reaproveitáveis | 09 (proposta) | ⏳ Pendente (**próxima recomendada**). Insumos prontos: `COMPARATIVO-MOTORES.md`, `OBSIDIAN.md` §9 |
| 5 | Validação final da arquitetura híbrida (ADR-001) | 10 (proposta) | 🟠 **Parcial**: evidências da Etapa 06 (executores isolados, sem multi-tenancy nativo) e da Etapa 07 (Claude Code como segundo motor via stream-json). Faltam a PoC do adaptador com fila e os testes de isolamento |
| 6 | Fundação da plataforma própria Jardis com Next.js | 09 (correção) + 11 (proposta) | 🟠 **Parcial**: a Etapa 09 corrigiu a arquitetura (Vite → Next.js, stack da Nooo), com Home e estrutura do painel protegido (`APLICACAO-WEB.md`). Faltam banco, Better Auth configurado e TanStack Query |
| 7 | Construção da memória híbrida própria | 12 (proposta) | ⏳ Pendente |
| 8 | Agentes de compras, cotações, negociações, preços e catálogo da **Nooo** | 13 (proposta) | ⏳ Pendente |
| 9 | Agentes de marketing da **Netviu** (para Nooo, Vincis e ela mesma) | 14 (proposta) | ⏳ Pendente |
| 10 | Demais funcionalidades pessoais e empresariais | 15+ | ⏳ Pendente |

## Detalhe das etapas concluídas

| Etapa | Entregas | Data |
|---|---|---|
| 04 | OpenJarvis oficial + Ollama 0.40.19 + qwen3.5:2b na GPU; interface original em :5710; scripts de iniciar e parar | 2026-11-29 |
| 05 | Documentação permanente (este diretório + AGENTS.md); EgressGuard; voz local (Faster-Whisper small na GPU + Kokoro PT-BR na CPU); diagnóstico de latência | 2026-11-29 |
| 06 | Investigação da memória (causa comprovada; correção por configuração), indicador de relevância, EgressGuard tolerante a variações, testes A–J, auditoria de recursos nativos, PoC de executores isolados, ADR-001 | 2026-11-29 |
| 07 | Pendências da Etapa 06 (limpeza de 459 MiB, reinício, validação); auditoria, instalação isolada e avaliação do Jarvis do Matheus com cérebro local (Claude Code → Ollama) e voz local (Whisper/Kokoro do OpenJarvis); `JARVIS-MATHEUS.md`, `COMPARATIVO-MOTORES.md` | 2026-11-29 |
| 09 | Correção e consolidação da arquitetura: protótipo Vite migrado para Next.js 15.5 (mesma stack da Nooo); aplicação única com Home pública (`/`) e estrutura do painel administrativo protegido (`/admin`); Vite proibido; regras 20–24 no AGENTS.md; `APLICACAO-WEB.md` | 2026-11-30 |
| 08 | Obsidian oficial instalado (winget, escopo do usuário); vault fictício por empresa em `C:\Users\Junior\Jardis-Vaults\Jardis`; conector Obsidian nativo testado (leitura, BM25, sincronização, lacunas); 12 testes de aprendizado; isolamento por executor; KG nativo × grafo do Obsidian; arquitetura de memória recomendada; `OBSIDIAN.md` | 2026-11-30 |

### Validação do proprietário

- [x] Etapa 05: microfone, transcrição PT-BR, resposta falada, autoplay e voz `pf_dora` **aprovados**.
- [x] Etapa 06: stack reiniciada (feito na Etapa 07); memória, campo `source` na busca e EgressGuard validados.
- [x] Etapa 06: registros fictícios do `memory.db` principal apagados na Etapa 07 (o backup da Etapa 06 foi preservado).
- [ ] Etapa 06: repetir o teste "Comercial Horizonte" pelo chat, perguntando "segundo sua memória…" (a Etapa 07 repetiu um equivalente pela API: ✅).
- [x] Etapa 07: Jarvis do Matheus testado manualmente pelo proprietário: comunicação por voz **funcionou** (aprovado na abertura da Etapa 08).
- [ ] Etapa 08: abrir o vault no Obsidian, ver o grafo e fazer uma correção manual (instruções em `OBSIDIAN.md` §11).
- [ ] Etapa 09: testar a Home e o painel em http://localhost:5720 (desktop e celular) e decidir as divergências de `APLICACAO-WEB.md` §2.

## Próximas fases em detalhe (dependem de autorização)

### Fase 3: Obsidian (concluída na Etapa 08)
- Resultado: o Obsidian serve como interface de inspeção e correção; o conector nativo só **lê** (sem remoções, sem
  links, sem filtro por empresa) e a escrita pelo modelo 2B não é confiável. Detalhes e recomendações em `OBSIDIAN.md`.
- A escrita de conhecimento passa a ser requisito da fase 7 (extração estruturada → PostgreSQL → projeção Markdown por código).

### Fase 4: Consolidação
- Decidir, item por item, o que entra no Jardis (ver `COMPARATIVO-MOTORES.md`): voz do OpenJarvis + UX de voz do Matheus,
  atalhos/pré-busca, portão de aprovações, skills em formato `SKILL.md` comum.
- Decidir o modelo de linguagem para os agentes comerciais (o 2B não basta; avaliar 4B local ou modelo externo com orçamento).

### Fase 5: Validação da arquitetura híbrida
- PoC do `JardisEngineAdapter` com fila no PostgreSQL, 2 empresas fictícias e testes de isolamento.
- Motores: OpenJarvis (API/SDK) e, opcionalmente, Claude Code (stream-json), com política de ferramentas por empresa.

### Fase 6: Fundação Next.js
- Next.js App Router + TypeScript + Tailwind + shadcn/ui + Zod + Drizzle + Better Auth + TanStack Query, em diretório novo.
- PostgreSQL **novo e exclusivo**, esquema multiempresa com RLS, contratos de serviço e delegações (marketing da Netviu).
- Home pública (`HOME-PUBLICA.md`) e modo de voz com push-to-talk, barge-in e esfera reativa.

### Fase 7: Memória híbrida própria
- PostgreSQL (fonte oficial) + pgvector + BM25 (PT-BR, stopwords) + tsvector quando conveniente + grafo de entidades.
- Vault Markdown/Obsidian como visão legível; proveniência, validade e histórico (`MEMORIA-E-APRENDIZADO.md`).
- Recuperação automática de memória (sem depender de "segundo sua memória…").

### Fases 8 a 10: Agentes comerciais e demais funcionalidades
- **Nooo:** fornecedores, contatos, cotações, comparação, negociação dentro de limites, preços, disponibilidade,
  catálogo, compras com permissão, memória das negociações.
- **Netviu (dona do marketing), por delegação a Nooo, Vincis e a si mesma:** pesquisa de mercado, planejamento,
  conteúdo, campanhas, redes sociais, métricas e aprendizado com campanhas.

## Fora de escopo até autorização explícita

n8n, novos modelos de linguagem, serviços pagos (ElevenLabs, Zernio, API da Anthropic),
publicação ou exposição à internet, integração definitiva dos motores e agentes comerciais.
(A migração do protótipo para Next.js foi autorizada e feita na Etapa 09.)
