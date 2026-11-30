# Jardis

Plataforma de IA agêntica, multiusuário e multiempresa. Este diretório contém a **aplicação web própria do Jardis**
(Next.js App Router: Home pública + painel administrativo) e a documentação permanente do projeto.

- Leia primeiro: [AGENTS.md](AGENTS.md)
- Aplicação web (arquitetura, estrutura, comandos): [docs/APLICACAO-WEB.md](docs/APLICACAO-WEB.md)
- Vite não é permitido na aplicação própria do Jardis, inclusive para prototipação.

```bash
scripts/web-iniciar.sh            # http://localhost:5720  (painel: /admin, bloqueado sem autenticação)
scripts/web-iniciar.sh dev-admin  # desenvolvimento com pré-visualização local do painel
scripts/web-parar.sh
```
