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
    const result = await bpsQueueService.uploadSingleJobNow(id, auth.user.id);
    if (!result.ok) {
      return apiError(
        result.statusCode === 404 ? "NOT_FOUND" : "UPLOAD_NOW_ERROR",
        result.message,
        result.statusCode
      );
    }

    await prisma.activityLog.create({
      data: {
        stage: "STAGE_2",
        action: "UPLOAD_NOW",
        status: "INFO",
        message: `${result.message} (oleh ${auth.user.name})`,
        metadataJson: JSON.stringify({ jobId: id }),
      },
    });

    return apiOk({ queued: true, message: result.message });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Gagal memulai upload konten.";
    return apiError("INTERNAL_ERROR", message, 500);
  }
}
