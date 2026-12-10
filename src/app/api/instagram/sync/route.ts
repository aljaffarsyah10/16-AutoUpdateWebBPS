import { requireAuth } from "@/lib/auth";
import { apiError, apiOk } from "@/lib/api-response";
import { igSyncService } from "@/lib/services/ig-sync.service";
import { IgSyncRequestSchema } from "@/lib/services/month-filter";

export async function POST(request: Request) {
  const auth = await requireAuth();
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

  const parsed = IgSyncRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiError(
      "VALIDATION_ERROR",
      "Parameter sync tidak valid.",
      400,
      parsed.error.flatten()
    );
  }

  try {
    const summary = await igSyncService.startSyncInBackground({
      mode: parsed.data.mode,
      month: parsed.data.month,
      since: parsed.data.since,
      until: parsed.data.until,
      force: parsed.data.force,
    });
    return apiOk(summary);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Gagal menjalankan sync IG.";
    return apiError("SYNC_ERROR", message, 500);
  }
}
