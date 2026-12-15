import { requireAuth } from "@/lib/auth";
import { apiError, apiOk } from "@/lib/api-response";
import { translateMissingJobs } from "@/lib/services/bps-extension-sync.service";

export async function POST() {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const summary = await translateMissingJobs();
    const message =
      summary.totalMissing === 0
        ? "Seluruh antrean sudah memiliki draf bahasa Inggris."
        : `Berhasil menerjemahkan ${summary.translatedCount} dari ${summary.totalMissing} konten${summary.usedFallbackCount > 0 ? ` (${summary.usedFallbackCount} memakai kamus offline)` : ""}.`;

    return apiOk({
      ...summary,
      message,
    });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Gagal menerjemahkan antrean secara massal.";
    return apiError("BATCH_TRANSLATE_ERROR", message, 500);
  }
}
