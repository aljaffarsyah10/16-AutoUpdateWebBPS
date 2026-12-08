import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import {
  createSessionToken,
  SESSION_COOKIE_NAME,
  type SessionUser,
} from "@/lib/auth";
import { evaluateProxyAuth, proxy } from "@/proxy";

const TEST_SECRET = "test-secret-key-minimum-16-chars";

const TEST_USER: SessionUser = {
  id: "user-1",
  email: "admin@bps.go.id",
  name: "Admin BPS",
  role: "ADMIN",
};

let prevSecret: string | undefined;

beforeEach(() => {
  prevSecret = process.env.AUTH_SECRET;
  process.env.AUTH_SECRET = TEST_SECRET;
});

afterEach(() => {
  if (prevSecret === undefined) {
    delete process.env.AUTH_SECRET;
  } else {
    process.env.AUTH_SECRET = prevSecret;
  }
});

describe("evaluateProxyAuth", () => {
  const protectedRoutes = [
    "/",
    "/dashboard",
    "/instagram",
    "/upload-queue",
    "/logs",
    "/settings",
  ];

  it("redirects unauthenticated requests on protected routes to /login with 307", () => {
    for (const route of protectedRoutes) {
      const result = evaluateProxyAuth(route, undefined);
      assert.deepEqual(
        result,
        { action: "redirect", destination: "/login", status: 307 },
        `Expected redirect to /login for unauthenticated ${route}`
      );
    }
  });

  it("redirects requests with invalid session token on protected routes to /login with 307", () => {
    for (const route of protectedRoutes) {
      const result = evaluateProxyAuth(route, "invalid.token.value");
      assert.deepEqual(
        result,
        { action: "redirect", destination: "/login", status: 307 },
        `Expected redirect to /login for invalid token on ${route}`
      );
    }
  });

  it("allows authenticated requests on protected routes", () => {
    const token = createSessionToken(TEST_USER);

    for (const route of protectedRoutes) {
      const result = evaluateProxyAuth(route, token);
      assert.deepEqual(
        result,
        { action: "next" },
        `Expected next for authenticated ${route}`
      );
    }
  });

  it("redirects authenticated requests on /login to /dashboard with 307", () => {
    const token = createSessionToken(TEST_USER);
    const result = evaluateProxyAuth("/login", token);
    assert.deepEqual(result, {
      action: "redirect",
      destination: "/dashboard",
      status: 307,
    });
  });

  it("allows unauthenticated requests on /login", () => {
    const result = evaluateProxyAuth("/login", undefined);
    assert.deepEqual(result, { action: "next" });
  });

  it("bypasses /api/*, /_next/*, and /favicon.ico without session cookie", () => {
    const bypassedPaths = [
      "/api/auth/login",
      "/api/dashboard",
      "/api/upload-queue",
      "/_next/static/chunks/main.js",
      "/favicon.ico",
    ];

    for (const pathname of bypassedPaths) {
      const result = evaluateProxyAuth(pathname, undefined);
      assert.deepEqual(
        result,
        { action: "next" },
        `Expected bypass (next) for ${pathname}`
      );
    }
  });
});

describe("proxy NextRequest integration", () => {
  it("returns 307 redirect to /login for unauthenticated NextRequest to /dashboard", () => {
    const req = new NextRequest("http://localhost:3000/dashboard");
    const res = proxy(req);

    assert.equal(res.status, 307);
    assert.equal(res.headers.get("location"), "http://localhost:3000/login");
  });

  it("returns 307 redirect to /login for invalid cookie on /settings", () => {
    const req = new NextRequest("http://localhost:3000/settings", {
      headers: {
        cookie: `${SESSION_COOKIE_NAME}=tampered.signature`,
      },
    });
    const res = proxy(req);

    assert.equal(res.status, 307);
    assert.equal(res.headers.get("location"), "http://localhost:3000/login");
  });

  it("passes through authenticated NextRequest to /dashboard", () => {
    const token = createSessionToken(TEST_USER);
    const req = new NextRequest("http://localhost:3000/dashboard", {
      headers: {
        cookie: `${SESSION_COOKIE_NAME}=${token}`,
      },
    });
    const res = proxy(req);

    assert.equal(res.status, 200);
    assert.equal(res.headers.get("location"), null);
  });

  it("returns 307 redirect to /dashboard for authenticated NextRequest to /login", () => {
    const token = createSessionToken(TEST_USER);
    const req = new NextRequest("http://localhost:3000/login", {
      headers: {
        cookie: `${SESSION_COOKIE_NAME}=${token}`,
      },
    });
    const res = proxy(req);

    assert.equal(res.status, 307);
    assert.equal(
      res.headers.get("location"),
      "http://localhost:3000/dashboard"
    );
  });

  it("bypasses /api/* routes without redirecting", () => {
    const req = new NextRequest("http://localhost:3000/api/dashboard");
    const res = proxy(req);

    assert.equal(res.status, 200);
    assert.equal(res.headers.get("location"), null);
  });
});
