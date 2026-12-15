import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "@/lib/prisma";
import {
  backfillMissingJobNewsDates,
  resetJobToReadyForReview,
} from "@/lib/services/bps-extension-sync.service";
import { translateIdToEn } from "@/lib/services/translator.service";

describe("todo-tahap2 sec 9.4: newsDate backfill, reset status & SystemSetting translator keys", () => {
  it("backfills null newsDate on BpsPublishJob from igPost.publishedAt", async () => {
    const updated: Array<{ id: string; newsDate: Date }> = [];
    const pubDate = new Date("2026-12-10T06:00:00.000Z");

    const fakeDb = {
      bpsPublishJob: {
        findMany: async () => [
          {
            id: "job_null_date",
            newsDate: null,
            igPost: { publishedAt: pubDate },
          },
        ],
        update: async (args: {
          where: { id: string };
          data: { newsDate: Date };
        }) => {
          updated.push({ id: args.where.id, newsDate: args.data.newsDate });
          return {};
        },
      },
    } as unknown as typeof prisma;

    const count = await backfillMissingJobNewsDates(fakeDb);
    assert.equal(count, 1);
    assert.equal(updated.length, 1);
    assert.equal(updated[0].id, "job_null_date");
    assert.equal(updated[0].newsDate.toISOString(), pubDate.toISOString());
  });

  it("resets PUBLISHED or SKIPPED job back to READY_FOR_REVIEW", async () => {
    const updates: Array<Record<string, unknown>> = [];
    const logs: Array<Record<string, unknown>> = [];

    const fakeDb = {
      bpsPublishJob: {
        findUnique: async ({ where }: { where: { id: string } }) =>
          where.id === "job_pub"
            ? { id: "job_pub", uploadStatus: "PUBLISHED" }
            : null,
        update: async (args: {
          where: { id: string };
          data: Record<string, unknown>;
        }) => {
          updates.push({ id: args.where.id, ...args.data });
          return { id: args.where.id, ...args.data };
        },
      },
      activityLog: {
        create: async (args: { data: Record<string, unknown> }) => {
          logs.push(args.data);
          return {};
        },
      },
    } as unknown as typeof prisma;

    const missing = await resetJobToReadyForReview("unknown_id", fakeDb);
    assert.equal(missing.status, 404);

    const okRes = await resetJobToReadyForReview("job_pub", fakeDb);
    assert.equal(okRes.status, 200);
    assert.equal(updates[0].uploadStatus, "READY_FOR_REVIEW");
    assert.equal(logs[0].action, "RESET_TO_REVIEW");
  });

  it("reads gemini_api_key from SystemSetting when env var is absent", async () => {
    const res = await translateIdToEn(
      {
        title: "Rilis Inflasi Sitaro",
        content: "BPS merilis data inflasi Desember 2026.",
      },
      {
        env: { NODE_ENV: "test" },
        getSettingFn: async (key) =>
          key === "gemini_api_key" ? "db-gemini-key" : "",
        fetchFn: async (url) => {
          assert.match(String(url), /key=db-gemini-key/);
          return new Response(
            JSON.stringify({
              candidates: [
                {
                  content: {
                    parts: [
                      {
                        text: JSON.stringify({
                          titleEn: "Sitaro Inflation Release",
                          contentEn: "BPS released December 2026 inflation data.",
                        }),
                      },
                    ],
                  },
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        },
      }
    );

    assert.equal(res.ok, true);
    assert.equal(res.provider, "gemini");
    assert.equal(res.titleEn, "Sitaro Inflation Release");
  });
});
