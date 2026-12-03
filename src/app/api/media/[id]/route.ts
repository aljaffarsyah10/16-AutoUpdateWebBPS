import fs from "node:fs/promises";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { apiError } from "@/lib/api-response";
import { resolveStoragePath } from "@/lib/storage";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  const mediaFile = await prisma.igMediaFile.findUnique({
    where: { id },
  });

  if (!mediaFile) {
    return apiError("NOT_FOUND", "File media tidak ditemukan.", 404);
  }

  try {
    const absolutePath = resolveStoragePath(mediaFile.filePath);
    const fileBuffer = await fs.readFile(absolutePath);

    const url = new URL(request.url);
    const isDownload = url.searchParams.get("download") === "1";
    const disposition = isDownload ? "attachment" : "inline";

    return new NextResponse(fileBuffer, {
      status: 200,
      headers: {
        "Content-Type": "image/jpeg",
        "Content-Length": String(fileBuffer.byteLength),
        "Content-Disposition": `${disposition}; filename="${mediaFile.fileName}"`,
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch {
    return apiError(
      "FILE_NOT_FOUND",
      "File JPG fisik tidak ditemukan di storage.",
      404
    );
  }
}
