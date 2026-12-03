import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { apiError, apiOk } from "@/lib/api-response";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;

  try {
    const existing = await prisma.bpsPublishJob.findUnique({ where: { id } });
    if (!existing) {
      return apiError("NOT_FOUND", "Job upload tidak ditemukan.", 404);
    }

    if (existing.uploadStatus === "PUBLISHED") {
      return apiError(
        "ALREADY_PUBLISHED",
        "Artikel yang sudah PUBLISHED tidak dapat di-skip.",
        400
      );
    }

    const updated = await prisma.bpsPublishJob.update({
      where: { id },
      data: {
        uploadStatus: "SKIPPED",
      },
    });

    await prisma.activityLog.create({
      data: {
        stage: "STAGE_2",
        action: "SKIP_JOB",
        status: "INFO",
        message: `Artikel "${updated.editedTitle}" ditandai SKIPPED oleh ${auth.user.name}.`,
        metadataJson: JSON.stringify({ jobId: updated.id }),
      },
    });

    return apiOk({ job: updated });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Gagal menandai job sebagai SKIPPED.";
    return apiError("INTERNAL_ERROR", message, 500);
  }
}
