import type { NextConfig } from "next";

// Cabeçalhos de segurança básicos para todas as rotas.
const cabecalhosSeguranca = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), geolocation=(), microphone=(self)" },
];

const nextConfig: NextConfig = {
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
