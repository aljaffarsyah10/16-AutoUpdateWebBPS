import { afterEach, beforeEach, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import {
  authorizeRole,
  createSessionToken,
  verifySessionToken,
  type SessionUser,
} from "@/lib/auth";
import type {
  IgFetchOptions,
  IgFetchedPost,
  IIgFetcherAdapter,
} from "@/lib/adapters/types";
import {
  IgSyncService,
  type IgSyncServiceDeps,
} from "@/lib/services/ig-sync.service";

async function createSolidPng(r: number, g: number, b: number): Promise<Buffer> {
  return sharp({
    create: {
      width: 64,
      height: 64,
      channels: 4,
      background: { r, g, b, alpha: 1 },
    },
  })
    .png()
    .toBuffer();
}

function createFakeStore(initialSettings: Record<string, string> = {}) {
  const posts: Array<Record<string, unknown>> = [];
  const mediaFiles: Array<Record<string, unknown>> = [];
  const publishJobs: Array<Record<string, unknown>> = [];
  const activityLogs: Array<Record<string, unknown>> = [];
  let seq = 1;

  const db = {
    igPost: {
      findUnique: async (args: {
        where: { id?: string; igPostId?: string };
        include?: { mediaFiles?: boolean };
      }) => {
        const found = posts.find((p) =>
          args.where.id
            ? p.id === args.where.id
            : p.igPostId === args.where.igPostId
        );
        if (!found) return null;
        if (args.include?.mediaFiles) {
          return {
            ...found,
            mediaFiles: mediaFiles.filter((m) => m.igPostId === found.id),
          };
        }
        return { ...found };
      },
      upsert: async (args: {
        where: { igPostId: string };
        update: Record<string, unknown>;
        create: Record<string, unknown>;
      }) => {
        const existingIdx = posts.findIndex(
          (p) => p.igPostId === args.where.igPostId
        );
        if (existingIdx >= 0) {
          posts[existingIdx] = {
            ...posts[existingIdx],
            ...args.update,
            updatedAt: new Date(),
          };
          return { ...posts[existingIdx] };
        }
        const created = {
          id: `post-${seq++}`,
          errorMessage: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...args.create,
        };
        posts.push(created);
        return { ...created };
      },
      update: async (args: {
        where: { id: string };
        data: Record<string, unknown>;
      }) => {
        const idx = posts.findIndex((p) => p.id === args.where.id);
        if (idx < 0) throw new Error("Post not found");
        posts[idx] = { ...posts[idx], ...args.data, updatedAt: new Date() };
        return { ...posts[idx] };
      },
      delete: async (args: { where: { id: string } }) => {
        const idx = posts.findIndex((p) => p.id === args.where.id);
        if (idx >= 0) {
          const [removed] = posts.splice(idx, 1);
          return removed;
        }
        throw new Error("Post not found");
      },
    },
    igMediaFile: {
      deleteMany: async (args: { where: { igPostId: string } }) => {
        for (let i = mediaFiles.length - 1; i >= 0; i -= 1) {
          if (mediaFiles[i].igPostId === args.where.igPostId) {
            mediaFiles.splice(i, 1);
          }
        }
        return { count: 0 };
      },
      create: async (args: { data: Record<string, unknown> }) => {
        const created = {
          id: `media-${seq++}`,
          createdAt: new Date(),
          ...args.data,
        };
        mediaFiles.push(created);
        return created;
      },
    },
    bpsPublishJob: {
      findUnique: async (args: { where: { igPostId: string } }) =>
        publishJobs.find((j) => j.igPostId === args.where.igPostId) ?? null,
      create: async (args: { data: Record<string, unknown> }) => {
        const created = { id: `job-${seq++}`, ...args.data };
        publishJobs.push(created);
        return created;
      },
    },
    activityLog: {
      create: async (args: { data: Record<string, unknown> }) => {
        const created = { id: `log-${seq++}`, ...args.data };
        activityLogs.push(created);
        return created;
      },
    },
  };

  const settings = {
    getSetting: async (key: string, defaultValue = "") =>
      key in initialSettings ? initialSettings[key] : defaultValue,
    getSettingNumber: async (key: string, defaultValue: number) => {
      const raw = initialSettings[key];
      const parsed = Number(raw);
      return raw !== undefined && Number.isFinite(parsed) && parsed > 0
        ? parsed
        : defaultValue;
    },
    getSettingBoolean: async (key: string, defaultValue: boolean) => {
      const raw = initialSettings[key];
      if (raw === "true") return true;
      if (raw === "false") return false;
      return defaultValue;
    },
  };

  const deps: IgSyncServiceDeps = {
    db: db as unknown as NonNullable<IgSyncServiceDeps["db"]>,
    settings,
  };

  return { deps, posts, publishJobs, activityLogs };
}

describe("critical-bugs: ig_video_handling & FULL_AUTO queue trigger", () => {
  let tempDir: string;
  let originalStorageDir: string | undefined;
  let pngBuffer: Buffer;

  beforeEach(async () => {
    originalStorageDir = process.env.STORAGE_ROOT;
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "bps-critical-test-"));
    process.env.STORAGE_ROOT = tempDir;
    pngBuffer = await createSolidPng(12, 84, 168);

    mock.method(globalThis, "fetch", async () => {
      return new Response(new Uint8Array(pngBuffer), {
        status: 200,
        headers: { "Content-Type": "image/png" },
      });
    });
  });

  afterEach(async () => {
    mock.restoreAll();
    if (originalStorageDir === undefined) {
      delete process.env.STORAGE_ROOT;
    } else {
      process.env.STORAGE_ROOT = originalStorageDir;
    }
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it("passes includeVideoThumbnail=false for SKIP and SKIP_VIDEO, and true for THUMBNAIL_ONLY", async () => {
    const cases: Array<{ setting: string; expected: boolean }> = [
      { setting: "SKIP", expected: false },
      { setting: "SKIP_VIDEO", expected: false },
      { setting: "THUMBNAIL_ONLY", expected: true },
    ];

    for (const testCase of cases) {
      let receivedOptions: IgFetchOptions | null = null;
      const adapter: IIgFetcherAdapter = {
        name: "FakeAdapter",
        fetchRecentPosts: async (options) => {
          receivedOptions = options;
          return [];
        },
      };

      const store = createFakeStore({
        ig_video_handling: testCase.setting,
      });
      const service = new IgSyncService(adapter, store.deps);

      await service.syncNow();

      assert.ok(receivedOptions, `fetchRecentPosts should be called for ${testCase.setting}`);
      assert.equal(
        (receivedOptions as IgFetchOptions).includeVideoThumbnail,
        testCase.expected,
        `ig_video_handling=${testCase.setting} should set includeVideoThumbnail=${testCase.expected}`
      );
    }
  });

  it("calls onFullAutoQueued only when downloadedCount > 0, publish_mode === FULL_AUTO, and skipQueueTrigger is not true", async () => {
    const makePost = (idSuffix: string, publishedAt: string): IgFetchedPost => ({
      igPostId: `ig-auto-${idSuffix}`,
      shortcode: `AUTO${idSuffix}`,
      permalink: `https://www.instagram.com/p/AUTO${idSuffix}/`,
      captionRaw: "Berita Statistik Sitaro",
      mediaType: "IMAGE",
      publishedAt: new Date(publishedAt),
      mediaUrls: [`https://cdn.example.com/auto${idSuffix}.jpg`],
    });

    const emptyAdapter: IIgFetcherAdapter = {
      name: "FakeAdapter",
      fetchRecentPosts: async () => [],
    };

    // 1. downloadedCount > 0 + FULL_AUTO -> triggers queue
    let triggerCount = 0;
    const storeFullAuto = createFakeStore({ publish_mode: "FULL_AUTO" });
    const serviceFullAuto = new IgSyncService(
      {
        name: "FakeAdapter",
        fetchRecentPosts: async () => [makePost("1", "2026-06-15T08:00:00.000Z")],
      },
      {
        ...storeFullAuto.deps,
        onFullAutoQueued: async () => {
          triggerCount += 1;
        },
      }
    );
    const res1 = await serviceFullAuto.syncNow();
    assert.equal(res1.downloadedCount, 1);
    assert.equal(triggerCount, 1);

    // 2. downloadedCount > 0 + SEMI_AUTO -> does NOT trigger queue
    let semiAutoTriggerCount = 0;
    const storeSemiAuto = createFakeStore({ publish_mode: "SEMI_AUTO" });
    const serviceSemiAuto = new IgSyncService(
      {
        name: "FakeAdapter",
        fetchRecentPosts: async () => [makePost("2", "2026-06-16T08:00:00.000Z")],
      },
      {
        ...storeSemiAuto.deps,
        onFullAutoQueued: async () => {
          semiAutoTriggerCount += 1;
        },
      }
    );
    const res2 = await serviceSemiAuto.syncNow();
    assert.equal(res2.downloadedCount, 1);
    assert.equal(semiAutoTriggerCount, 0);

    // 3. downloadedCount === 0 + FULL_AUTO -> does NOT trigger queue
    let zeroDownloadTriggerCount = 0;
    const storeZero = createFakeStore({ publish_mode: "FULL_AUTO" });
    const serviceZero = new IgSyncService(emptyAdapter, {
      ...storeZero.deps,
      onFullAutoQueued: async () => {
        zeroDownloadTriggerCount += 1;
      },
    });
    const res3 = await serviceZero.syncNow();
    assert.equal(res3.downloadedCount, 0);
    assert.equal(zeroDownloadTriggerCount, 0);

    // 4. downloadedCount > 0 + FULL_AUTO + skipQueueTrigger: true -> does NOT trigger queue
    let skippedTriggerCount = 0;
    const storeSkipped = createFakeStore({ publish_mode: "FULL_AUTO" });
    const serviceSkipped = new IgSyncService(
      {
        name: "FakeAdapter",
        fetchRecentPosts: async () => [makePost("4", "2026-06-17T08:00:00.000Z")],
      },
      {
        ...storeSkipped.deps,
        onFullAutoQueued: async () => {
          skippedTriggerCount += 1;
        },
      }
    );
    const res4 = await serviceSkipped.syncNow({ skipQueueTrigger: true });
    assert.equal(res4.downloadedCount, 1);
    assert.equal(skippedTriggerCount, 0);
  });
});

describe("critical-bugs: auth & RBAC", () => {
  let originalAuthSecret: string | undefined;

  beforeEach(() => {
    originalAuthSecret = process.env.AUTH_SECRET;
    process.env.AUTH_SECRET = "test-secret-key-minimum-16-chars";
  });

  afterEach(() => {
    if (originalAuthSecret === undefined) {
      delete process.env.AUTH_SECRET;
    } else {
      process.env.AUTH_SECRET = originalAuthSecret;
    }
  });

  it("createSessionToken & verifySessionToken preserve ADMIN and OPERATOR roles", () => {
    const adminUser: SessionUser = {
      id: "u-admin",
      email: "admin@bpssitaro.go.id",
      name: "Admin BPS",
      role: "ADMIN",
    };
    const operatorUser: SessionUser = {
      id: "u-op",
      email: "operator@bpssitaro.go.id",
      name: "Operator BPS",
      role: "OPERATOR",
    };

    const adminToken = createSessionToken(adminUser);
    const operatorToken = createSessionToken(operatorUser);

    assert.deepEqual(verifySessionToken(adminToken), adminUser);
    assert.deepEqual(verifySessionToken(operatorToken), operatorUser);
  });

  it("authorizeRole allows ADMIN and returns 403 FORBIDDEN for OPERATOR on ADMIN-only endpoints", async () => {
    const adminUser: SessionUser = {
      id: "u-admin",
      email: "admin@bpssitaro.go.id",
      name: "Admin BPS",
      role: "ADMIN",
    };
    const operatorUser: SessionUser = {
      id: "u-op",
      email: "operator@bpssitaro.go.id",
      name: "Operator BPS",
      role: "OPERATOR",
    };

    const adminCheck = authorizeRole(adminUser, ["ADMIN"]);
    assert.equal(adminCheck.errorResponse, undefined);
    assert.deepEqual(adminCheck.user, adminUser);

    const operatorCheck = authorizeRole(operatorUser, ["ADMIN"]);
    assert.ok(operatorCheck.errorResponse);
    assert.equal(operatorCheck.errorResponse.status, 403);
    const operatorBody = (await operatorCheck.errorResponse.json()) as {
      success: boolean;
      error: { code: string };
    };
    assert.equal(operatorBody.success, false);
    assert.equal(operatorBody.error.code, "FORBIDDEN");

    const unauthCheck = authorizeRole(null, ["ADMIN"]);
    assert.ok(unauthCheck.errorResponse);
    assert.equal(unauthCheck.errorResponse.status, 401);
  });
});
