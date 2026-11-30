import { getSessionCookie } from "better-auth/cookies";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

// Primeira barreira do painel (mesmo padrão da Nooo): sem cookie de sessão do
// Better Auth, redireciona para /admin/entrar. A validação real da sessão,
// do perfil e das permissões acontece no servidor (layout e server actions).
const ROTAS_PUBLICAS_ADMIN = new Set(["/admin/entrar"]);

/** Origem de outro site numa requisição de escrita → recusada (CSRF / login CSRF). */
function origemEstrangeira(request: NextRequest) {
  if (request.method === "GET" || request.method === "HEAD") return false;
  const origem = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return true;
  if (!origem) return false;
  try {
    return new URL(origem).host !== request.headers.get("host");
  } catch {
    return true;
  }
}

export function middleware(request: NextRequest) {
  const caminho = request.nextUrl.pathname;
  if (origemEstrangeira(request)) {
    return NextResponse.json({ erro: "origem_nao_permitida" }, { status: 403 });
  }
  // Rotas do Better Auth: só a checagem de origem acima; o resto é com a biblioteca.
  if (caminho.startsWith("/api/auth/")) return NextResponse.next();
  if (ROTAS_PUBLICAS_ADMIN.has(caminho)) return NextResponse.next();

  if (!getSessionCookie(request, { cookiePrefix: "jardis" })) {
    if (caminho.startsWith("/api/")) {
      return NextResponse.json({ erro: "nao_autenticado" }, { status: 401 });
    }
    const destino = new URL("/admin/entrar", request.url);
    destino.searchParams.set("motivo", "sessao_ausente");
    return NextResponse.redirect(destino);
  }
  return NextResponse.next();
}

// /api/auth/* passa só pela checagem de origem (são as rotas públicas do Better Auth).
export const config = {
  matcher: [
    "/admin",
    "/admin/:path*",
    "/api/auth/:path*",
    "/api/conversas/:path*",
    "/api/voz/:path*",
  ],
};
