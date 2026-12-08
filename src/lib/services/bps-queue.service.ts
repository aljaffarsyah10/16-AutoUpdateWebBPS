import { prisma } from "@/lib/prisma";
import type { BpsUploadResult, IBpsUploadAdapter } from "@/lib/adapters/types";
import {
  ApiBpsUploadAdapter,
  PlaywrightBpsUploadAdapter,
} from "@/lib/adapters/bps-uploader";
import { resolveStoragePath } from "@/lib/storage";
import { getSetting } from "@/lib/services/settings.service";

export const MAX_RETRIES = 3;
const DEFAULT_RETRY_BASE_DELAY_MS = 2000;

const TRANSIENT_ERROR_CODES = new Set([
  "API_UPLOAD_ERROR",
  "PLAYWRIGHT_UPLOAD_ERROR",
  "HTTP_408",
  "HTTP_429",
  "HTTP_500",
  "HTTP_502",
  "HTTP_503",
  "HTTP_504",
  "NETWORK_TIMEOUT",
  "TIMEOUT",
]);

function isTransientUploadFailure(result: BpsUploadResult): boolean {
  if (result.needsManualAction) {
    return false;
  }

  if (result.errorCode) {
    if (TRANSIENT_ERROR_CODES.has(result.errorCode)) {
      return true;
    }
    if (/^HTTP_5\d{2}$/.test(result.errorCode)) {
      return true;
    }
    return false;
  }

  return Boolean(
    result.errorMessage &&
      /timeout|timed out|network|econnreset|etimedout/i.test(result.errorMessage)
  );
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const globalForQueue = globalThis as unknown as {
  bpsQueueRunning?: boolean;
};

async function selectAdapter(): Promise<IBpsUploadAdapter> {
  const mode = await getSetting("bps_upload_adapter", "PLAYWRIGHT");
  if (mode === "API") {
    return new ApiBpsUploadAdapter();
  }
  return new PlaywrightBpsUploadAdapter();
}

export interface BpsQueueServiceDeps {
  db?: typeof prisma;
  selectAdapter?: () => Promise<IBpsUploadAdapter>;
  sleep?: (ms: number) => Promise<void>;
  baseDelayMs?: number;
}

export interface QueueRunSummary {
  started: boolean;
  alreadyRunning: boolean;
  processedCount: number;
  publishedCount: number;
  failedCount: number;
}

export class BpsQueueService {
  private readonly db: typeof prisma;
  private readonly selectAdapterFn: () => Promise<IBpsUploadAdapter>;
  private readonly sleepFn: (ms: number) => Promise<void>;
  private readonly baseDelayMs: number;

  constructor(deps?: BpsQueueServiceDeps) {
    this.db = deps?.db ?? prisma;
    this.selectAdapterFn = deps?.selectAdapter ?? selectAdapter;
    this.sleepFn = deps?.sleep ?? defaultSleep;
    this.baseDelayMs = deps?.baseDelayMs ?? DEFAULT_RETRY_BASE_DELAY_MS;
  }

  isRunning(): boolean {
    return Boolean(globalForQueue.bpsQueueRunning);
  }

  async processQueue(): Promise<QueueRunSummary> {
    if (globalForQueue.bpsQueueRunning) {
      return {
        started: false,
        alreadyRunning: true,
        processedCount: 0,
        publishedCount: 0,
        failedCount: 0,
      };
    }

    globalForQueue.bpsQueueRunning = true;
    let processedCount = 0;
    let publishedCount = 0;
    let failedCount = 0;

    try {
      while (true) {
        const nextJob = await this.db.bpsPublishJob.findFirst({
          where: { uploadStatus: "QUEUED_FOR_UPLOAD" },
          orderBy: { createdAt: "asc" },
        });

        if (!nextJob) break;

        processedCount += 1;
        const ok = await this.executeJob(nextJob.id);
        if (ok) {
          publishedCount += 1;
        } else {
          failedCount += 1;
        }
      }

      return {
        started: true,
        alreadyRunning: false,
        processedCount,
        publishedCount,
        failedCount,
      };
    } finally {
      globalForQueue.bpsQueueRunning = false;
    }
  }

  async executeJob(jobId: string): Promise<boolean> {
    const job = await this.db.bpsPublishJob.findUnique({
      where: { id: jobId },
      include: {
        igPost: {
          include: {
            mediaFiles: {
              orderBy: { slideIndex: "asc" },
            },
          },
        },
      },
    });

    if (!job) return false;

    // Idempotency guard: never re-upload already published job with URL
    if (job.uploadStatus === "PUBLISHED" && job.bpsPublishedUrl) {
      return true;
    }

    if (job.retryCount >= MAX_RETRIES) {
      await this.db.bpsPublishJob.update({
        where: { id: job.id },
        data: {
          uploadStatus: "FAILED_UPLOAD",
          errorMessage: `Batas maksimal ${MAX_RETRIES}x percobaan upload telah tercapai.`,
        },
      });
      return false;
    }

    const mediaFiles = job.igPost.mediaFiles;
    const primaryMedia =
      mediaFiles.find((m) => m.isPrimary) ?? mediaFiles[0];

    if (!primaryMedia) {
      await this.db.bpsPublishJob.update({
        where: { id: job.id },
        data: {
          uploadStatus: "FAILED_UPLOAD",
          errorMessage: "Tidak ada file .jpg yang tersedia untuk diunggah.",
        },
      });
      return false;
    }

    await this.db.bpsPublishJob.update({
      where: { id: job.id },
      data: {
        uploadStatus: "UPLOADING",
        errorMessage: null,
      },
    });

    const primaryImagePath = resolveStoragePath(primaryMedia.filePath);
    const additionalImagePaths = mediaFiles
      .filter((m) => m.id !== primaryMedia.id)
      .map((m) => resolveStoragePath(m.filePath));

    const adapter = await this.selectAdapterFn();
    let currentRetryCount = job.retryCount;
    let attempt = 0;

    while (currentRetryCount < MAX_RETRIES) {
      attempt += 1;
      let result: BpsUploadResult;
      try {
        result = await adapter.uploadPost({
          jobId: job.id,
          title: job.editedTitle,
          content: job.editedContent,
          titleEn: job.editedTitleEn || undefined,
          contentEn: job.editedContentEn || undefined,
          tags: job.tags || undefined,
          category: job.category,
          publishedAt: job.newsDate ?? job.igPost.publishedAt,
          primaryImagePath,
          additionalImagePaths,
        });
      } catch (error) {
        result = {
          success: false,
          errorCode: "NETWORK_TIMEOUT",
          errorMessage:
            error instanceof Error
              ? error.message
              : "Terjadi kesalahan jaringan saat upload ke Web BPS.",
        };
      }

      if (result.success) {
        await this.db.bpsPublishJob.update({
          where: { id: job.id },
          data: {
            uploadStatus: "PUBLISHED",
            bpsPostId: result.bpsPostId ?? null,
            bpsPublishedUrl: result.bpsPublishedUrl ?? null,
            publishedToBpsAt: new Date(),
            errorMessage: null,
            errorScreenshotPath: null,
          },
        });

        await this.db.activityLog.create({
          data: {
            stage: "STAGE_2",
            action: "UPLOAD_BPS",
            status: "SUCCESS",
            message: `Berhasil publish "${job.editedTitle}" ke Web BPS.`,
            metadataJson: JSON.stringify({
              jobId: job.id,
              adapter: adapter.name,
              attempt,
              bpsPublishedUrl: result.bpsPublishedUrl,
            }),
          },
        });

        return true;
      }

      currentRetryCount += 1;
      const canRetry =
        !result.needsManualAction &&
        isTransientUploadFailure(result) &&
        currentRetryCount < MAX_RETRIES;

      if (canRetry) {
        const delayMs = this.baseDelayMs * Math.pow(2, attempt - 1);

        await this.db.bpsPublishJob.update({
          where: { id: job.id },
          data: {
            retryCount: currentRetryCount,
            errorMessage:
              result.errorMessage ??
              "Upload sementara gagal, menjadwalkan percobaan ulang.",
            errorScreenshotPath: result.errorScreenshotPath ?? null,
          },
        });

        await this.db.activityLog.create({
          data: {
            stage: "STAGE_2",
            action: "UPLOAD_BPS",
            status: "INFO",
            message: `Percobaan ke-${currentRetryCount}/${MAX_RETRIES} gagal sementara untuk "${job.editedTitle}". Retry dalam ${delayMs}ms.`,
            metadataJson: JSON.stringify({
              jobId: job.id,
              adapter: adapter.name,
              attempt,
              retryCount: currentRetryCount,
              maxRetries: MAX_RETRIES,
              delayMs,
              errorCode: result.errorCode,
            }),
          },
        });

        await this.sleepFn(delayMs);
        continue;
      }

      const nextStatus = result.needsManualAction
        ? "NEEDS_MANUAL_ACTION"
        : "FAILED_UPLOAD";

      await this.db.bpsPublishJob.update({
        where: { id: job.id },
        data: {
          uploadStatus: nextStatus,
          retryCount: currentRetryCount,
          errorMessage: result.errorMessage ?? "Upload ke Web BPS gagal.",
          errorScreenshotPath: result.errorScreenshotPath ?? null,
        },
      });

      await this.db.activityLog.create({
        data: {
          stage: "STAGE_2",
          action: "UPLOAD_BPS",
          status: "FAILED",
          message: result.errorMessage ?? `Gagal upload "${job.editedTitle}".`,
          metadataJson: JSON.stringify({
            jobId: job.id,
            adapter: adapter.name,
            attempt,
            retryCount: currentRetryCount,
            status: nextStatus,
            errorCode: result.errorCode,
          }),
        },
      });

      return false;
    }

    return false;
  }

  async retryJob(jobId: string): Promise<{ ok: boolean; message: string }> {
    const job = await this.db.bpsPublishJob.findUnique({ where: { id: jobId } });
    if (!job) {
      return { ok: false, message: "Job upload tidak ditemukan." };
    }

    if (job.uploadStatus === "PUBLISHED" && job.bpsPublishedUrl) {
      return {
        ok: false,
        message: "Job sudah berstatus PUBLISHED dan tidak dapat diunggah ulang.",
      };
    }

    if (job.uploadStatus === "UPLOADING") {
      return {
        ok: false,
        message: "Job sedang dalam proses unggah (UPLOADING).",
      };
    }

    if (job.retryCount >= MAX_RETRIES) {
      return {
        ok: false,
        message: `Batas maksimal ${MAX_RETRIES}x retry sudah tercapai.`,
      };
    }

    await this.db.bpsPublishJob.update({
      where: { id: job.id },
      data: {
        uploadStatus: "QUEUED_FOR_UPLOAD",
        errorMessage: null,
      },
    });

    void this.processQueue();

    return {
      ok: true,
      message: "Job dimasukkan kembali ke antrean upload.",
    };
  }
}

export const bpsQueueService = new BpsQueueService();
