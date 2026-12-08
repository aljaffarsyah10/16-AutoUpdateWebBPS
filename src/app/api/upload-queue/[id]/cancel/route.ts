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
    const result = await bpsQueueService.cancelQueuedJob(id);
    if (!result.ok) {
      return apiError(
        result.statusCode === 404 ? "NOT_FOUND" : "CANCEL_ERROR",
        result.message,
        result.statusCode
      );
    }

    await prisma.activityLog.create({
      data: {
        stage: "STAGE_2",
        action: "CANCEL_QUEUED_JOB",
        status: "INFO",
        message: `Job upload dikembalikan ke draf oleh ${auth.user.name}.`,
        metadataJson: JSON.stringify({ jobId: id }),
      },
    });

    return apiOk({ cancelled: true, message: result.message });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Gagal membatalkan antrean job.";
    return apiError("INTERNAL_ERROR", message, 500);
  }
}
