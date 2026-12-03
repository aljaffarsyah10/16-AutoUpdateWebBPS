import { requireAuth } from "@/lib/auth";
import { apiError, apiOk } from "@/lib/api-response";
import { igSyncService } from "@/lib/services/ig-sync.service";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  const result = await igSyncService.retryPostDownload(id);

  if (!result.ok) {
    return apiError("RETRY_DOWNLOAD_FAILED", result.message, 400);
  }

  return apiOk(result);
}
