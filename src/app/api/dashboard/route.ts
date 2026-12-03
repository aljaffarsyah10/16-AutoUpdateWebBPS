import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { apiError, apiOk } from "@/lib/api-response";
import { igSyncService } from "@/lib/services/ig-sync.service";
import { bpsQueueService } from "@/lib/services/bps-queue.service";
import { getSchedulerStatus } from "@/lib/services/scheduler";

export async function GET() {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const [
      totalPosts,
      downloadedPosts,
      failedDownloadPosts,
      downloadedJpgCount,
      readyForReviewCount,
      queuedCount,
      uploadingCount,
      publishedCount,
      failedUploadCount,
      recentLogs,
    ] = await Promise.all([
      prisma.igPost.count(),
      prisma.igPost.count({ where: { fetchStatus: "DOWNLOADED" } }),
      prisma.igPost.count({ where: { fetchStatus: "FAILED_DOWNLOAD" } }),
      prisma.igMediaFile.count(),
      prisma.bpsPublishJob.count({ where: { uploadStatus: "READY_FOR_REVIEW" } }),
      prisma.bpsPublishJob.count({ where: { uploadStatus: "QUEUED_FOR_UPLOAD" } }),
      prisma.bpsPublishJob.count({ where: { uploadStatus: "UPLOADING" } }),
      prisma.bpsPublishJob.count({ where: { uploadStatus: "PUBLISHED" } }),
      prisma.bpsPublishJob.count({
        where: {
          uploadStatus: { in: ["FAILED_UPLOAD", "NEEDS_MANUAL_ACTION"] },
        },
      }),
      prisma.activityLog.findMany({
        orderBy: { createdAt: "desc" },
        take: 15,
      }),
    ]);

    return apiOk({
      stats: {
        totalPosts,
        downloadedPosts,
        failedDownloadPosts,
        downloadedJpgCount,
        readyForReviewCount,
        queuedCount,
        uploadingCount,
        publishedCount,
        failedUploadCount,
      },
      status: {
        syncRunning: igSyncService.isRunning(),
        queueRunning: bpsQueueService.isRunning(),
        scheduler: getSchedulerStatus(),
      },
      recentLogs,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Gagal memuat data dashboard.";
    return apiError("INTERNAL_ERROR", message, 500);
  }
}
