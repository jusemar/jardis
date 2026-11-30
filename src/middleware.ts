import { getSessionCookie } from "better-auth/cookies";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { previewLocalPermitido } from "@/features/administracao/lib/preview-local";

// Primeira barreira do painel (mesmo padrão da Nooo): sem cookie de sessão do
// Better Auth, redireciona para /admin/entrar. A validação definitiva da
// sessão acontece no servidor, em `avaliarAcessoAdmin` (layout do painel).
const ROTAS_PUBLICAS_ADMIN = new Set(["/admin/entrar"]);

export function middleware(request: NextRequest) {
  const caminho = request.nextUrl.pathname;
  if (ROTAS_PUBLICAS_ADMIN.has(caminho)) return NextResponse.next();

  const preview = previewLocalPermitido({
    nodeEnv: process.env.NODE_ENV,
    flag: process.env.JARDIS_ADMIN_PREVIEW_LOCAL,
    host: request.headers.get("host"),
  });

  if (!preview && !getSessionCookie(request)) {
    const destino = new URL("/admin/entrar", request.url);
    destino.searchParams.set("motivo", "sessao_ausente");
    return NextResponse.redirect(destino);
  }
  return NextResponse.next();
}

export const config = { matcher: ["/admin", "/admin/:path*"] };
