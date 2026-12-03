import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { apiError, apiOk } from "@/lib/api-response";
import { bpsQueueService } from "@/lib/services/bps-queue.service";
import type { BpsUploadStatus } from "@/generated/prisma/enums";

const VALID_UPLOAD_STATUSES: BpsUploadStatus[] = [
  "READY_FOR_REVIEW",
  "QUEUED_FOR_UPLOAD",
  "UPLOADING",
  "PUBLISHED",
  "FAILED_UPLOAD",
  "NEEDS_MANUAL_ACTION",
  "SKIPPED",
];

export async function GET(request: Request) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const url = new URL(request.url);
    const statusParam = url.searchParams.get("status");

    const statusFilter =
      statusParam &&
      VALID_UPLOAD_STATUSES.includes(statusParam as BpsUploadStatus)
        ? (statusParam as BpsUploadStatus)
        : undefined;

    const jobs = await prisma.bpsPublishJob.findMany({
      where: statusFilter ? { uploadStatus: statusFilter } : undefined,
      include: {
        igPost: {
          include: {
            mediaFiles: {
              orderBy: { slideIndex: "asc" },
            },
          },
        },
        approvedBy: {
          select: { id: true, name: true, email: true },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    return apiOk({
      jobs,
      queueRunning: bpsQueueService.isRunning(),
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Gagal memuat antrean upload.";
    return apiError("INTERNAL_ERROR", message, 500);
  }
}
