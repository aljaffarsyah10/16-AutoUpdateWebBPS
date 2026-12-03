import fs from "node:fs/promises";
import JSZip from "jszip";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { apiError } from "@/lib/api-response";
import { resolveStoragePath } from "@/lib/storage";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  const post = await prisma.igPost.findUnique({
    where: { id },
    include: {
      mediaFiles: {
        orderBy: { slideIndex: "asc" },
      },
    },
  });

  if (!post) {
    return apiError("NOT_FOUND", "Post Instagram tidak ditemukan.", 404);
  }

  if (post.mediaFiles.length === 0) {
    return apiError(
      "NO_MEDIA",
      "Tidak ada berkas .jpg yang tersedia untuk diunduh.",
      404
    );
  }

  try {
    const zip = new JSZip();
    let addedCount = 0;

    for (const mediaFile of post.mediaFiles) {
      try {
        const absolutePath = resolveStoragePath(mediaFile.filePath);
        const fileBuffer = await fs.readFile(absolutePath);
        zip.file(mediaFile.fileName, fileBuffer);
        addedCount += 1;
      } catch {
        // Skip missing individual slides only if others succeed
      }
    }

    if (addedCount === 0) {
      return apiError(
        "FILE_NOT_FOUND",
        "Berkas JPG fisik tidak ditemukan di storage.",
        404
      );
    }

    const zipBuffer = await zip.generateAsync({
      type: "nodebuffer",
      compression: "DEFLATE",
      compressionOptions: { level: 6 },
    });

    const safeShortcode =
      post.shortcode.replace(/[^a-zA-Z0-9_-]/g, "") || "carousel";

    return new NextResponse(new Uint8Array(zipBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Length": String(zipBuffer.byteLength),
        "Content-Disposition": `attachment; filename="${safeShortcode}_jpg.zip"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Gagal membuat arsip ZIP carousel.";
    return apiError("ZIP_ERROR", message, 500);
  }
}
