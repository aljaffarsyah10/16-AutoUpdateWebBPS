import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { apiError, apiOk } from "@/lib/api-response";
import { fetchLatestBpsBerita } from "@/lib/adapters/bps-berita-checker";
import { getBpsSessionStatus } from "@/lib/adapters/bps-uploader";

export async function GET() {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const [remoteResult, sessionStatus, latestIgPost, latestPublishedJob] =
      await Promise.all([
        fetchLatestBpsBerita({ limit: 3 }),
        getBpsSessionStatus(),
        prisma.igPost.findFirst({
          where: { fetchStatus: "DOWNLOADED" },
          orderBy: { publishedAt: "desc" },
          select: {
            shortcode: true,
            publishedAt: true,
            captionRaw: true,
          },
        }),
        prisma.bpsPublishJob.findFirst({
          where: { uploadStatus: "PUBLISHED" },
          orderBy: { updatedAt: "desc" },
          select: {
            editedTitle: true,
            newsDate: true,
            updatedAt: true,
          },
        }),
      ]);

    return apiOk({
      ...remoteResult,
      session: sessionStatus,
      localReference: {
        latestIgPost,
        latestPublishedJob,
      },
    });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Gagal memeriksa berita terakhir Web BPS.";
    return apiError("BPS_BERITA_CHECK_ERROR", message, 500);
  }
}
