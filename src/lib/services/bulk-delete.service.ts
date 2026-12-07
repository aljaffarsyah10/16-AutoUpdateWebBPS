import fs from "node:fs/promises";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { parseMonthRange } from "@/lib/services/month-filter";
import { resolveStoragePath } from "@/lib/storage";

const MONTH_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;

export const BulkDeleteRequestSchema = z
  .object({
    mode: z.enum(["selected", "month", "all"]),
    ids: z.array(z.string().trim().min(1)).optional(),
    month: z
      .string()
      .trim()
      .regex(MONTH_REGEX, "Format bulan harus YYYY-MM.")
      .optional(),
    confirmPublished: z.boolean().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.mode === "selected" && (!val.ids || val.ids.length === 0)) {
      ctx.addIssue({
        code: "custom",
        path: ["ids"],
        message: "Field ids wajib diisi (minimal 1 ID) saat mode adalah 'selected'.",
      });
    }

    if (val.mode === "month" && !val.month) {
      ctx.addIssue({
        code: "custom",
        path: ["month"],
        message: "Field month (YYYY-MM) wajib diisi saat mode adalah 'month'.",
      });
    }
  });

export type BulkDeleteRequest = z.infer<typeof BulkDeleteRequestSchema>;

export interface BulkDeleteSummary {
  deletedPosts: number;
  deletedFiles: number;
  missingFiles: number;
}

export type BulkDeleteResult =
  | {
      ok: true;
      statusCode: 200;
      data: BulkDeleteSummary;
    }
  | {
      ok: false;
      statusCode: number;
      code: string;
      message: string;
      details?: unknown;
    };

export interface BulkDeleteServiceDeps {
  db?: typeof prisma;
}

async function removeStorageFilesWithStats(
  relativePaths: string[]
): Promise<{ deletedFiles: number; missingFiles: number }> {
  let deletedFiles = 0;
  let missingFiles = 0;

  for (const relPath of relativePaths) {
    try {
      const absPath = resolveStoragePath(relPath);
      await fs.unlink(absPath);
      deletedFiles += 1;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code;
      if (code === "ENOENT") {
        missingFiles += 1;
      } else {
        throw error;
      }
    }
  }

  return { deletedFiles, missingFiles };
}

export async function bulkDeletePosts(
  rawInput: unknown,
  deps?: BulkDeleteServiceDeps
): Promise<BulkDeleteResult> {
  const parsedResult = BulkDeleteRequestSchema.safeParse(rawInput);
  if (!parsedResult.success) {
    const firstIssue = parsedResult.error.issues[0];
    return {
      ok: false,
      statusCode: 400,
      code: "VALIDATION_ERROR",
      message: firstIssue?.message ?? "Payload hapus massal tidak valid.",
      details: parsedResult.error.flatten(),
    };
  }

  const input = parsedResult.data;
  const db = deps?.db ?? prisma;

  let where: {
    id?: { in: string[] };
    publishedAt?: { gte: Date; lte: Date };
  } = {};

  if (input.mode === "selected") {
    const uniqueIds = Array.from(new Set(input.ids ?? []));
    where = { id: { in: uniqueIds } };
  } else if (input.mode === "month") {
    const { start, end } = parseMonthRange(input.month!);
    where = { publishedAt: { gte: start, lte: end } };
  }

  const targetPosts = await db.igPost.findMany({
    where,
    include: {
      mediaFiles: true,
      publishJob: true,
    },
  });

  if (targetPosts.length === 0) {
    return {
      ok: true,
      statusCode: 200,
      data: {
        deletedPosts: 0,
        deletedFiles: 0,
        missingFiles: 0,
      },
    };
  }

  const publishedCount = targetPosts.filter(
    (post) => post.publishJob?.uploadStatus === "PUBLISHED"
  ).length;

  if (publishedCount > 0 && !input.confirmPublished) {
    return {
      ok: false,
      statusCode: 409,
      code: "PUBLISHED_POSTS_GUARD",
      message: `${publishedCount} postingan sudah berstatus PUBLISHED di Web BPS. Konfirmasi dengan confirmPublished: true untuk tetap menghapus.`,
      details: { publishedCount },
    };
  }

  const targetIds = targetPosts.map((post) => post.id);
  const deleteWhere = input.confirmPublished
    ? { id: { in: targetIds } }
    : {
        id: { in: targetIds },
        NOT: {
          publishJob: {
            is: {
              uploadStatus: "PUBLISHED" as const,
            },
          },
        },
      };

  const deleteResult = await db.igPost.deleteMany({
    where: deleteWhere,
  });
  const deletedPosts = deleteResult.count;

  const allFilePaths = Array.from(
    new Set(
      targetPosts.flatMap((post) => post.mediaFiles.map((mf) => mf.filePath))
    )
  );
  const { deletedFiles, missingFiles } =
    await removeStorageFilesWithStats(allFilePaths);

  await db.activityLog.create({
    data: {
      stage: "STAGE_1",
      action: "BULK_DELETE_IG_POSTS",
      status: "SUCCESS",
      message: `Hapus massal (${input.mode}): ${deletedPosts} postingan, ${deletedFiles} file fisik dihapus, ${missingFiles} file tidak ditemukan.`,
      metadataJson: JSON.stringify({
        mode: input.mode,
        month: input.month ?? null,
        requestedIdsCount: input.ids?.length ?? null,
        confirmPublished: Boolean(input.confirmPublished),
        publishedCount,
        deletedPosts,
        deletedFiles,
        missingFiles,
      }),
    },
  });

  return {
    ok: true,
    statusCode: 200,
    data: {
      deletedPosts,
      deletedFiles,
      missingFiles,
    },
  };
}
