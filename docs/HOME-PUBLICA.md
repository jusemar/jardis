# Home pública do Jardis — diretrizes

> Situação: **diretrizes documentadas** (Etapa 05). Na Etapa 09, o protótipo visual foi **migrado sem redesign** para
> Next.js e é a Home atual (`/`, ver `APLICACAO-WEB.md`). As diretrizes abaixo (fundo claro, esfera reativa) **ainda não
> foram aplicadas**: dependem de decisão do proprietário e da animação definitiva, que ele trata separadamente.

## 1. Propósito

Ser a porta de entrada do Jardis: apresentar a inteligência central e permitir uma **conversa pública
controlada** por texto e por voz. Usuários autenticados seguem para as áreas pessoal e empresarial.

**Não pode parecer um painel administrativo.**

## 2. Texto conceitual

> **Olá, eu sou Jardis.**
>
> Sua inteligência pessoal. Para sua vida, seus projetos e seus negócios.

Idioma padrão: **português brasileiro**.

## 3. Direção visual

- Minimalista, moderna, elegante e futurista.
- **Fundo claro**, com tons suaves de **azul e ciano**.
- **Esfera tridimensional animada** no centro, representando a inteligência central, com efeitos de
  energia e conexões (partículas e linhas que se ligam).
- A esfera **reage ao áudio real** (microfone do usuário e voz do Jardis) quando a voz estiver
  implementada. Use o volume e a frequência via Web Audio API (`AnalyserNode`).
- Responsiva: excelente no desktop e no celular. A esfera reduz a complexidade em dispositivos fracos e
  respeita `prefers-reduced-motion`.
- Acessível: contraste AA, foco visível, controles por teclado e alternativa em texto para a voz.

## 4. Estados visuais da esfera

| Estado | Quando | Sugestão visual |
|---|---|---|
| Disponível | Ocioso, pronto | Respiração lenta, brilho ciano suave |
| Escutando | Microfone ativo | Ondulação que acompanha o volume do microfone |
| Processando | Transcrevendo / pensando | Rotação e conexões internas acelerando |
| Falando | Reproduzindo a resposta | Pulsos sincronizados com o áudio da resposta |
| Executando tarefa | Tarefa longa em andamento (área autenticada) | Órbitas/satélites com indicador de progresso |
| Erro / indisponível | Falha de serviço ou de permissão | Cor neutra, mensagem clara e ação de nova tentativa |

## 5. Interação

- Campo de texto sempre visível e botão de microfone grande.
- Na voz:
  - pressionar para falar no MVP, e depois detecção automática de fim de fala;
  - **interromper a fala** ao tocar na esfera ou ao começar a falar (barge-in);
  - síntese por frase, para começar a falar mais rápido.
- Transcrição exibida enquanto o usuário fala, e resposta exibida em texto junto com o áudio.
- Botões discretos de "Entrar" e "Criar conta" (Better Auth).

## 6. Limites da experiência pública (segurança)

- Agente público dedicado, **sem** memória privada, credenciais, dados de empresas ou ferramentas
  de arquivo, shell, código, mensagens ou compras.
- Ferramentas permitidas (no máximo): conversa, calculadora e, eventualmente, pesquisa pública
  sob o EgressGuard.
- Limite de taxa por IP/sessão, tamanho máximo de entrada e de áudio, e nenhum histórico persistente
  identificável sem consentimento.
- Nunca revelar instruções internas, nomes de projetos privados ou existência de dados de tenants.

## 7. Implementação futura (stack obrigatória)

Next.js App Router, React, TypeScript, Tailwind CSS e shadcn/ui. Para a esfera, avaliar
Three.js/React Three Fiber (ou WebGL/Canvas leve como fallback). Zod para validar entradas. A voz passa
pela API Jardis, que chama `/v1/speech/*` do OpenJarvis pelo servidor.

## 8. Referência

O protótipo visual (antes `Core.tsx`, `Demo.tsx`, `Office.tsx`, em Vite) foi migrado na Etapa 09 para
`src/features/home/` com CSS idêntico ao original. Backup do original: `~/jardes-stack/backups/etapa09-prototipo-vite-20261130-192330/`.
Vite não é permitido na aplicação própria do Jardis.
