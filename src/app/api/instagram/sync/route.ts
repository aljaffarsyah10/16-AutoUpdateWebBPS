import { requireAuth } from "@/lib/auth";
import { apiError, apiOk } from "@/lib/api-response";
import { igSyncService } from "@/lib/services/ig-sync.service";

export async function POST() {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const summary = await igSyncService.syncNow();
    return apiOk(summary);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Gagal menjalankan sync IG.";
    return apiError("SYNC_ERROR", message, 500);
  }
}
