import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  authorizeRole,
  createSessionToken,
  verifySessionToken,
  type SessionUser,
} from "@/lib/auth";

const ADMIN_USER: SessionUser = {
  id: "user-admin-1",
  email: "admin@bps.go.id",
  name: "Admin BPS",
  role: "ADMIN",
};

const OPERATOR_USER: SessionUser = {
  id: "user-operator-1",
  email: "operator@bps.go.id",
  name: "Operator BPS",
  role: "OPERATOR",
};

describe("auth RBAC: authorizeRole", () => {
  it("rejects unauthenticated user (null) with 401 UNAUTHORIZED", async () => {
    const result = authorizeRole(null, ["ADMIN"]);
    assert.ok(result.errorResponse, "Expected errorResponse for null user");
    assert.equal(result.user, undefined);
    assert.equal(result.errorResponse.status, 401);

    const body = (await result.errorResponse.json()) as {
      success: boolean;
      data: null;
      error: { code: string; message: string };
    };
    assert.equal(body.success, false);
    assert.equal(body.data, null);
    assert.equal(body.error.code, "UNAUTHORIZED");
  });

  it("rejects OPERATOR accessing ADMIN-only action with 403 FORBIDDEN", async () => {
    const result = authorizeRole(OPERATOR_USER, ["ADMIN"]);
    assert.ok(
      result.errorResponse,
      "Expected errorResponse for OPERATOR on ADMIN-only action"
    );
    assert.equal(result.user, undefined);
    assert.equal(result.errorResponse.status, 403);

    const body = (await result.errorResponse.json()) as {
      success: boolean;
      data: null;
      error: { code: string; message: string };
    };
    assert.equal(body.success, false);
    assert.equal(body.data, null);
    assert.equal(body.error.code, "FORBIDDEN");
  });

  it("allows ADMIN accessing ADMIN-only action", () => {
    const result = authorizeRole(ADMIN_USER, ["ADMIN"]);
    assert.equal(result.errorResponse, undefined);
    assert.deepEqual(result.user, ADMIN_USER);
  });

  it("allows both ADMIN and OPERATOR when both roles are permitted", () => {
    const adminRes = authorizeRole(ADMIN_USER, ["ADMIN", "OPERATOR"]);
    assert.equal(adminRes.errorResponse, undefined);
    assert.deepEqual(adminRes.user, ADMIN_USER);

    const opRes = authorizeRole(OPERATOR_USER, ["ADMIN", "OPERATOR"]);
    assert.equal(opRes.errorResponse, undefined);
    assert.deepEqual(opRes.user, OPERATOR_USER);
  });
});

describe("auth session token role preservation", () => {
  it("preserves ADMIN and OPERATOR roles across createSessionToken and verifySessionToken", () => {
    const prevSecret = process.env.AUTH_SECRET;
    process.env.AUTH_SECRET = "test-secret-key-minimum-16-chars";

    try {
      const adminToken = createSessionToken(ADMIN_USER);
      const verifiedAdmin = verifySessionToken(adminToken);
      assert.deepEqual(verifiedAdmin, ADMIN_USER);

      const opToken = createSessionToken(OPERATOR_USER);
      const verifiedOp = verifySessionToken(opToken);
      assert.deepEqual(verifiedOp, OPERATOR_USER);
    } finally {
      if (prevSecret === undefined) {
        delete process.env.AUTH_SECRET;
      } else {
        process.env.AUTH_SECRET = prevSecret;
      }
    }
  });
});
