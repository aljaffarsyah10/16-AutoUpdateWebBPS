import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { IBpsUploadAdapter } from "../adapters/types";
import { BpsQueueService } from "../services/bps-queue.service";
import { inferBpsCategory } from "../services/caption-parser";

describe("Stage 2 inferBpsCategory", () => {
  it("detects Siaran Pers, Sensus dan Survey, and falls back to Statistik Lain", () => {
    assert.equal(
      inferBpsCategory("Berita Resmi Statistik: Inflasi Kabupaten Sitaro"),
      "Siaran Pers"
    );
    assert.equal(
      inferBpsCategory("Pelaksanaan Survei Sosial Ekonomi Nasional (Susenas)"),
      "Sensus dan Survey"
    );
    assert.equal(
      inferBpsCategory("Upacara Hari Statistik Nasional di Siau", "Berita"),
      "Statistik Lain"
    );
  });
});

describe("Stage 2 BpsQueueService bulk upload, upload-now, cancel & rate-limit", () => {
  it("prepareBulkUpload runs pre-flight check, auto-translates missing EN, and normalizes category", async () => {
    const updates: Array<{ id: string; data: Record<string, unknown> }> = [];

    const mockJobs = [
      {
        id: "job-valid-1",
        editedTitle: "Rilis Inflasi",
        editedContent: "Inflasi Sitaro terkendali.",
        editedTitleEn: null,
        editedContentEn: null,
        category: "Berita",
        uploadStatus: "READY_FOR_REVIEW",
        igPost: {
          publishedAt: new Date("2026-12-08T00:00:00Z"),
          mediaFiles: [
            {
              id: "m1",
              fileName: "ok.jpg",
              filePath: "downloads/2026-12/ok.jpg",
              isPrimary: true,
              slideIndex: 1,
            },
          ],
        },
      },
      {
        id: "job-missing-file",
        editedTitle: "File Hilang",
        editedContent: "Konten tanpa file di disk.",
        editedTitleEn: "Missing File",
        editedContentEn: "Missing file content.",
        category: "Siaran Pers",
        uploadStatus: "READY_FOR_REVIEW",
        igPost: {
          publishedAt: new Date("2026-12-08T00:00:00Z"),
          mediaFiles: [
            {
              id: "m2",
              fileName: "missing.jpg",
              filePath: "downloads/2026-12/missing.jpg",
              isPrimary: true,
              slideIndex: 1,
            },
          ],
        },
      },
    ];

    const fakeDb = {
      bpsPublishJob: {
        findMany: async () => mockJobs,
        findFirst: async () => null,
        update: async (args: { where: { id: string }; data: Record<string, unknown> }) => {
          updates.push({ id: args.where.id, data: args.data });
          return {};
        },
      },
    };

    const service = new BpsQueueService({
      db: fakeDb as never,
      interJobDelayMs: 0,
      checkFileExistsFn: async (absPath) => absPath.endsWith("ok.jpg"),
      translateFn: async () => ({
        ok: true,
        titleEn: "Inflation Release",
        contentEn: "Sitaro inflation is under control.",
        provider: "gtx",
      }),
    });

    const summary = await service.prepareBulkUpload({
      mode: "all_ready",
      autoTranslateMissing: true,
      approvedById: "user-1",
    });

    assert.equal(summary.ok, true);
    assert.equal(summary.queuedCount, 1);
    assert.equal(summary.translatedCount, 1);
    assert.equal(summary.skippedIssues.length, 1);
    assert.equal(summary.skippedIssues[0]?.jobId, "job-missing-file");

    assert.equal(updates.length, 1);
    assert.equal(updates[0]?.id, "job-valid-1");
    assert.equal(updates[0]?.data.uploadStatus, "QUEUED_FOR_UPLOAD");
    assert.equal(updates[0]?.data.category, "Statistik Lain");
    assert.equal(updates[0]?.data.editedTitleEn, "Inflation Release");
  });

  it("uploadSingleJobNow and cancelQueuedJob transition status cleanly", async () => {
    let status = "READY_FOR_REVIEW";

    const fakeDb = {
      bpsPublishJob: {
        findUnique: async () => ({
          id: "job-1",
          editedTitle: "Judul Berita",
          editedContent: "Isi Berita",
          uploadStatus: status,
          igPost: {
            mediaFiles: [
              {
                id: "m1",
                fileName: "img.jpg",
                filePath: "downloads/2026-12/img.jpg",
                isPrimary: true,
                slideIndex: 1,
              },
            ],
          },
        }),
        findFirst: async () => null,
        update: async (args: { data: { uploadStatus: string } }) => {
          status = args.data.uploadStatus;
          return {};
        },
      },
    };

    const service = new BpsQueueService({
      db: fakeDb as never,
      interJobDelayMs: 0,
      checkFileExistsFn: async () => true,
    });

    const up = await service.uploadSingleJobNow("job-1", "user-1");
    assert.equal(up.ok, true);
    assert.equal(status, "QUEUED_FOR_UPLOAD");

    const cancel = await service.cancelQueuedJob("job-1");
    assert.equal(cancel.ok, true);
    assert.equal(status, "READY_FOR_REVIEW");
  });

  it("processQueue applies interJobDelayMs between consecutive jobs", async () => {
    const sleepCalls: number[] = [];
    const queue = ["job-a", "job-b"];

    const fakeDb = {
      bpsPublishJob: {
        findFirst: async () => {
          const next = queue.shift();
          return next ? { id: next } : null;
        },
        findUnique: async (args: { where: { id: string } }) => ({
          id: args.where.id,
          editedTitle: `Title ${args.where.id}`,
          editedContent: "Content",
          editedTitleEn: "Title EN",
          editedContentEn: "Content EN",
          tags: "bps",
          newsDate: null,
          category: "Siaran Pers",
          uploadStatus: "QUEUED_FOR_UPLOAD",
          retryCount: 0,
          bpsPublishedUrl: null,
          igPost: {
            publishedAt: new Date("2026-12-08T00:00:00Z"),
            mediaFiles: [
              {
                id: "m1",
                fileName: "a.jpg",
                filePath: "downloads/2026-12/a.jpg",
                isPrimary: true,
                slideIndex: 1,
              },
            ],
          },
        }),
        update: async () => ({}),
      },
      activityLog: {
        create: async () => ({}),
      },
    };

    const fakeAdapter: IBpsUploadAdapter = {
      name: "FAKE",
      testConnection: async () => ({ ok: true, message: "ok" }),
      uploadPost: async () => ({
        success: true,
        bpsPublishedUrl: "https://web-be.apps.bps.go.id/berita",
      }),
    };

    const service = new BpsQueueService({
      db: fakeDb as never,
      selectAdapter: async () => fakeAdapter,
      sleep: async (ms) => {
        sleepCalls.push(ms);
      },
      interJobDelayMs: 3000,
    });

    const res = await service.processQueue();
    assert.equal(res.processedCount, 2);
    assert.equal(res.publishedCount, 2);
    assert.deepEqual(sleepCalls, [3000]);
  });
});
