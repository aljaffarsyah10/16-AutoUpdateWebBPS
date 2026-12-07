import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  BulkDeleteRequestSchema,
  bulkDeletePosts,
  type BulkDeleteServiceDeps,
} from "@/lib/services/bulk-delete.service";

interface FakePostRecord {
  id: string;
  igPostId: string;
  shortcode: string;
  publishedAt: Date;
  mediaFiles: Array<{ id: string; filePath: string }>;
  publishJob: { id: string; uploadStatus: string } | null;
}

function createFakeBulkDeleteDb(initialPosts: FakePostRecord[]) {
  let posts = initialPosts.map((p) => ({
    ...p,
    mediaFiles: p.mediaFiles.map((m) => ({ ...m })),
    publishJob: p.publishJob ? { ...p.publishJob } : null,
  }));
  const activityLogs: Array<Record<string, unknown>> = [];

  const db = {
    igPost: {
      findMany: async (args?: {
        where?: {
          id?: { in?: string[] };
          publishedAt?: { gte?: Date; lte?: Date };
        };
      }) => {
        return posts
          .filter((post) => {
            if (args?.where?.id?.in) {
              if (!args.where.id.in.includes(post.id)) return false;
            }
            if (args?.where?.publishedAt) {
              const ts = post.publishedAt.getTime();
              if (
                args.where.publishedAt.gte &&
                ts < args.where.publishedAt.gte.getTime()
              ) {
                return false;
              }
              if (
                args.where.publishedAt.lte &&
                ts > args.where.publishedAt.lte.getTime()
              ) {
                return false;
              }
            }
            return true;
          })
          .map((p) => ({ ...p }));
      },
      deleteMany: async (args?: { where?: { id?: { in?: string[] } } }) => {
        const idsToDelete = args?.where?.id?.in;
        if (!idsToDelete) {
          const count = posts.length;
          posts = [];
          return { count };
        }
        const before = posts.length;
        posts = posts.filter((p) => !idsToDelete.includes(p.id));
        return { count: before - posts.length };
      },
    },
    activityLog: {
      create: async (args: { data: Record<string, unknown> }) => {
        const entry = {
          id: `log-${activityLogs.length + 1}`,
          createdAt: new Date(),
          ...args.data,
        };
        activityLogs.push(entry);
        return entry;
      },
    },
  };

  return {
    db: db as unknown as NonNullable<BulkDeleteServiceDeps["db"]>,
    getPosts: () => posts,
    getActivityLogs: () => activityLogs,
  };
}

describe("BulkDeleteRequestSchema validation", () => {
  it("accepts valid selected, month, and all payloads", () => {
    const selected = BulkDeleteRequestSchema.safeParse({
      mode: "selected",
      ids: ["post-1", "post-2"],
    });
    assert.equal(selected.success, true);

    const month = BulkDeleteRequestSchema.safeParse({
      mode: "month",
      month: "2026-11",
      confirmPublished: true,
    });
    assert.equal(month.success, true);

    const all = BulkDeleteRequestSchema.safeParse({
      mode: "all",
    });
    assert.equal(all.success, true);
  });

  it("rejects mode=selected without non-empty ids", () => {
    const missingIds = BulkDeleteRequestSchema.safeParse({
      mode: "selected",
    });
    assert.equal(missingIds.success, false);

    const emptyIds = BulkDeleteRequestSchema.safeParse({
      mode: "selected",
      ids: [],
    });
    assert.equal(emptyIds.success, false);
  });

  it("rejects mode=month without valid YYYY-MM format", () => {
    const missingMonth = BulkDeleteRequestSchema.safeParse({
      mode: "month",
    });
    assert.equal(missingMonth.success, false);

    const invalidMonth = BulkDeleteRequestSchema.safeParse({
      mode: "month",
      month: "2026-13",
    });
    assert.equal(invalidMonth.success, false);

    const badFormat = BulkDeleteRequestSchema.safeParse({
      mode: "month",
      month: "11-2026",
    });
    assert.equal(badFormat.success, false);
  });

  it("rejects unsupported mode", () => {
    const badMode = BulkDeleteRequestSchema.safeParse({
      mode: "recent",
    });
    assert.equal(badMode.success, false);
  });
});

describe("bulkDeletePosts service", () => {
  let tempRoot: string;
  let originalStorageRoot: string | undefined;

  beforeEach(async () => {
    originalStorageRoot = process.env.STORAGE_ROOT;
    tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "bps-bulk-delete-"));
    process.env.STORAGE_ROOT = tempRoot;
  });

  afterEach(async () => {
    if (originalStorageRoot === undefined) {
      delete process.env.STORAGE_ROOT;
    } else {
      process.env.STORAGE_ROOT = originalStorageRoot;
    }
    await fs.rm(tempRoot, { recursive: true, force: true });
  });

  async function writeDummyJpg(relPath: string): Promise<string> {
    const absPath = path.join(tempRoot, relPath);
    await fs.mkdir(path.dirname(absPath), { recursive: true });
    await fs.writeFile(absPath, Buffer.from("dummy-jpg-bytes"));
    return absPath;
  }

  it("deletes physical .jpg files in storage/downloads and succeeds even when some files are missing (ENOENT)", async () => {
    const existingRel1 = path.join("downloads", "2026-11", "20261101_AAA_01.jpg");
    const existingRel2 = path.join("downloads", "2026-11", "20261101_AAA_02.jpg");
    const missingRel = path.join("downloads", "2026-11", "20261102_BBB_01.jpg");

    const abs1 = await writeDummyJpg(existingRel1);
    const abs2 = await writeDummyJpg(existingRel2);

    const fake = createFakeBulkDeleteDb([
      {
        id: "post-1",
        igPostId: "ig-1",
        shortcode: "AAA",
        publishedAt: new Date("2026-11-01T10:00:00.000Z"),
        mediaFiles: [
          { id: "mf-1", filePath: existingRel1 },
          { id: "mf-2", filePath: existingRel2 },
        ],
        publishJob: { id: "job-1", uploadStatus: "READY_FOR_REVIEW" },
      },
      {
        id: "post-2",
        igPostId: "ig-2",
        shortcode: "BBB",
        publishedAt: new Date("2026-11-02T10:00:00.000Z"),
        mediaFiles: [{ id: "mf-3", filePath: missingRel }],
        publishJob: null,
      },
      {
        id: "post-3",
        igPostId: "ig-3",
        shortcode: "CCC",
        publishedAt: new Date("2026-10-15T10:00:00.000Z"),
        mediaFiles: [],
        publishJob: null,
      },
    ]);

    const result = await bulkDeletePosts(
      { mode: "selected", ids: ["post-1", "post-2"] },
      { db: fake.db }
    );

    assert.equal(result.ok, true);
    if (!result.ok) return;

    assert.deepEqual(result.data, {
      deletedPosts: 2,
      deletedFiles: 2,
      missingFiles: 1,
    });

    await assert.rejects(fs.stat(abs1), { code: "ENOENT" });
    await assert.rejects(fs.stat(abs2), { code: "ENOENT" });

    assert.equal(fake.getPosts().length, 1);
    assert.equal(fake.getPosts()[0]?.id, "post-3");

    const logs = fake.getActivityLogs();
    assert.equal(logs.length, 1);
    assert.equal(logs[0]?.action, "BULK_DELETE_IG_POSTS");
    assert.equal(logs[0]?.status, "SUCCESS");
  });

  it("rejects deletion when any matching post has PUBLISHED status unless confirmPublished=true", async () => {
    const publishedRel = path.join("downloads", "2026-11", "20261105_PUB_01.jpg");
    const absPublished = await writeDummyJpg(publishedRel);

    const fake = createFakeBulkDeleteDb([
      {
        id: "post-pub",
        igPostId: "ig-pub",
        shortcode: "PUB",
        publishedAt: new Date("2026-11-05T10:00:00.000Z"),
        mediaFiles: [{ id: "mf-pub", filePath: publishedRel }],
        publishJob: { id: "job-pub", uploadStatus: "PUBLISHED" },
      },
      {
        id: "post-draft",
        igPostId: "ig-draft",
        shortcode: "DRF",
        publishedAt: new Date("2026-11-06T10:00:00.000Z"),
        mediaFiles: [],
        publishJob: { id: "job-draft", uploadStatus: "READY_FOR_REVIEW" },
      },
    ]);

    const rejected = await bulkDeletePosts(
      { mode: "all" },
      { db: fake.db }
    );

    assert.equal(rejected.ok, false);
    if (rejected.ok) return;
    assert.equal(rejected.statusCode, 409);
    assert.equal(rejected.code, "PUBLISHED_POSTS_GUARD");
    assert.match(rejected.message, /PUBLISHED/i);
    assert.equal(fake.getPosts().length, 2);

    // File must still exist when guarded
    const stat = await fs.stat(absPublished);
    assert.equal(stat.isFile(), true);

    // Now confirmPublished: true should succeed
    const confirmed = await bulkDeletePosts(
      { mode: "all", confirmPublished: true },
      { db: fake.db }
    );

    assert.equal(confirmed.ok, true);
    if (!confirmed.ok) return;
    assert.deepEqual(confirmed.data, {
      deletedPosts: 2,
      deletedFiles: 1,
      missingFiles: 0,
    });
    assert.equal(fake.getPosts().length, 0);
    await assert.rejects(fs.stat(absPublished), { code: "ENOENT" });
  });

  it("supports mode=month filtering by YYYY-MM", async () => {
    const novRel = path.join("downloads", "2026-11", "20261110_NOV_01.jpg");
    const decRel = path.join("downloads", "2026-12", "20261201_DEC_01.jpg");
    const absNov = await writeDummyJpg(novRel);
    const absDec = await writeDummyJpg(decRel);

    const fake = createFakeBulkDeleteDb([
      {
        id: "post-nov",
        igPostId: "ig-nov",
        shortcode: "NOV",
        publishedAt: new Date("2026-11-10T10:00:00.000Z"),
        mediaFiles: [{ id: "mf-nov", filePath: novRel }],
        publishJob: null,
      },
      {
        id: "post-dec",
        igPostId: "ig-dec",
        shortcode: "DEC",
        publishedAt: new Date("2026-12-01T10:00:00.000Z"),
        mediaFiles: [{ id: "mf-dec", filePath: decRel }],
        publishJob: null,
      },
    ]);

    const result = await bulkDeletePosts(
      { mode: "month", month: "2026-11" },
      { db: fake.db }
    );

    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.deepEqual(result.data, {
      deletedPosts: 1,
      deletedFiles: 1,
      missingFiles: 0,
    });

    await assert.rejects(fs.stat(absNov), { code: "ENOENT" });
    const decStat = await fs.stat(absDec);
    assert.equal(decStat.isFile(), true);
    assert.equal(fake.getPosts().length, 1);
    assert.equal(fake.getPosts()[0]?.id, "post-dec");
  });
});
