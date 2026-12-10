import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { apiError, apiOk } from "@/lib/api-response";
import { cleanupOldStorageFiles } from "@/lib/services/storage-retention.service";

const CleanupRequestSchema = z.object({
  maxAgeDays: z.coerce.number().int().min(1).max(365).default(30),
});

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  let rawBody: unknown = {};
  try {
    const text = await request.text();
    if (text.trim().length > 0) {
      rawBody = JSON.parse(text);
    }
  } catch {
    return apiError("VALIDATION_ERROR", "Body JSON tidak valid.", 400);
  }

  const parsed = CleanupRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiError(
      "VALIDATION_ERROR",
      "Parameter pembersihan storage tidak valid.",
      400,
      parsed.error.flatten()
    );
  }

  try {
    const result = await cleanupOldStorageFiles({
      maxAgeDays: parsed.data.maxAgeDays,
    });
    return apiOk(result);
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Gagal membersihkan file storage lama.";
    return apiError("STORAGE_CLEANUP_ERROR", message, 500);
  }
}
