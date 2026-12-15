import { requireAuth } from "@/lib/auth";
import { apiError, apiOk } from "@/lib/api-response";
import { resetJobToReadyForReview } from "@/lib/services/bps-extension-sync.service";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { id } = await context.params;
    const result = await resetJobToReadyForReview(id);
    if (result.status !== 200) {
      return apiError(result.code, result.message, result.status);
    }
    return apiOk({ message: result.message });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Gagal mengembalikan status job.";
    return apiError("INTERNAL_ERROR", message, 500);
  }
}
