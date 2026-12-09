import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/auth";

const PROTECTED_PREFIXES = [
  "/dashboard",
  "/instagram",
  "/upload-queue",
  "/bps-berita",
  "/logs",
  "/settings",
] as const;

export type ProxyAuthDecision =
  | { action: "next" }
  | { action: "redirect"; destination: "/login" | "/dashboard"; status: 307 };

function isBypassedPath(pathname: string): boolean {
  return (
    pathname === "/api" ||
    pathname.startsWith("/api/") ||
    pathname.startsWith("/_next/") ||
    pathname === "/favicon.ico" ||
    /\.[a-zA-Z0-9]+$/.test(pathname)
  );
}

function isProtectedRoute(pathname: string): boolean {
  if (pathname === "/") return true;
  return PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

/**
 * Evaluates whether an incoming page request should proceed or redirect
 * based on route protection rules and the session cookie token.
 */
export function evaluateProxyAuth(
  pathname: string,
  sessionToken: string | undefined
): ProxyAuthDecision {
  if (isBypassedPath(pathname)) {
    return { action: "next" };
  }

  const user = sessionToken ? verifySessionToken(sessionToken) : null;

  if (pathname === "/login" || pathname.startsWith("/login/")) {
    if (user) {
      return { action: "redirect", destination: "/dashboard", status: 307 };
    }
    return { action: "next" };
  }

  if (isProtectedRoute(pathname) && !user) {
    return { action: "redirect", destination: "/login", status: 307 };
  }

  return { action: "next" };
}

export function proxy(request: NextRequest) {
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const decision = evaluateProxyAuth(request.nextUrl.pathname, token);

  if (decision.action === "redirect") {
    return NextResponse.redirect(
      new URL(decision.destination, request.url),
      decision.status
    );
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon\\.ico|.*\\..*).*)"],
};
