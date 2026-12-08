import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "@/lib/prisma";
import type { IIgFetcherAdapter, IgFetchedPost } from "@/lib/adapters/types";
import { IgSyncService } from "@/lib/services/ig-sync.service";
import {
  detectIgLoginWall,
  extractPostsFromIgPayload,
  mergePosts,
  shouldStopMonthScroll,
} from "@/lib/adapters/ig-fetcher";
import {
  formatWitaDateKey,
  isDateInMonth,
  parseMonthRange,
} from "@/lib/services/month-filter";

function setupFakeSyncDeps() {
  const posts: Array<Record<string, unknown>> = [];
  const activityLogs: Array<Record<string, unknown>> = [];
  let seq = 1;

  const db = {
    igPost: {
      findUnique: async () => null,
      upsert: async (args: { create: Record<string, unknown> }) => {
        const created = { id: `post_${seq++}`, ...args.create };
        posts.push(created);
        return created;
      },
      update: async () => ({}),
    },
    igMediaFile: {
      deleteMany: async () => ({ count: 0 }),
      create: async () => ({}),
    },
    bpsPublishJob: {
      findUnique: async () => null,
      create: async () => ({}),
    },
    activityLog: {
      create: async (args: { data: Record<string, unknown> }) => {
        const created = { id: `log_${seq++}`, ...args.data };
        activityLogs.push(created);
        return created;
      },
    },
  } as unknown as typeof prisma;

  const settings = {
    getSetting: async (_key: string, defaultValue = "") => defaultValue,
    getSettingNumber: async (_key: string, defaultValue: number) =>
      defaultValue,
    getSettingBoolean: async (_key: string, defaultValue: boolean) =>
      defaultValue,
  };

  return {
    deps: { db, settings },
    activityLogs,
  };
}

describe("ig-fetcher: pinned post & out-of-order scroll stop condition", () => {
  it("does NOT stop when an old pinned post appears alongside target-month posts", () => {
    const monthStart = parseMonthRange("2026-12").start;

    const result = shouldStopMonthScroll({
      posts: [
        { publishedAt: new Date("2025-01-01T04:00:00.000Z") }, // pinned old post at top
        { publishedAt: new Date("2026-12-18T04:00:00.000Z") },
      ],
      newBatchPosts: [
        { publishedAt: new Date("2026-12-15T04:00:00.000Z") },
      ],
      monthStart,
    });

    assert.equal(result, false);
  });

  it("stops when the new chronological bottom batch is entirely older than monthStart", () => {
    const monthStart = parseMonthRange("2026-12").start;

    const result = shouldStopMonthScroll({
      posts: [
        { publishedAt: new Date("2026-12-18T04:00:00.000Z") },
        { publishedAt: new Date("2026-12-05T04:00:00.000Z") },
      ],
      newBatchPosts: [
        { publishedAt: new Date("2026-11-28T04:00:00.000Z") },
        { publishedAt: new Date("2026-11-25T04:00:00.000Z") },
      ],
      monthStart,
    });

    assert.equal(result, true);
  });

  it("does NOT stop when newBatchPosts is empty", () => {
    const monthStart = parseMonthRange("2026-12").start;

    const result = shouldStopMonthScroll({
      posts: [{ publishedAt: new Date("2025-01-01T04:00:00.000Z") }],
      newBatchPosts: [],
      monthStart,
    });

    assert.equal(result, false);
  });
});

describe("ig-fetcher: extractPostsFromIgPayload & mergePosts with missing taken_at", () => {
  it("does NOT default publishedAt to today when taken_at and taken_at_timestamp are missing", () => {
    const payload = {
      data: {
        xdt_api__v1__feed__user_timeline_graphql_connection: {
          edges: [
            {
              node: {
                id: "999888777",
                code: "UNDATED123",
                media_type: 1,
                image_versions2: {
                  candidates: [
                    {
                      url: "https://scontent.cdninstagram.com/v/t51.29350-15/full.jpg",
                      width: 1080,
                      height: 1350,
                    },
                  ],
                },
                caption: { text: "Post without timestamp" },
              },
            },
          ],
        },
      },
    };

    const extracted = extractPostsFromIgPayload(payload, true);
    if (extracted.length > 0) {
      const diffMs = Math.abs(Date.now() - extracted[0].publishedAt.getTime());
      assert.ok(
        diffMs > 24 * 60 * 60 * 1000,
        `Expected undated node not to default to today's date, got ${extracted[0].publishedAt.toISOString()}`
      );
    } else {
      assert.equal(extracted.length, 0);
    }
  });

  it("mergePosts replaces an undated/cropped post when a later payload provides valid taken_at and uncropped URLs", () => {
    const target: IgFetchedPost[] = [
      {
        igPostId: "12345",
        shortcode: "MERGE01",
        permalink: "https://www.instagram.com/p/MERGE01/",
        captionRaw: "Partial",
        mediaType: "IMAGE",
        mediaUrls: ["https://scontent.cdninstagram.com/v/s640x640/cropped.jpg"],
        publishedAt: new Date(0),
      },
    ];

    const incoming: IgFetchedPost[] = [
      {
        igPostId: "12345",
        shortcode: "MERGE01",
        permalink: "https://www.instagram.com/p/MERGE01/",
        captionRaw: "Full caption",
        mediaType: "CAROUSEL",
        mediaUrls: [
          "https://scontent.cdninstagram.com/v/t51.29350-15/full_1080_1.jpg",
          "https://scontent.cdninstagram.com/v/t51.29350-15/full_1080_2.jpg",
        ],
        publishedAt: new Date("2026-12-10T02:00:00.000Z"),
      },
    ];

    mergePosts(target, incoming);

    assert.equal(target.length, 1);
    assert.equal(target[0].publishedAt.toISOString(), "2026-12-10T02:00:00.000Z");
    assert.equal(target[0].mediaType, "CAROUSEL");
    assert.equal(target[0].mediaUrls.length, 2);
    assert.deepEqual(target[0].mediaUrls, [
      "https://scontent.cdninstagram.com/v/t51.29350-15/full_1080_1.jpg",
      "https://scontent.cdninstagram.com/v/t51.29350-15/full_1080_2.jpg",
    ]);
  });
});

describe("ig-fetcher: detectIgLoginWall", () => {
  it("returns true for /accounts/login/ URLs", () => {
    assert.equal(
      detectIgLoginWall({
        url: "https://www.instagram.com/accounts/login/?next=%2Fbps_sitaro%2F",
      }),
      true
    );
  });

  it("returns true when login form or modal prompt is detected", () => {
    assert.equal(
      detectIgLoginWall({
        url: "https://www.instagram.com/bps_sitaro/",
        hasLoginForm: true,
      }),
      true
    );
    assert.equal(
      detectIgLoginWall({
        url: "https://www.instagram.com/bps_sitaro/",
        bodyText: "Log in to continue watching or viewing posts on Instagram",
        hasLoginForm: false,
      }),
      true
    );
  });

  it("returns false for normal profile pages", () => {
    assert.equal(
      detectIgLoginWall({
        url: "https://www.instagram.com/bps_sitaro/",
        bodyText: "BPS Kabupaten Kepulauan Sitaro • 120 posts",
        hasLoginForm: false,
      }),
      false
    );
  });
});

describe("month-filter: WITA (UTC+8) month boundaries", () => {
  it("parseMonthRange returns exact WITA (UTC+8) start and end of month in UTC", () => {
    const range = parseMonthRange("2026-12");
    assert.equal(range.month, "2026-12");
    assert.equal(range.start.toISOString(), "2026-11-30T16:00:00.000Z");
    assert.equal(range.end.toISOString(), "2026-12-31T15:59:59.999Z");
  });

  it("isDateInMonth evaluates boundaries in WITA (UTC+8)", () => {
    // 2026-12-01 01:00 WITA
    assert.equal(
      isDateInMonth(new Date("2026-11-30T17:00:00.000Z"), "2026-12"),
      true
    );
    // 2027-01-01 01:00 WITA
    assert.equal(
      isDateInMonth(new Date("2026-12-31T17:00:00.000Z"), "2026-12"),
      false
    );
  });

  it("formatWitaDateKey formats date in WITA (UTC+8) as YYYYMMDD", () => {
    // 2026-11-30T17:00:00.000Z == 2026-12-01 01:00:00 WITA
    assert.equal(
      formatWitaDateKey(new Date("2026-11-30T17:00:00.000Z")),
      "20261201"
    );
  });
});

describe("IgSyncService: background sync & diagnostics", () => {
  it("records diagnostic metadata in ActivityLog and explains when 0 posts match the target month", async () => {
    const { deps, activityLogs } = setupFakeSyncDeps();
    const adapter: IIgFetcherAdapter = {
      name: "FAKE_ADAPTER",
      fetchRecentPosts: async () => [
        {
          igPostId: "other_month_1",
          shortcode: "NOV01",
          permalink: "https://www.instagram.com/p/NOV01/",
          captionRaw: "Post from November",
          mediaType: "IMAGE",
          mediaCount: 1,
          mediaUrls: ["https://example.com/nov.jpg"],
          publishedAt: new Date("2026-11-20T04:00:00.000Z"),
        },
      ],
    };

    const service = new IgSyncService(adapter, deps);
    const summary = await service.syncNow({ mode: "month", month: "2026-12" });

    assert.equal(summary.discoveredCount, 0);
    assert.equal(summary.downloadedCount, 0);
    assert.ok(activityLogs.length >= 1);

    const log = activityLogs[0];
    assert.equal(log.action, "SYNC_INSTAGRAM");
    const metadata = JSON.parse(String(log.metadataJson)) as Record<
      string,
      unknown
    >;
    assert.equal(metadata.mode, "month");
    assert.equal(metadata.month, "2026-12");
    assert.equal(metadata.discoveredCount, 0);
    assert.equal(metadata.downloadedCount, 0);
    assert.equal(metadata.skippedCount, 0);
    assert.equal(metadata.failedCount, 0);
    assert.match(String(summary.message), /0|tidak ada|cocok/i);
  });

  it("surfaces clear login wall error in ActivityLog and summary when adapter reports NEEDS_LOGIN_COOKIE", async () => {
    const { deps, activityLogs } = setupFakeSyncDeps();
    const adapter: IIgFetcherAdapter = {
      name: "FAKE_LOGIN_WALL_ADAPTER",
      fetchRecentPosts: async () => {
        throw new Error(
          "NEEDS_LOGIN_COOKIE: Instagram menampilkan login wall. Perbarui ig_session_cookie di Settings."
        );
      },
    };

    const service = new IgSyncService(adapter, deps);
    const summary = await service.syncNow({ mode: "month", month: "2026-12" });

    assert.equal(summary.failedCount, 1);
    assert.match(summary.message, /NEEDS_LOGIN_COOKIE|login/i);
    assert.equal(activityLogs.length, 1);
    assert.equal(activityLogs[0].status, "FAILED");
    assert.match(String(activityLogs[0].message), /NEEDS_LOGIN_COOKIE|login/i);
  });

  it("startSyncInBackground returns immediately with started: true", async () => {
    const { deps } = setupFakeSyncDeps();
    let resolveFetch: (posts: IgFetchedPost[]) => void = () => {};

    const adapter: IIgFetcherAdapter = {
      name: "FAKE_ASYNC_ADAPTER",
      fetchRecentPosts: () =>
        new Promise<IgFetchedPost[]>((resolve) => {
          resolveFetch = resolve;
        }),
    };

    const service = new IgSyncService(adapter, deps);
    const startResult = await service.startSyncInBackground({
      mode: "month",
      month: "2026-12",
    });

    assert.equal(startResult.started, true);
    assert.equal(startResult.alreadyRunning, false);

    // Clean up background promise
    resolveFetch([]);
    await new Promise((r) => setTimeout(r, 20));
  });
});
