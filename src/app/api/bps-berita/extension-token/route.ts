import { requireAuth } from "@/lib/auth";
import { apiError, apiOk } from "@/lib/api-response";
import {
  getOrCreateExtensionToken,
  regenerateExtensionToken,
} from "@/lib/services/bps-extension-sync.service";

export async function GET() {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const token = await getOrCreateExtensionToken();
    return apiOk({ token });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Gagal memuat token extension.";
    return apiError("EXTENSION_TOKEN_ERROR", message, 500);
  }
}

export async function POST() {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const token = await regenerateExtensionToken();
    return apiOk({ token });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Gagal memperbarui token extension.";
    return apiError("EXTENSION_TOKEN_ERROR", message, 500);
  }
}
