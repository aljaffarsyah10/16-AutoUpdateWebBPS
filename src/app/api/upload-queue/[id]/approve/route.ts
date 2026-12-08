import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { apiError, apiOk } from "@/lib/api-response";
import { bpsQueueService } from "@/lib/services/bps-queue.service";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;

  try {
    const existing = await prisma.bpsPublishJob.findUnique({
      where: { id },
      include: {
        igPost: {
          include: {
            mediaFiles: { select: { id: true } },
          },
        },
      },
    });
    if (!existing) {
      return apiError("NOT_FOUND", "Job upload tidak ditemukan.", 404);
    }

    if (existing.uploadStatus === "PUBLISHED" && existing.bpsPublishedUrl) {
      return apiError(
        "ALREADY_PUBLISHED",
        "Artikel ini sudah berstatus PUBLISHED.",
        400
      );
    }

    if (!existing.editedTitle.trim() || !existing.editedContent.trim()) {
      return apiError(
        "VALIDATION_ERROR",
        "Judul dan Rincian (Indonesia) wajib diisi sebelum masuk antrean upload.",
        400
      );
    }

    if (!existing.igPost.mediaFiles.length) {
      return apiError(
        "NO_MEDIA_FILES",
        "Belum ada file .jpg pada postingan ini untuk diunggah ke Web BPS.",
        400
      );
    }

    const updated = await prisma.bpsPublishJob.update({
      where: { id },
      data: {
        uploadStatus: "QUEUED_FOR_UPLOAD",
        approvedById: auth.user.id,
        errorMessage: null,
      },
    });

    await prisma.activityLog.create({
      data: {
        stage: "STAGE_2",
        action: "APPROVE_JOB",
        status: "INFO",
        message: `Artikel "${updated.editedTitle}" disetujui oleh ${auth.user.name} dan masuk antrean upload.`,
        metadataJson: JSON.stringify({ jobId: updated.id }),
      },
    });

    void bpsQueueService.processQueue();

    return apiOk({ job: updated, queued: true });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Gagal menyetujui job upload.";
    return apiError("INTERNAL_ERROR", message, 500);
  }
}
