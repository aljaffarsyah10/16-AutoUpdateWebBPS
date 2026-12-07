import { requireAuth } from "@/lib/auth";
import { apiError, apiOk } from "@/lib/api-response";
import { bulkDeletePosts } from "@/lib/services/bulk-delete.service";

export async function POST(request: Request) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return apiError("INVALID_JSON", "Payload JSON tidak valid.", 400);
  }

  try {
    const result = await bulkDeletePosts(body);
    if (!result.ok) {
      return apiError(
        result.code,
        result.message,
        result.statusCode,
        result.details
      );
    }

    return apiOk(result.data);
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Gagal menjalankan hapus massal postingan Instagram.";
    return apiError("BULK_DELETE_FAILED", message, 500);
  }
}
