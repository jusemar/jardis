import type { NextConfig } from "next";

// Cabeçalhos de segurança básicos para todas as rotas.
const cabecalhosSeguranca = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), geolocation=(), microphone=(self)" },
];

// Isolamento de builds entre as equipes (aprovado pelo proprietário; contrato em docs/APLICACAO-WEB.md):
// JARDIS_BUILD=home → saída em .next-home e tipos pelo tsconfig.home.json (prévias/testes da Home, Codex);
// sem a variável → .next e tsconfig.json (Admin e o servidor principal em 5720). Mesmo checkout e código.
const buildHome = process.env.JARDIS_BUILD === "home";

const nextConfig: NextConfig = {
  distDir: buildHome ? ".next-home" : ".next",
  typescript: { tsconfigPath: buildHome ? "tsconfig.home.json" : "tsconfig.json" },
  poweredByHeader: false,
  reactStrictMode: true,
  experimental: {
    // Áudio gravado (voz) chega por Server Action; 4 MB cobre ~60 s de Opus com folga.
    serverActions: { bodySizeLimit: "4mb" },
  },
  // Diferente da Nooo, o Jardis NÃO ignora erros de TypeScript nem de lint no build:
  // o projeto começa limpo e deve continuar assim.
  async headers() {
    return [
      { source: "/:path*", headers: cabecalhosSeguranca },
      {
        // O painel administrativo nunca deve ser indexado por buscadores.
        source: "/admin/:path*",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
      {
        source: "/admin",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
    ];
  },
};

export default nextConfig;
