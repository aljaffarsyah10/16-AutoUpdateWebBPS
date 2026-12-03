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
  const result = await bpsQueueService.retryJob(id);

  if (!result.ok) {
    return apiError("RETRY_FAILED", result.message, 400);
  }

  return apiOk(result);
}
