import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { apiError, apiOk } from "@/lib/api-response";
import { bpsQueueService } from "@/lib/services/bps-queue.service";

const BulkUploadRequestSchema = z
  .object({
    mode: z.enum(["selected", "all_ready"]),
    ids: z.array(z.string().min(1)).optional(),
    autoTranslateMissing: z.boolean().optional().default(true),
    overrideCategory: z
      .enum(["Siaran Pers", "Sensus dan Survey", "Statistik Lain"])
      .optional(),
  })
  .refine(
    (val) => val.mode !== "selected" || (val.ids && val.ids.length > 0),
    { message: "Pilih minimal 1 konten untuk diunggah." }
  );

export async function POST(request: Request) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const body = (await request.json()) as unknown;
    const parsed = BulkUploadRequestSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(
        "VALIDATION_ERROR",
        "Permintaan bulk upload tidak valid.",
        400,
        parsed.error.flatten()
      );
    }

    const summary = await bpsQueueService.prepareBulkUpload({
      mode: parsed.data.mode,
      ids: parsed.data.ids,
      autoTranslateMissing: parsed.data.autoTranslateMissing,
      overrideCategory: parsed.data.overrideCategory,
      approvedById: auth.user.id,
    });

    await prisma.activityLog.create({
      data: {
        stage: "STAGE_2",
        action: "BULK_UPLOAD",
        status: summary.ok ? "INFO" : "FAILED",
        message: `${summary.message} (oleh ${auth.user.name})`,
        metadataJson: JSON.stringify({
          mode: parsed.data.mode,
          queuedCount: summary.queuedCount,
          translatedCount: summary.translatedCount,
          skippedCount: summary.skippedIssues.length,
        }),
      },
    });

    if (!summary.ok && summary.queuedCount === 0) {
      return apiError("PREFLIGHT_FAILED", summary.message, 400, {
        skippedIssues: summary.skippedIssues,
      });
    }

    return apiOk(summary);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Gagal memproses bulk upload.";
    return apiError("INTERNAL_ERROR", message, 500);
  }
}
