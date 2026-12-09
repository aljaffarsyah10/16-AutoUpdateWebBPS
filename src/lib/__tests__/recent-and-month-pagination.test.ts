import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "@/lib/prisma";
import type {
  IgFetchDiagnostics,
  IgFetchedPost,
  IIgFetcherAdapter,
} from "@/lib/adapters/types";
import {
  computeFetchDiagnostics,
  detectIgLoginWall,
  isIgTimelineResponseUrl,
  parseSessionCookies,
  resolveEffectiveFetchLimit,
  settlePendingResponseTasks,
  shouldContinueRecentScroll,
  shouldStopMonthScroll,
  sortPostsNewestFirst,
} from "@/lib/adapters/ig-fetcher";
import { IgSyncService } from "@/lib/services/ig-sync.service";
import {
  getCurrentWitaMonth,
  groupPostsByWitaMonth,
  parseMonthRange,
} from "@/lib/services/month-filter";
import { parsePostsQueryLimit } from "@/app/api/instagram/posts/route";

function setupFakeSyncDeps(options?: {
  fetchLimit?: number;
  sessionCookie?: string;
}) {
  const activityLogs: Array<Record<string, unknown>> = [];
  let seq = 1;

  const db = {
    igPost: {
      findUnique: async () => null,
      upsert: async () => ({ id: `post_${seq++}` }),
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
    getSetting: async (key: string, defaultValue = "") => {
      if (key === "ig_session_cookie") {
        return options?.sessionCookie ?? "";
      }
      return defaultValue;
    },
    getSettingNumber: async (key: string, defaultValue: number) => {
      if (key === "ig_fetch_limit") {
        return options?.fetchLimit ?? defaultValue;
      }
      return defaultValue;
    },
    getSettingBoolean: async (_key: string, defaultValue: boolean) =>
      defaultValue,
  };

  return { deps: { db, settings }, activityLogs };
}

describe("0A.1: recent mode pagination & limit up to 50", () => {
  it("respects ig_fetch_limit up to 50 in recent mode instead of capping at 30", () => {
    assert.equal(resolveEffectiveFetchLimit(50, false), 50);
    assert.equal(resolveEffectiveFetchLimit(35, false), 35);
    assert.equal(resolveEffectiveFetchLimit(10, false), 10);
    assert.equal(resolveEffectiveFetchLimit(120, false), 50);
    assert.equal(resolveEffectiveFetchLimit(10, true), Number.POSITIVE_INFINITY);
  });

  it("continues scrolling in recent mode past initial 10-12 posts until limit 50 is reached", () => {
    assert.equal(
      shouldContinueRecentScroll({
        currentCount: 12,
        limit: 50,
        stagnantScrolls: 0,
        maxStagnantScrolls: 4,
      }),
      true
    );

    assert.equal(
      shouldContinueRecentScroll({
        currentCount: 49,
        limit: 50,
        stagnantScrolls: 2,
        maxStagnantScrolls: 4,
      }),
      true
    );

    assert.equal(
      shouldContinueRecentScroll({
        currentCount: 50,
        limit: 50,
        stagnantScrolls: 0,
        maxStagnantScrolls: 4,
      }),
      false
    );

    assert.equal(
      shouldContinueRecentScroll({
        currentCount: 12,
        limit: 50,
        stagnantScrolls: 4,
        maxStagnantScrolls: 4,
      }),
      false
    );
  });
});

describe("0A.1: async response sync & month stop condition", () => {
  it("waits for all in-flight response parsing tasks before evaluating scroll state", async () => {
    const collected: string[] = [];
    const pending = new Set<Promise<void>>();

    const task1 = new Promise<void>((resolve) => {
      setTimeout(() => {
        collected.push("batch-1");
        resolve();
      }, 20);
    });
    pending.add(task1);
    void task1.finally(() => pending.delete(task1));

    const task2 = new Promise<void>((resolve) => {
      setTimeout(() => {
        collected.push("batch-2");
        resolve();
      }, 35);
    });
    pending.add(task2);
    void task2.finally(() => pending.delete(task2));

    await settlePendingResponseTasks(pending);

    assert.deepEqual(collected.sort(), ["batch-1", "batch-2"]);
    assert.equal(pending.size, 0);
  });

  it("does not stop month scroll if newBatchPosts contains at least one post >= monthStart", () => {
    const monthStart = parseMonthRange("2026-12").start;
    assert.equal(
      shouldStopMonthScroll({
        posts: [
          { publishedAt: new Date("2025-05-01T00:00:00.000Z") },
          { publishedAt: new Date("2025-04-01T00:00:00.000Z") },
          { publishedAt: new Date("2025-03-01T00:00:00.000Z") },
          { publishedAt: new Date("2025-02-01T00:00:00.000Z") },
          { publishedAt: new Date("2026-12-10T04:00:00.000Z") },
        ],
        newBatchPosts: [
          { publishedAt: new Date("2026-12-03T04:00:00.000Z") },
          { publishedAt: new Date("2026-11-29T04:00:00.000Z") },
        ],
        monthStart,
      }),
      false
    );
  });

  it("preserves stopReason, hasSessionCookie, and scrollIterations in diagnostics", () => {
    const diag: IgFetchDiagnostics = computeFetchDiagnostics(
      [{ publishedAt: new Date("2026-12-05T04:00:00.000Z") }],
      {
        stopReason: "STAGNANT_SCROLL",
        hasSessionCookie: false,
        scrollIterations: 4,
      }
    );

    assert.equal(diag.totalInterceptedCount, 1);
    assert.equal(diag.stopReason, "STAGNANT_SCROLL");
    assert.equal(diag.hasSessionCookie, false);
    assert.equal(diag.scrollIterations, 4);
  });

  it("logs stopReason and missing session cookie hint when 0 posts match target month", async () => {
    const { deps, activityLogs } = setupFakeSyncDeps({
      fetchLimit: 50,
      sessionCookie: "",
    });

    const adapter: IIgFetcherAdapter = {
      name: "FAKE_IG",
      fetchRecentPosts: async (opts) => {
        const posts: IgFetchedPost[] = Array.from({ length: 12 }, (_, idx) => ({
          igPostId: `ig_${idx}`,
          shortcode: `SC${idx}`,
          permalink: `https://www.instagram.com/p/SC${idx}/`,
          captionRaw: "Kegiatan BPS",
          mediaType: "IMAGE",
          publishedAt: new Date("2026-12-05T04:00:00.000Z"),
          mediaUrls: [`https://cdn.example.com/${idx}.jpg`],
        }));

        opts.onDiagnostics?.(
          computeFetchDiagnostics(posts, {
            stopReason: "STAGNANT_SCROLL",
            hasSessionCookie: Boolean(opts.sessionCookie),
            scrollIterations: 4,
          })
        );
        return posts;
      },
    };

    const service = new IgSyncService(adapter, deps);
    const summary = await service.syncNow({ mode: "month", month: "2026-11" });

    assert.equal(summary.discoveredCount, 0);
    assert.match(summary.message, /STAGNANT_SCROLL/);
    assert.match(summary.message, /ig_session_cookie/);
    assert.equal(activityLogs.length, 1);
    assert.equal(activityLogs[0].status, "FAILED");
    const detail = JSON.parse(String(activityLogs[0].metadataJson));
    assert.equal(detail.stopReason, "STAGNANT_SCROLL");
    assert.equal(detail.hasSessionCookie, false);
  });
});

describe("0A.1: /api/instagram/posts limit > 50 & WITA month helper", () => {
  it("supports limit up to 200 for displaying 50 recent or full-month posts", () => {
    assert.equal(parsePostsQueryLimit(null), 100);
    assert.equal(parsePostsQueryLimit("50"), 50);
    assert.equal(parsePostsQueryLimit("150"), 150);
    assert.equal(parsePostsQueryLimit("200"), 200);
    assert.equal(parsePostsQueryLimit("500"), 200);
  });

  it("computes current YYYY-MM in WITA (UTC+8) rather than UTC", () => {
    // 2026-11-30 16:30 UTC is 2026-12-01 00:30 WITA -> should be 2026-12
    const witaDec1 = new Date("2026-11-30T16:30:00.000Z");
    assert.equal(getCurrentWitaMonth(witaDec1), "2026-12");
  });
});

describe("0B.1: /api/graphql interception, non-blocking overlay & chronological sort", () => {
  it("matches web_profile_info, graphql/query, /api/graphql, and /api/v1/ URLs", () => {
    assert.equal(
      isIgTimelineResponseUrl(
        "https://www.instagram.com/api/v1/users/web_profile_info/?username=bps_sitaro"
      ),
      true
    );
    assert.equal(
      isIgTimelineResponseUrl("https://www.instagram.com/graphql/query"),
      true
    );
    assert.equal(
      isIgTimelineResponseUrl("https://www.instagram.com/api/graphql"),
      true
    );
    assert.equal(
      isIgTimelineResponseUrl(
        "https://www.instagram.com/api/v1/feed/user/12345/"
      ),
      true
    );
    assert.equal(
      isIgTimelineResponseUrl("https://www.instagram.com/static/bundles/app.js"),
      false
    );
  });

  it("does not trigger login wall for banner text when profile posts are visible and no login form exists", () => {
    assert.equal(
      detectIgLoginWall({
        url: "https://www.instagram.com/bps_sitaro/",
        bodyText: "Log in to Instagram to see more photos and videos.",
        hasLoginForm: false,
        hasVisiblePosts: true,
      }),
      false
    );

    assert.equal(
      detectIgLoginWall({
        url: "https://www.instagram.com/accounts/login/",
        hasLoginForm: true,
        hasVisiblePosts: false,
      }),
      true
    );
  });

  it("sorts intercepted posts newest-first before slicing to limit", () => {
    const sorted = sortPostsNewestFirst([
      { shortcode: "OLD", publishedAt: new Date("2026-10-01T00:00:00Z") },
      { shortcode: "NEW", publishedAt: new Date("2026-12-05T00:00:00Z") },
      { shortcode: "MID", publishedAt: new Date("2026-11-15T00:00:00Z") },
    ]);

    assert.deepEqual(
      sorted.map((p) => p.shortcode),
      ["NEW", "MID", "OLD"]
    );
  });

  it("parses raw sessionid value without key= prefix as Instagram sessionid cookie", () => {
    const rawOnly = parseSessionCookies("12345%3Aabc%3A1%3Axyz");
    assert.equal(rawOnly.length, 1);
    assert.equal(rawOnly[0].name, "sessionid");
    assert.equal(rawOnly[0].value, "12345%3Aabc%3A1%3Axyz");
    assert.equal(rawOnly[0].domain, ".instagram.com");

    const headerStyle = parseSessionCookies("sessionid=abc; csrftoken=def");
    assert.equal(headerStyle.length, 2);
    assert.equal(headerStyle[0].name, "sessionid");
    assert.equal(headerStyle[1].name, "csrftoken");
  });

  it("groups posts by WITA month descending (Desember above November)", () => {
    const groups = groupPostsByWitaMonth([
      { id: "nov", publishedAt: "2026-11-20T05:00:00.000Z" },
      { id: "dec1", publishedAt: "2026-12-07T03:00:00.000Z" },
      { id: "dec2", publishedAt: "2026-11-30T16:30:00.000Z" }, // 2026-12-01 00:30 WITA
      { id: "oct", publishedAt: "2026-10-15T04:00:00.000Z" },
    ]);

    assert.deepEqual(
      groups.map((g) => ({
        monthKey: g.monthKey,
        label: g.label,
        ids: g.posts.map((p) => p.id),
      })),
      [
        { monthKey: "2026-12", label: "Desember 2026", ids: ["dec1", "dec2"] },
        { monthKey: "2026-11", label: "November 2026", ids: ["nov"] },
        { monthKey: "2026-10", label: "Oktober 2026", ids: ["oct"] },
      ]
    );
  });
});
