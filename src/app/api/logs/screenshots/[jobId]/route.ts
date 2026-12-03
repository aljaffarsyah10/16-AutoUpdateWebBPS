import fs from "node:fs/promises";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { apiError } from "@/lib/api-response";
import { resolveStoragePath } from "@/lib/storage";

export async function GET(
  _request: Request,
  context: { params: Promise<{ jobId: string }> }
) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  const { jobId } = await context.params;
  const job = await prisma.bpsPublishJob.findUnique({
    where: { id: jobId },
    select: {
      id: true,
      errorScreenshotPath: true,
    },
  });

  if (!job || !job.errorScreenshotPath) {
    return apiError("NOT_FOUND", "Screenshot error tidak ditemukan.", 404);
  }

  try {
    const absolutePath = resolveStoragePath(job.errorScreenshotPath);
    const fileBuffer = await fs.readFile(absolutePath);

    return new NextResponse(new Uint8Array(fileBuffer), {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Content-Length": String(fileBuffer.byteLength),
        "Content-Disposition": `inline; filename="${job.id}.png"`,
        "Cache-Control": "private, max-age=300",
      },
    });
  } catch {
    return apiError(
      "FILE_NOT_FOUND",
      "Berkas screenshot error fisik tidak ditemukan di storage.",
      404
    );
  }
}
