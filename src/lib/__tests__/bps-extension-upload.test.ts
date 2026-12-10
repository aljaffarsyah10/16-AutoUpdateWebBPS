import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { prisma } from "@/lib/prisma";
import { isDateAfterWitaCutoff } from "@/lib/services/month-filter";
import {
  getExtensionUploadQueue,
  handleExtensionUploadResult,
  readExtensionMediaBuffer,
} from "@/lib/services/bps-extension-sync.service";

const tempDirs: string[] = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  }
});

describe("todo-tahap2 sec 7.4: WITA cutoff date filter (> latestDate)", () => {
  it("keeps only posts strictly after latestDate in WITA (UTC+8)", () => {
    assert.equal(
      isDateAfterWitaCutoff(new Date("2026-11-30T15:59:00.000Z"), "2026-12-01"),
      false
    );
    // 2026-11-30T16:30Z is 2026-12-01 00:30 WITA -> equal to cutoff, not strictly after
    assert.equal(
      isDateAfterWitaCutoff(new Date("2026-11-30T16:30:00.000Z"), "2026-12-01"),
      false
    );
    // 2026-12-01T16:05Z is 2026-12-02 00:05 WITA -> strictly after 2026-12-01
    assert.equal(
      isDateAfterWitaCutoff(new Date("2026-12-01T16:05:00.000Z"), "2026-12-01"),
      true
    );
    assert.equal(
      isDateAfterWitaCutoff(new Date("2026-12-01T00:00:00.000Z"), null),
      true
    );
  });
});

describe("todo-tahap2 sec 7.4: extension-queue, extension-media, and extension-upload-result", () => {
  it("filters queue after latestDate, auto-translates missing EN, and rejects invalid token", async () => {
    const updatedJobs: Array<Record<string, unknown>> = [];
    const fakeDb = {
      bpsPublishJob: {
        findMany: async () => [
          {
            id: "job_old",
            igPostId: "ig_old",
            category: "Berita",
            editedTitle: "Berita Lama",
            editedContent: "Isi lama",
            editedTitleEn: "Old News",
            editedContentEn: "Old content",
            tags: "bps",
            newsDate: new Date("2026-12-01T04:00:00.000Z"),
            uploadStatus: "READY_FOR_REVIEW",
            igPost: {
              shortcode: "OLD1",
              publishedAt: new Date("2026-12-01T04:00:00.000Z"),
              mediaFiles: [
                {
                  id: "mf_old",
                  fileName: "old.jpg",
                  filePath: "downloads/2026-12/old.jpg",
                  isPrimary: true,
                },
              ],
            },
          },
          {
            id: "job_new",
            igPostId: "ig_new",
            category: "Siaran Pers",
            editedTitle: "Rilis Inflasi Sitaro",
            editedContent: "BPS merilis data inflasi Desember.",
            editedTitleEn: null,
            editedContentEn: null,
            tags: "bps, sitaro",
            newsDate: new Date("2026-12-08T04:00:00.000Z"),
            uploadStatus: "QUEUED_FOR_UPLOAD",
            igPost: {
              shortcode: "NEW1",
              publishedAt: new Date("2026-12-08T04:00:00.000Z"),
              mediaFiles: [
                {
                  id: "mf_new",
                  fileName: "new.jpg",
                  filePath: "downloads/2026-12/new.jpg",
                  isPrimary: true,
                },
              ],
            },
          },
        ],
        update: async (args: { where: { id: string }; data: Record<string, unknown> }) => {
          updatedJobs.push({ id: args.where.id, ...args.data });
          return {};
        },
      },
    } as unknown as typeof prisma;

    const unauth = await getExtensionUploadQueue(
      { providedToken: "wrong" },
      { expectedToken: "secret-token", db: fakeDb }
    );
    assert.equal(unauth.status, 401);

    const okRes = await getExtensionUploadQueue(
      { providedToken: "secret-token" },
      {
        expectedToken: "secret-token",
        db: fakeDb,
        snapshot: {
          sourceUrl: "https://web-be.apps.bps.go.id/berita",
          latestDate: "2026-12-01",
          items: [],
          syncedAt: "2026-12-10T00:00:00.000Z",
          syncedBy: "EXTENSION",
        },
        translateFn: async () => ({
          ok: true,
          titleEn: "Sitaro Inflation Release",
          contentEn: "BPS released December inflation data.",
        }),
      }
    );

    assert.equal(okRes.status, 200);
    if (okRes.status === 200) {
      assert.equal(okRes.cutoffDate, "2026-12-01");
      assert.equal(okRes.items.length, 1);
      assert.equal(okRes.items[0].jobId, "job_new");
      assert.equal(okRes.items[0].newsDate, "2026-12-08");
      assert.equal(okRes.items[0].titleEn, "Sitaro Inflation Release");
      assert.equal(okRes.items[0].primaryMediaFileId, "mf_new");
      assert.equal(updatedJobs.length, 1);
    }
  });

  it("serves extension media <= 149 KB from disk and rejects invalid token", async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "bps-ext-media-"));
    tempDirs.push(tmpDir);
    const imgPath = path.join(tmpDir, "sample.jpg");

    const largeBuffer = await sharp({
      create: {
        width: 1400,
        height: 1400,
        channels: 3,
        background: { r: 20, g: 90, b: 150 },
      },
    })
      .jpeg({ quality: 95 })
      .toBuffer();
    await fs.writeFile(imgPath, largeBuffer);

    const fakeDb = {
      igMediaFile: {
        findUnique: async ({ where }: { where: { id: string } }) =>
          where.id === "mf_1"
            ? {
                id: "mf_1",
                fileName: "sample.jpg",
                filePath: "downloads/2026-12/sample.jpg",
              }
            : null,
      },
    } as unknown as typeof prisma;

    const unauth = await readExtensionMediaBuffer(
      { providedToken: "bad", mediaFileId: "mf_1" },
      { expectedToken: "secret-token", db: fakeDb }
    );
    assert.equal(unauth.status, 401);

    const missing = await readExtensionMediaBuffer(
      { providedToken: "secret-token", mediaFileId: "mf_missing" },
      { expectedToken: "secret-token", db: fakeDb }
    );
    assert.equal(missing.status, 404);

    const okMedia = await readExtensionMediaBuffer(
      { providedToken: "secret-token", mediaFileId: "mf_1" },
      {
        expectedToken: "secret-token",
        db: fakeDb,
        resolvePathFn: () => imgPath,
      }
    );
    assert.equal(okMedia.status, 200);
    if (okMedia.status === 200) {
      assert.equal(okMedia.fileName, "sample.jpg");
      assert.ok(okMedia.buffer.byteLength <= 149 * 1024);
    }
  });

  it("records PUBLISHED / FAILED_UPLOAD result from extension into BpsPublishJob and ActivityLog", async () => {
    const updates: Array<Record<string, unknown>> = [];
    const logs: Array<Record<string, unknown>> = [];

    const fakeDb = {
      bpsPublishJob: {
        findUnique: async ({ where }: { where: { id: string } }) =>
          where.id === "job_1" ? { id: "job_1" } : null,
        update: async (args: { where: { id: string }; data: Record<string, unknown> }) => {
          updates.push({ id: args.where.id, ...args.data });
          return { id: args.where.id, ...args.data };
        },
      },
      activityLog: {
        create: async (args: { data: Record<string, unknown> }) => {
          logs.push(args.data);
          return { id: "log_1", ...args.data };
        },
      },
    } as unknown as typeof prisma;

    const okRes = await handleExtensionUploadResult(
      {
        providedToken: "secret-token",
        body: {
          jobId: "job_1",
          status: "PUBLISHED",
          bpsPublishedUrl: "https://web-be.apps.bps.go.id/berita",
        },
      },
      { expectedToken: "secret-token", db: fakeDb }
    );

    assert.equal(okRes.status, 200);
    assert.equal(updates.length, 1);
    assert.equal(updates[0].uploadStatus, "PUBLISHED");
    assert.equal(logs.length, 1);
    assert.equal(logs[0].action, "UPLOAD_BPS_EXTENSION");
  });
});
