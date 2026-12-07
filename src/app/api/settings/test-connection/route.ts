import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { apiError, apiOk } from "@/lib/api-response";
import {
  ApiBpsUploadAdapter,
  PlaywrightBpsUploadAdapter,
} from "@/lib/adapters/bps-uploader";
import { getSetting } from "@/lib/services/settings.service";

export async function POST() {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const adapterMode = await getSetting("bps_upload_adapter", "PLAYWRIGHT");
    const adapter =
      adapterMode === "API"
        ? new ApiBpsUploadAdapter()
        : new PlaywrightBpsUploadAdapter();

    const result = await adapter.testConnection();

    await prisma.activityLog.create({
      data: {
        stage: "STAGE_2",
        action: "BPS_CONNECTION_TEST",
        status: result.ok ? "SUCCESS" : "FAILED",
        message: `[${adapter.name}] ${result.message}`,
      },
    });

    return apiOk({
      adapter: adapter.name,
      ok: result.ok,
      message: result.message,
    });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Gagal menguji koneksi Web BPS.";
    return apiError("CONNECTION_TEST_ERROR", message, 500);
  }
}
