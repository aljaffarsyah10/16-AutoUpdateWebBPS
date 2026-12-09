import { requireAuth } from "@/lib/auth";
import { apiError, apiOk } from "@/lib/api-response";
import { openInteractiveBpsLoginSession } from "@/lib/adapters/bps-berita-checker";

export async function POST() {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const result = await openInteractiveBpsLoginSession();
    return apiOk(result);
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Gagal membuka sesi login Web BPS.";
    return apiError("BPS_SESSION_LOGIN_ERROR", message, 500);
  }
}
