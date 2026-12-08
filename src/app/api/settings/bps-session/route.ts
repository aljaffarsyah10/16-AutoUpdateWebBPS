import { requireAdmin } from "@/lib/auth";
import { apiError, apiOk } from "@/lib/api-response";
import {
  clearBpsSession,
  getBpsSessionStatus,
} from "@/lib/adapters/bps-uploader";

export async function GET() {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const status = await getBpsSessionStatus();
    return apiOk(status);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Gagal memeriksa status sesi BPS.";
    return apiError("INTERNAL_ERROR", message, 500);
  }
}

export async function DELETE() {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    await clearBpsSession();
    return apiOk({ cleared: true });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Gagal menghapus sesi BPS.";
    return apiError("INTERNAL_ERROR", message, 500);
  }
}
