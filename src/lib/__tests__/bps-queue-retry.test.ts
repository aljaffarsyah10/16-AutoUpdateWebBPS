import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type {
  BpsUploadPayload,
  BpsUploadResult,
  IBpsUploadAdapter,
} from "@/lib/adapters/types";
import type { prisma } from "@/lib/prisma";
import { BpsQueueService } from "@/lib/services/bps-queue.service";

interface FakeJobRecord {
  id: string;
  igPostId: string;
  editedTitle: string;
  editedContent: string;
  category: string;
  uploadStatus: string;
  retryCount: number;
  bpsPostId: string | null;
  bpsPublishedUrl: string | null;
  errorMessage: string | null;
  errorScreenshotPath: string | null;
  publishedToBpsAt: Date | null;
  igPost: {
    id: string;
    publishedAt: Date;
    mediaFiles: Array<{
      id: string;
      slideIndex: number;
      filePath: string;
      isPrimary: boolean;
    }>;
  };
}

interface FakeActivityLog {
  stage: string;
  action: string;
  status: string;
  message: string;
  metadataJson: string | null;
}

function createFakeQueueDb(initialJob?: Partial<FakeJobRecord>) {
  const job: FakeJobRecord = {
    id: "job-1",
    igPostId: "post-1",
    editedTitle: "Rilis Berita Resmi Statistik",
    editedContent: "Konten berita BPS untuk uji retry.",
    category: "Berita",
    uploadStatus: "QUEUED_FOR_UPLOAD",
    retryCount: 0,
    bpsPostId: null,
    bpsPublishedUrl: null,
    errorMessage: null,
    errorScreenshotPath: null,
    publishedToBpsAt: null,
    igPost: {
      id: "post-1",
      publishedAt: new Date("2026-08-01T10:00:00.000Z"),
      mediaFiles: [
        {
          id: "media-1",
          slideIndex: 1,
          filePath: "2026/08/2026-08-01_ABC123_1.jpg",
          isPrimary: true,
        },
      ],
    },
    ...initialJob,
  };

  const statusHistory: string[] = [];
  const activityLogs: FakeActivityLog[] = [];

  const db = {
    bpsPublishJob: {
      findFirst: async (args: { where: { uploadStatus: string } }) => {
        if (job.uploadStatus === args.where.uploadStatus) {
          return { ...job };
        }
        return null;
      },
      findUnique: async (args: { where: { id: string } }) => {
        if (job.id !== args.where.id) return null;
        return {
          ...job,
          igPost: {
            ...job.igPost,
            mediaFiles: job.igPost.mediaFiles.map((m) => ({ ...m })),
          },
        };
      },
      update: async (args: {
        where: { id: string };
        data: Record<string, unknown>;
      }) => {
        assert.equal(args.where.id, job.id);
        Object.assign(job, args.data);
        if (typeof args.data.uploadStatus === "string") {
          statusHistory.push(args.data.uploadStatus);
        }
        return { ...job };
      },
    },
    activityLog: {
      create: async (args: { data: FakeActivityLog }) => {
        activityLogs.push({ ...args.data });
        return { id: `log-${activityLogs.length}`, ...args.data };
      },
    },
  };

  return {
    db: db as unknown as typeof prisma,
    job,
    statusHistory,
    activityLogs,
  };
}

function createSequenceAdapter(
  outcomes: Array<BpsUploadResult | Error>,
  name = "MOCK_BPS_ADAPTER"
): { adapter: IBpsUploadAdapter; calls: BpsUploadPayload[] } {
  const calls: BpsUploadPayload[] = [];
  let index = 0;

  const adapter: IBpsUploadAdapter = {
    name,
    testConnection: async () => ({ ok: true, message: "ok" }),
    uploadPost: async (payload: BpsUploadPayload) => {
      calls.push(payload);
      const outcome = outcomes[Math.min(index, outcomes.length - 1)];
      index += 1;
      if (outcome instanceof Error) {
        throw outcome;
      }
      return outcome;
    },
  };

  return { adapter, calls };
}

describe("BpsQueueService auto-retry with exponential backoff", () => {
  it("retries transient errorCodes (HTTP_502, HTTP_503, HTTP_504, API_UPLOAD_ERROR, PLAYWRIGHT_UPLOAD_ERROR) and succeeds on attempt 2", async () => {
    const transientCodes = [
      "HTTP_502",
      "HTTP_503",
      "HTTP_504",
      "API_UPLOAD_ERROR",
      "PLAYWRIGHT_UPLOAD_ERROR",
    ];

    for (const errorCode of transientCodes) {
      const { db, job, statusHistory, activityLogs } = createFakeQueueDb();
      const sleepDelays: number[] = [];
      const { adapter, calls } = createSequenceAdapter([
        {
          success: false,
          errorCode,
          errorMessage: `Transient failure: ${errorCode}`,
        },
        {
          success: true,
          bpsPostId: "bps-200",
          bpsPublishedUrl: "https://bps.go.id/news/200",
        },
      ]);

      const service = new BpsQueueService({
        db,
        selectAdapter: async () => adapter,
        sleep: async (ms) => {
          sleepDelays.push(ms);
        },
      });

      const ok = await service.executeJob(job.id);

      assert.equal(ok, true, `Expected success for ${errorCode}`);
      assert.equal(calls.length, 2);
      assert.deepEqual(sleepDelays, [2000]);
      assert.equal(job.uploadStatus, "PUBLISHED");
      assert.equal(job.bpsPublishedUrl, "https://bps.go.id/news/200");
      assert.equal(job.errorMessage, null);
      assert.equal(
        statusHistory.includes("FAILED_UPLOAD"),
        false,
        `Should not mark FAILED_UPLOAD on transient attempt 1 for ${errorCode}`
      );
      assert.equal(activityLogs.length, 2);
      assert.equal(activityLogs[0].status, "INFO");
      assert.equal(activityLogs[1].status, "SUCCESS");
    }
  });

  it("retries network timeout thrown as Error and succeeds on attempt 3 with exponential backoff [2000, 4000]", async () => {
    const { db, job, statusHistory, activityLogs } = createFakeQueueDb();
    const sleepDelays: number[] = [];
    const { adapter, calls } = createSequenceAdapter([
      new Error("network timeout while connecting to BPS"),
      {
        success: false,
        errorCode: "HTTP_504",
        errorMessage: "Gateway Timeout",
      },
      {
        success: true,
        bpsPostId: "bps-300",
        bpsPublishedUrl: "https://bps.go.id/news/300",
      },
    ]);

    const service = new BpsQueueService({
      db,
      selectAdapter: async () => adapter,
      sleep: async (ms) => {
        sleepDelays.push(ms);
      },
    });

    const ok = await service.executeJob(job.id);

    assert.equal(ok, true);
    assert.equal(calls.length, 3);
    assert.deepEqual(sleepDelays, [2000, 4000]);
    assert.equal(job.uploadStatus, "PUBLISHED");
    assert.equal(job.bpsPublishedUrl, "https://bps.go.id/news/300");
    assert.equal(statusHistory.includes("FAILED_UPLOAD"), false);
    assert.equal(activityLogs.length, 3);
    assert.equal(activityLogs[0].status, "INFO");
    assert.equal(activityLogs[1].status, "INFO");
    assert.equal(activityLogs[2].status, "SUCCESS");
  });

  it("marks FAILED_UPLOAD after MAX_RETRIES (3) failed transient attempts", async () => {
    const { db, job, statusHistory, activityLogs } = createFakeQueueDb();
    const sleepDelays: number[] = [];
    const { adapter, calls } = createSequenceAdapter([
      {
        success: false,
        errorCode: "HTTP_502",
        errorMessage: "Bad Gateway 1",
      },
      {
        success: false,
        errorCode: "HTTP_503",
        errorMessage: "Service Unavailable 2",
      },
      {
        success: false,
        errorCode: "PLAYWRIGHT_UPLOAD_ERROR",
        errorMessage: "Timeout final attempt",
        errorScreenshotPath: "errors/job-1.png",
      },
    ]);

    const service = new BpsQueueService({
      db,
      selectAdapter: async () => adapter,
      sleep: async (ms) => {
        sleepDelays.push(ms);
      },
    });

    const ok = await service.executeJob(job.id);

    assert.equal(ok, false);
    assert.equal(calls.length, 3);
    assert.deepEqual(sleepDelays, [2000, 4000]);
    assert.equal(job.uploadStatus, "FAILED_UPLOAD");
    assert.equal(job.retryCount, 3);
    assert.equal(job.errorMessage, "Timeout final attempt");
    assert.equal(job.errorScreenshotPath, "errors/job-1.png");
    assert.deepEqual(statusHistory, ["UPLOADING", "FAILED_UPLOAD"]);
    assert.equal(activityLogs.length, 3);
    assert.equal(activityLogs[0].status, "INFO");
    assert.equal(activityLogs[1].status, "INFO");
    assert.equal(activityLogs[2].status, "FAILED");
  });

  it("does NOT retry when needsManualAction is true (CAPTCHA_OR_2FA_DETECTED, MISSING_CREDENTIALS, SELECTOR_NOT_FOUND)", async () => {
    const manualCodes = [
      "CAPTCHA_OR_2FA_DETECTED",
      "MISSING_CREDENTIALS",
      "SELECTOR_NOT_FOUND",
    ];

    for (const errorCode of manualCodes) {
      const { db, job, statusHistory, activityLogs } = createFakeQueueDb();
      const sleepDelays: number[] = [];
      const { adapter, calls } = createSequenceAdapter([
        {
          success: false,
          needsManualAction: true,
          errorCode,
          errorMessage: `Manual action required: ${errorCode}`,
        },
      ]);

      const service = new BpsQueueService({
        db,
        selectAdapter: async () => adapter,
        sleep: async (ms) => {
          sleepDelays.push(ms);
        },
      });

      const ok = await service.executeJob(job.id);

      assert.equal(ok, false);
      assert.equal(calls.length, 1, `Should not retry for ${errorCode}`);
      assert.deepEqual(sleepDelays, []);
      assert.equal(job.uploadStatus, "NEEDS_MANUAL_ACTION");
      assert.equal(job.retryCount, 1);
      assert.deepEqual(statusHistory, ["UPLOADING", "NEEDS_MANUAL_ACTION"]);
      assert.equal(activityLogs.length, 1);
      assert.equal(activityLogs[0].status, "FAILED");
    }
  });

  it("does NOT retry non-transient errors (e.g. INVALID_PAYLOAD, HTTP_400) and marks FAILED_UPLOAD immediately", async () => {
    for (const errorCode of ["INVALID_PAYLOAD", "HTTP_400"]) {
      const { db, job, statusHistory, activityLogs } = createFakeQueueDb();
      const sleepDelays: number[] = [];
      const { adapter, calls } = createSequenceAdapter([
        {
          success: false,
          errorCode,
          errorMessage: `Non-transient error: ${errorCode}`,
        },
      ]);

      const service = new BpsQueueService({
        db,
        selectAdapter: async () => adapter,
        sleep: async (ms) => {
          sleepDelays.push(ms);
        },
      });

      const ok = await service.executeJob(job.id);

      assert.equal(ok, false);
      assert.equal(calls.length, 1, `Should not retry for ${errorCode}`);
      assert.deepEqual(sleepDelays, []);
      assert.equal(job.uploadStatus, "FAILED_UPLOAD");
      assert.equal(job.retryCount, 1);
      assert.deepEqual(statusHistory, ["UPLOADING", "FAILED_UPLOAD"]);
      assert.equal(activityLogs.length, 1);
      assert.equal(activityLogs[0].status, "FAILED");
    }
  });
});
