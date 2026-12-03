import { apiError, apiOk } from "@/lib/api-response";
import { clearSessionCookie } from "@/lib/auth";

export async function POST() {
  try {
    await clearSessionCookie();
    return apiOk({ loggedOut: true });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Gagal logout.";
    return apiError("INTERNAL_ERROR", message, 500);
  }
}
