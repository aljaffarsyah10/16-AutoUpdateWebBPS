import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { apiError, apiOk } from "@/lib/api-response";
import { fetchLatestBpsBerita } from "@/lib/adapters/bps-berita-checker";
import { getBpsSessionStatus } from "@/lib/adapters/bps-uploader";
import {
  getBpsUploadChannelStats,
  readBpsBeritaSnapshot,
} from "@/lib/services/bps-extension-sync.service";
import {
  formatWitaIsoDate,
  isDateAfterWitaCutoff,
} from "@/lib/services/month-filter";

export async function GET(request: Request) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const url = new URL(request.url);
    const sourceParam = url.searchParams.get("source");

    const [
      snapshot,
      sessionStatus,
      latestIgPost,
      latestPublishedJob,
      pendingJobs,
      uploadStats,
    ] =
      await Promise.all([
        readBpsBeritaSnapshot(),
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
        prisma.bpsPublishJob.findMany({
          where: {
            uploadStatus: {
              in: ["READY_FOR_REVIEW", "QUEUED_FOR_UPLOAD", "FAILED_UPLOAD"],
            },
          },
          include: {
            igPost: {
              select: { shortcode: true, publishedAt: true },
            },
          },
          orderBy: [{ newsDate: "asc" }, { createdAt: "asc" }],
          take: 50,
        }),
        getBpsUploadChannelStats(),
      ]);

    const buildCandidates = (cutoffDate: string | null) =>
      pendingJobs
        .filter((job) =>
          isDateAfterWitaCutoff(
            job.newsDate ?? job.igPost.publishedAt,
            cutoffDate
          )
        )
        .map((job) => ({
          jobId: job.id,
          shortcode: job.igPost.shortcode,
          title: job.editedTitle,
          category: job.category,
          newsDate: formatWitaIsoDate(job.newsDate ?? job.igPost.publishedAt),
          uploadStatus: job.uploadStatus,
        }));

    if (sourceParam !== "playwright" && snapshot && snapshot.items.length > 0) {
      return apiOk({
        ok: true,
        needsLogin: false,
        sourceType: "EXTENSION" as const,
        sourceUrl: snapshot.sourceUrl,
        checkedAt: snapshot.syncedAt,
        latestDate: snapshot.latestDate,
        items: snapshot.items,
        candidatesAfterCutoff: buildCandidates(snapshot.latestDate),
        uploadStats,
        message: `Menampilkan ${snapshot.items.length} berita terakhir dari Browser Extension (disinkronkan ${snapshot.syncedAt}).`,
        session: sessionStatus,
        localReference: {
          latestIgPost,
          latestPublishedJob,
        },
      });
    }

    if (sourceParam !== "playwright" && !sessionStatus.hasSession) {
      return apiOk({
        ok: false,
        needsLogin: true,
        sourceType: "EXTENSION" as const,
        sourceUrl: "https://web-be.apps.bps.go.id/berita",
        checkedAt: new Date().toISOString(),
        latestDate: null,
        items: [],
        candidatesAfterCutoff: [],
        uploadStats,
        message:
          "Belum ada data dari Browser Extension. Buka https://web-be.apps.bps.go.id/berita di browser yang sudah login lalu klik 'Ambil & Kirim 3 Berita' di popup extension.",
        session: sessionStatus,
        localReference: {
          latestIgPost,
          latestPublishedJob,
        },
      });
    }

    const remoteResult = await fetchLatestBpsBerita({ limit: 3 });

    return apiOk({
      ...remoteResult,
      sourceType: "PLAYWRIGHT" as const,
      candidatesAfterCutoff: buildCandidates(remoteResult.latestDate),
      uploadStats,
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
