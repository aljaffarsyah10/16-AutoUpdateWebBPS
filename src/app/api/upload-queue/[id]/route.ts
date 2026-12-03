import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { apiError, apiOk } from "@/lib/api-response";

const UpdateJobSchema = z.object({
  editedTitle: z.string().min(1).max(200).optional(),
  editedContent: z.string().min(1).optional(),
  category: z.string().min(1).max(100).optional(),
  primaryMediaFileId: z.string().min(1).optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;

  try {
    const body = (await request.json()) as unknown;
    const parsed = UpdateJobSchema.safeParse(body);

    if (!parsed.success) {
      return apiError(
        "VALIDATION_ERROR",
        "Data pembaruan artikel tidak valid.",
        400,
        parsed.error.flatten()
      );
    }

    const existing = await prisma.bpsPublishJob.findUnique({
      where: { id },
    });

    if (!existing) {
      return apiError("NOT_FOUND", "Job upload tidak ditemukan.", 404);
    }

    if (existing.uploadStatus === "PUBLISHED") {
      return apiError(
        "ALREADY_PUBLISHED",
        "Artikel yang sudah PUBLISHED tidak dapat diubah.",
        400
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (parsed.data.primaryMediaFileId) {
        await tx.igMediaFile.updateMany({
          where: { igPostId: existing.igPostId },
          data: { isPrimary: false },
        });
        await tx.igMediaFile.updateMany({
          where: {
            id: parsed.data.primaryMediaFileId,
            igPostId: existing.igPostId,
          },
          data: { isPrimary: true },
        });
      }

      return tx.bpsPublishJob.update({
        where: { id },
        data: {
          ...(parsed.data.editedTitle !== undefined
            ? { editedTitle: parsed.data.editedTitle.trim() }
            : {}),
          ...(parsed.data.editedContent !== undefined
            ? { editedContent: parsed.data.editedContent.trim() }
            : {}),
          ...(parsed.data.category !== undefined
            ? { category: parsed.data.category.trim() }
            : {}),
        },
        include: {
          igPost: {
            include: {
              mediaFiles: { orderBy: { slideIndex: "asc" } },
            },
          },
        },
      });
    });

    return apiOk({ job: updated });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Gagal memperbarui artikel.";
    return apiError("INTERNAL_ERROR", message, 500);
  }
}
