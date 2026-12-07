import { requireAuth } from "@/lib/auth";
import { apiError, apiOk } from "@/lib/api-response";
import { igSyncService } from "@/lib/services/ig-sync.service";

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  const url = new URL(request.url);
  const force = url.searchParams.get("force") === "true";

  const result = await igSyncService.deletePost(id, { force });
  if (!result.ok) {
    return apiError(
      "DELETE_IG_POST_FAILED",
      result.message,
      result.statusCode ?? 400
    );
  }

  return apiOk(result);
}
