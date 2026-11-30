# Aplicação web própria do Jardis (Next.js)

> Criado na Etapa 09 (2026-11-30). Situação: **implementada e testada localmente; aguarda o teste manual do proprietário.**
> Regra permanente: **Vite não é permitido na aplicação própria do Jardis, inclusive para prototipação.** Existe uma
> única aplicação web própria, em Next.js, na raiz de `/home/junior/jardis`.

## 1. Escopo

| Parte | Tecnologia | Observação |
|---|---|---|
| **Aplicação web própria** (Home pública + painel administrativo) | Next.js (stack da Nooo) | Este documento |
| OpenJarvis (API :8710, interface original :5710) | Python + React/Vite do próprio projeto | Serviço de terceiro, preservado. A obrigatoriedade do Next.js **não** se aplica |
| Jarvis do Matheus (:8790) | Python + página própria | Serviço de terceiro, isolado (`JARVIS-MATHEUS.md`) |
| Ollama, Faster-Whisper, Kokoro, Obsidian | Serviços especializados | Integração futura sempre **pelo servidor** do Next.js, nunca direto do navegador |

## 2. Referência tecnológica: Nooo (inspecionada só em leitura)

Conferido diretamente no código de `~/nuu` (`package.json`, `node_modules/*/package.json`, configurações e `src/`), sem
alterar nada. Nenhum dado, credencial, regra comercial ou funcionalidade da Nooo foi copiado.

| Item | Nooo (real) | Jardis (Etapa 09) |
|---|---|---|
| Next.js | 15.5.20, App Router (`src/app`) | 15.5.20, App Router ✅ |
| React | 19.1.0 | 19.1.0 ✅ |
| TypeScript | 5.9, `strict`, alias `@/*` → `src/*` | 5.9, `strict`, mesmo alias ✅ |
| Tailwind CSS | 4 (`@tailwindcss/postcss`, `tw-animate-css`) + `tailwind.config.ts` legado | 4 (`@tailwindcss/postcss`, `tw-animate-css`), sem config legado ✅ |
| shadcn/ui | `components.json` new-york, `rsc: true`, lucide, `src/components/ui` | Igual ✅ (button, card, badge) |
| Zod | 4 | 4 ✅ (validação do ambiente) |
| Better Auth | 1.3, adaptador Drizzle, `getSessionCookie` no middleware de `/admin` | 1.3, `getSessionCookie` no middleware ✅. Servidor e banco **não configurados** |
| TanStack Query | 5 (`providers/react-query.tsx`) | **Não instalado** (sem dados no cliente ainda) |
| Drizzle ORM / PostgreSQL | Drizzle 0.44 + `pg` (local, Docker `nooo-postgres-local`) e `@neondatabase/serverless` (Neon em produção) | **Não instalados** (sem banco nesta etapa) |
| Formulários | React Hook Form + Zod | Não há formulários ainda |
| Gerenciador | npm (`package-lock.json` v3) | npm ✅ |
| Organização | Feature-based: `src/app` só rotas; `src/features/<dominio>/{components/{admin,store},actions,queries,hooks,schemas,lib,types,constants}`; `src/components/ui`; `src/lib`; `src/db` (regras em `~/nuu/regras.md`) | Mesmo padrão ✅ |
| Lint/formatação | ESLint 9 (`next/core-web-vitals`, `next/typescript`, `simple-import-sort`), Prettier + `prettier-plugin-tailwindcss` | Igual ✅ |
| Segurança | Middleware de `/admin` (cookie) + validação de sessão e permissão no layout do servidor; scripts que impedem tocar produção sem querer | Mesmo padrão em duas camadas ✅ (ver §5) |
| Build | `typescript.ignoreBuildErrors: true` e `eslint.ignoreDuringBuilds: true` (dívida histórica) | **Não copiado:** o Jardis falha o build com erro de tipo ou lint |
| Publicação | Vercel (`vercel.json`, `.vercel/`), banco Neon | Produção do Jardis ainda **não definida** (ARQUITETURA §9) |

**Divergências para decisão do proprietário** (nenhuma foi resolvida por conta própria):

1. **Hospedagem e banco de produção:** a Nooo usa Vercel + Neon. Os documentos do Jardis dizem "hospedagem externa a
   definir" e "PostgreSQL novo e exclusivo". Os workers persistentes e a fila no PostgreSQL (ARQUITETURA §4) não rodam
   em funções serverless da Vercel. Decidir antes da etapa de banco/publicação.
2. **Direção visual da Home:** o protótipo migrado é **escuro**. `HOME-PUBLICA.md` pede fundo **claro**, o texto "Olá, eu sou
   Jardis" e a esfera reativa. O design não foi reformulado (exigência da Etapa 09). A animação definitiva está com o proprietário.

## 3. Estrutura de diretórios

```
/home/junior/jardis
├── AGENTS.md · README.md · docs/            # documentação permanente (inalterada em estrutura)
├── package.json · package-lock.json         # npm; sem Vite
├── next.config.ts                           # cabeçalhos de segurança; X-Robots-Tag noindex no /admin
├── tsconfig.json · eslint.config.mjs · .prettierrc.json · .prettierignore · postcss.config.mjs · components.json
├── .env.example                             # só JARDIS_ADMIN_PREVIEW_LOCAL (sem credenciais)
├── scripts/web-iniciar.sh · web-parar.sh · web-status.sh · web-comum.sh
└── src/
    ├── middleware.ts                        # 1ª barreira do /admin (cookie do Better Auth)
    ├── app/
    │   ├── (publico)/layout.tsx             # layout RAIZ público (estilos do protótipo)
    │   ├── (publico)/page.tsx               # "/"  → Home pública
    │   ├── (admin)/layout.tsx · admin.css   # layout RAIZ administrativo (Tailwind + shadcn/ui)
    │   ├── (admin)/admin/entrar/page.tsx    # "/admin/entrar" (pública; sem formulário falso)
    │   └── (admin)/admin/(painel)/          # PROTEGIDO: layout.tsx valida acesso no servidor
    │       ├── page.tsx                     # "/admin" → Visão geral
    │       └── [modulo]/page.tsx            # "/admin/<modulo>" (só os de MODULOS_ADMIN; outros → 404)
    ├── features/
    │   ├── home/components/                 # componentes migrados do protótipo
    │   ├── home/constants/demo-data.ts      # dados fictícios (idênticos ao protótipo)
    │   ├── home/styles/                     # CSS do protótipo (idênticos byte a byte)
    │   └── administracao/{components,constants,lib}
    ├── components/ui/                       # shadcn/ui: button, card, badge
    ├── constants/marca.ts                   # MARCA = "Jardis"
    └── lib/{utils.ts, ambiente.ts}          # cn() e leitura do ambiente com Zod
```

**Dois layouts raiz** (`(publico)` e `(admin)`): o CSS global do protótipo (seletores como `header`, `h2`, `dialog`) não vaza
para o painel, e o Tailwind do painel não altera a Home. A navegação entre as duas áreas recarrega a página inteira.

## 4. Migração do protótipo Vite

| Protótipo (Vite) | Next.js | Adaptação |
|---|---|---|
| `Core.tsx` + `core.css` | `features/home/components/nucleo-orquestracao.tsx` + `styles/core.css` | `'use client'`; `useId()` filtrado para caracteres válidos em `url(#id)` (o React 19.1 gera `«»`) |
| `Demo.tsx` + `demo.css` + `demo-data.ts` | `demonstracoes.tsx` + `styles/demo.css` + `constants/demo-data.ts` | `'use client'`; caminhos de import |
| `Office.tsx` + `office.css` | `ambiente-virtual.tsx` + `styles/office.css` | `'use client'`; carregado por `next/dynamic` com `ssr: false` (antes `React.lazy` + `Suspense`) |
| `main.tsx` + `style.css` | `home-publica.tsx` (Server Component), `cabecalho-publico.tsx` (Client: menu e diálogo), `logo.tsx`, `styles/home.css` | `document.title` e `<meta>` → `metadata`/`viewport` do Next |
| `brand.ts` (`'Jardes'`) | `constants/marca.ts` (`'Jardis'`) | Nome oficial (AGENTS.md §1) |
| `index.html`, `vite.config.ts`, `eslint.config.js`, `dist/`, `node_modules/` | removidos | Backup verificado (abaixo) |

- Os quatro arquivos CSS e `demo-data.ts` são **idênticos byte a byte** aos originais (`.prettierignore` os protege).
- O Three.js (núcleo e ambiente virtual), as animações, as interações e os dados fictícios foram mantidos. Nenhuma animação nova foi criada.
- **Backup do protótipo:** `~/jardes-stack/backups/etapa09-prototipo-vite-20261130-192330/` (`jardis-antes-etapa09.tar.gz`,
  SHA-256 por arquivo, restauração testada). Para recuperar: `tar -xzf jardis-antes-etapa09.tar.gz -C <pasta-vazia>`.

## 5. Painel administrativo e segurança

- Estrutura e tokens visuais inspirados na interface original do OpenJarvis: barra lateral de 260 px, neutros zinc,
  destaque ciano, claro por padrão e escuro pela preferência do sistema. A navegação espelha a do OpenJarvis
  (Dashboard → Visão geral, Chat → Conversas, Agents → Agentes, Data Sources → Fontes de dados, Logs → Registros, Settings → Configurações).
- **Nenhum módulo é operacional.** Cada tela mostra "Planejado · não operacional" e não exibe nem simula dados.
- **Proteção em duas camadas (fail-closed):**
  1. `src/middleware.ts`: sem cookie de sessão do Better Auth, redireciona para `/admin/entrar`.
  2. `(painel)/layout.tsx` → `avaliarAcessoAdmin()` (servidor, `force-dynamic`): enquanto o Better Auth não estiver
     configurado, **nega sempre**, mesmo com um cookie forjado.
- **Pré-visualização local** (`JARDIS_ADMIN_PREVIEW_LOCAL=1`): exibe a estrutura do painel com uma faixa de aviso. É aceita
  **somente** com `next dev` **e** host `localhost`/`127.0.0.1`. Em `next build`/`next start` é ignorada (testado).
- Cabeçalhos: `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy` (câmera e
  localização bloqueadas; microfone liberado para a voz futura), `X-Robots-Tag: noindex` no `/admin`; sem `X-Powered-By`.
- Bind somente em `127.0.0.1:5720`. Nenhuma credencial é lida. A Home não contém links nem dados administrativos.

## 6. Comandos

```bash
cd /home/junior/jardis
scripts/web-iniciar.sh            # produção local: next build + next start → http://localhost:5720
scripts/web-iniciar.sh dev        # desenvolvimento (next dev)
scripts/web-iniciar.sh dev-admin  # desenvolvimento + pré-visualização local do painel
scripts/web-status.sh             # está rodando?
scripts/web-parar.sh              # encerra só a aplicação web do Jardis
```

Os scripts usam o Node isolado `~/jardes-stack/toolchains/nvm/versions/node/v22.23.5` (o `nvm.sh` não existe nessa pasta,
então o binário é usado diretamente pelo `PATH`). Log: `~/jardes-stack/logs/jardis-web.log`.
Validação manual: `npm run typecheck`, `npm run lint`, `npm run build` (com o mesmo `PATH`).

## 7. Convenções

- `src/app` só contém `page.tsx`, `layout.tsx` e afins. Lógica e UI ficam em `src/features/<dominio>` (padrão da Nooo).
- Server Components por padrão. `'use client'` só com estado, eventos ou APIs do navegador (WebGL, `<dialog>`, `IntersectionObserver`).
- Componentes de UI novos vêm do shadcn/ui (`src/components/ui`). Variantes com `class-variance-authority`.
- Nomes de arquivos em português, kebab-case. Código novo usa o nome **Jardis**.
- Zod em toda entrada externa. Segredos nunca com prefixo `NEXT_PUBLIC_`.
- O build falha com erro de TypeScript ou de lint (não use `ignoreBuildErrors`).
- Os estilos do protótipo ficam como CSS próprio até uma decisão de redesign do proprietário.

## 8. Próxima etapa (somente com autorização, após o teste manual)

Integração dos recursos de inteligência pelo servidor do Next.js: banco PostgreSQL exclusivo + Drizzle, configuração do
Better Auth com papéis por empresa, TanStack Query no painel e a camada de adaptação para o OpenJarvis (ADR-001).
Antes disso, o proprietário precisa decidir as divergências do §2.
