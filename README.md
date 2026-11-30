# Jardis

Plataforma de IA agêntica, multiusuário e multiempresa. Este diretório contém a **aplicação web própria do Jardis**
(Next.js: Home pública + painel administrativo com conversa por texto e voz) e a documentação permanente.

- Leia primeiro: [AGENTS.md](AGENTS.md)
- Aplicação web (arquitetura, banco, segurança, comandos): [docs/APLICACAO-WEB.md](docs/APLICACAO-WEB.md)
- Vite não é permitido na aplicação própria do Jardis, inclusive para prototipação.

```bash
scripts/jardis-iniciar.sh          # sobe tudo → http://localhost:5720/admin
npm run proprietario:configurar    # uma única vez: conta do proprietário
scripts/jardis-status.sh
scripts/jardis-parar.sh
```
