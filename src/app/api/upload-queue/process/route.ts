import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { apiError, apiOk } from "@/lib/api-response";
import { bpsQueueService } from "@/lib/services/bps-queue.service";

export async function POST() {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    if (bpsQueueService.isRunning()) {
      return apiOk({
        started: false,
        alreadyRunning: true,
        message: "Antrean upload Web BPS sedang berjalan.",
      });
    }

    const queuedCount = await prisma.bpsPublishJob.count({
      where: { uploadStatus: "QUEUED_FOR_UPLOAD" },
    });

    if (queuedCount === 0) {
      return apiOk({
        started: false,
        alreadyRunning: false,
        message: "Tidak ada item berstatus QUEUED_FOR_UPLOAD.",
      });
    }

    void bpsQueueService.processQueue();

    return apiOk({
      started: true,
      alreadyRunning: false,
      queuedCount,
      message: `Memulai proses upload untuk ${queuedCount} item dalam antrean.`,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Gagal menjalankan antrean upload.";
    return apiError("INTERNAL_ERROR", message, 500);
  }
}
