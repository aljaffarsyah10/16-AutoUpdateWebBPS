import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { apiError, apiOk } from "@/lib/api-response";
import { translateIdToEn } from "@/lib/services/translator.service";

const TranslateRequestSchema = z.object({
  title: z.string().trim().min(1, "Judul Indonesia wajib diisi."),
  content: z.string().trim().min(1, "Rincian Indonesia wajib diisi."),
});

export async function POST(request: Request) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const body = (await request.json()) as unknown;
    const parsed = TranslateRequestSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(
        "VALIDATION_ERROR",
        "Judul dan Rincian Indonesia wajib diisi.",
        400,
        parsed.error.flatten()
      );
    }

    const result = await translateIdToEn(parsed.data);
    if (!result.ok || !result.titleEn || !result.contentEn) {
      return apiError(
        "TRANSLATE_FAILED",
        result.error || "Gagal menerjemahkan konten ke bahasa Inggris.",
        502
      );
    }

    return apiOk({
      titleEn: result.titleEn,
      contentEn: result.contentEn,
      provider: result.provider,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Gagal menerjemahkan konten.";
    return apiError("INTERNAL_ERROR", message, 500);
  }
}
