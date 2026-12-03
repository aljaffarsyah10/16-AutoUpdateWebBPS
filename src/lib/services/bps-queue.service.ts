import { prisma } from "@/lib/prisma";
import type { IBpsUploadAdapter } from "@/lib/adapters/types";
import {
  ApiBpsUploadAdapter,
  PlaywrightBpsUploadAdapter,
} from "@/lib/adapters/bps-uploader";
import { resolveStoragePath } from "@/lib/storage";
import { getSetting } from "@/lib/services/settings.service";

const MAX_RETRIES = 3;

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

export interface QueueRunSummary {
  started: boolean;
  alreadyRunning: boolean;
  processedCount: number;
  publishedCount: number;
  failedCount: number;
}

export class BpsQueueService {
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
        const nextJob = await prisma.bpsPublishJob.findFirst({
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
    const job = await prisma.bpsPublishJob.findUnique({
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
      await prisma.bpsPublishJob.update({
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
      await prisma.bpsPublishJob.update({
        where: { id: job.id },
        data: {
          uploadStatus: "FAILED_UPLOAD",
          errorMessage: "Tidak ada file .jpg yang tersedia untuk diunggah.",
        },
      });
      return false;
    }

    await prisma.bpsPublishJob.update({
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

    const adapter = await selectAdapter();
    const result = await adapter.uploadPost({
      jobId: job.id,
      title: job.editedTitle,
      content: job.editedContent,
      category: job.category,
      publishedAt: job.igPost.publishedAt,
      primaryImagePath,
      additionalImagePaths,
    });

    if (result.success) {
      await prisma.bpsPublishJob.update({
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

      await prisma.activityLog.create({
        data: {
          stage: "STAGE_2",
          action: "UPLOAD_BPS",
          status: "SUCCESS",
          message: `Berhasil publish "${job.editedTitle}" ke Web BPS.`,
          metadataJson: JSON.stringify({
            jobId: job.id,
            adapter: adapter.name,
            bpsPublishedUrl: result.bpsPublishedUrl,
          }),
        },
      });

      return true;
    }

    const nextStatus = result.needsManualAction
      ? "NEEDS_MANUAL_ACTION"
      : "FAILED_UPLOAD";

    await prisma.bpsPublishJob.update({
      where: { id: job.id },
      data: {
        uploadStatus: nextStatus,
        retryCount: job.retryCount + 1,
        errorMessage: result.errorMessage ?? "Upload ke Web BPS gagal.",
        errorScreenshotPath: result.errorScreenshotPath ?? null,
      },
    });

    await prisma.activityLog.create({
      data: {
        stage: "STAGE_2",
        action: "UPLOAD_BPS",
        status: "FAILED",
        message: result.errorMessage ?? `Gagal upload "${job.editedTitle}".`,
        metadataJson: JSON.stringify({
          jobId: job.id,
          adapter: adapter.name,
          status: nextStatus,
          errorCode: result.errorCode,
        }),
      },
    });

    return false;
  }

  async retryJob(jobId: string): Promise<{ ok: boolean; message: string }> {
    const job = await prisma.bpsPublishJob.findUnique({ where: { id: jobId } });
    if (!job) {
      return { ok: false, message: "Job upload tidak ditemukan." };
    }

    if (job.uploadStatus === "PUBLISHED" && job.bpsPublishedUrl) {
      return {
        ok: false,
        message: "Job sudah berstatus PUBLISHED dan tidak dapat diunggah ulang.",
      };
    }

    if (job.retryCount >= MAX_RETRIES) {
      return {
        ok: false,
        message: `Batas maksimal ${MAX_RETRIES}x retry sudah tercapai.`,
      };
    }

    await prisma.bpsPublishJob.update({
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
