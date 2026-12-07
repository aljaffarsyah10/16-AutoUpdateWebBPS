import crypto from "node:crypto";
import { cookies } from "next/headers";
import type { NextResponse } from "next/server";
import { apiError, type ApiErrorResponse } from "@/lib/api-response";

export const SESSION_COOKIE_NAME = "bps_session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: "ADMIN" | "OPERATOR";
}

interface SessionPayload extends SessionUser {
  exp: number;
}

function getAuthSecret(): string {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error("AUTH_SECRET must be configured (minimum 16 characters).");
  }
  return secret;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;

  const [salt, derivedHex] = parts;
  if (!salt || !derivedHex) return false;

  const expectedBuf = Buffer.from(derivedHex, "hex");
  const actualBuf = crypto.scryptSync(password, salt, 64);

  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

function signPayload(encodedPayload: string): string {
  const secret = getAuthSecret();
  return crypto
    .createHmac("sha256", secret)
    .update(encodedPayload)
    .digest("base64url");
}

export function createSessionToken(user: SessionUser): string {
  const payload: SessionPayload = {
    ...user,
    exp: Date.now() + SESSION_TTL_MS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url"
  );
  const signature = signPayload(encodedPayload);
  return `${encodedPayload}.${signature}`;
}

export function verifySessionToken(token: string): SessionUser | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 2) return null;

    const [encodedPayload, providedSig] = parts;
    if (!encodedPayload || !providedSig) return null;

    const expectedSig = signPayload(encodedPayload);
    const providedBuf = Buffer.from(providedSig, "utf8");
    const expectedBuf = Buffer.from(expectedSig, "utf8");

    if (providedBuf.length !== expectedBuf.length) return null;
    if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) return null;

    const parsed = JSON.parse(
      Buffer.from(encodedPayload, "base64url").toString("utf8")
    ) as Partial<SessionPayload>;

    if (
      !parsed.id ||
      !parsed.email ||
      !parsed.name ||
      (parsed.role !== "ADMIN" && parsed.role !== "OPERATOR") ||
      typeof parsed.exp !== "number"
    ) {
      return null;
    }

    if (parsed.exp <= Date.now()) return null;

    return {
      id: parsed.id,
      email: parsed.email,
      name: parsed.name,
      role: parsed.role,
    };
  } catch {
    return null;
  }
}

export async function setSessionCookie(user: SessionUser): Promise<void> {
  const token = createSessionToken(user);
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
}

export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE_NAME);
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  return verifySessionToken(token);
}

export async function requireAuth(): Promise<
  | { user: SessionUser; errorResponse?: never }
  | { user?: never; errorResponse: NextResponse<ApiErrorResponse> }
> {
  const user = await getSessionUser();
  if (!user) {
    return {
      errorResponse: apiError(
        "UNAUTHORIZED",
        "Autentikasi diperlukan untuk mengakses endpoint ini.",
        401
      ),
    };
  }
  return { user };
}

export function authorizeRole(
  user: SessionUser | null,
  allowedRoles: Array<SessionUser["role"]>
):
  | { user: SessionUser; errorResponse?: never }
  | { user?: never; errorResponse: NextResponse<ApiErrorResponse> } {
  if (!user) {
    return {
      errorResponse: apiError(
        "UNAUTHORIZED",
        "Autentikasi diperlukan untuk mengakses endpoint ini.",
        401
      ),
    };
  }

  if (!allowedRoles.includes(user.role)) {
    const message =
      allowedRoles.length === 1 && allowedRoles[0] === "ADMIN"
        ? "Akses ditolak: hanya Admin yang diizinkan."
        : "Akses ditolak: role Anda tidak memiliki izin untuk mengakses endpoint ini.";

    return {
      errorResponse: apiError("FORBIDDEN", message, 403),
    };
  }

  return { user };
}

export async function requireRole(
  allowedRoles: Array<SessionUser["role"]>
): Promise<
  | { user: SessionUser; errorResponse?: never }
  | { user?: never; errorResponse: NextResponse<ApiErrorResponse> }
> {
  const user = await getSessionUser();
  return authorizeRole(user, allowedRoles);
}

export async function requireAdmin(): Promise<
  | { user: SessionUser; errorResponse?: never }
  | { user?: never; errorResponse: NextResponse<ApiErrorResponse> }
> {
  return requireRole(["ADMIN"]);
}
