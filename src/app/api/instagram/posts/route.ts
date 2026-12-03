import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { apiError, apiOk } from "@/lib/api-response";
import { igSyncService } from "@/lib/services/ig-sync.service";
import type { IgFetchStatus } from "@/generated/prisma/enums";

const VALID_FETCH_STATUSES: IgFetchStatus[] = [
  "DISCOVERED",
  "DOWNLOADING",
  "DOWNLOADED",
  "FAILED_DOWNLOAD",
];

export async function GET(request: Request) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const url = new URL(request.url);
    const statusParam = url.searchParams.get("status");
    const queryParam = url.searchParams.get("q")?.trim();
    const limitParam = Number(url.searchParams.get("limit") || "50");
    const take = Number.isFinite(limitParam)
      ? Math.max(1, Math.min(limitParam, 100))
      : 50;

    const statusFilter =
      statusParam && VALID_FETCH_STATUSES.includes(statusParam as IgFetchStatus)
        ? (statusParam as IgFetchStatus)
        : undefined;

    const posts = await prisma.igPost.findMany({
      where: {
        ...(statusFilter ? { fetchStatus: statusFilter } : {}),
        ...(queryParam
          ? {
              OR: [
                { captionRaw: { contains: queryParam } },
                { shortcode: { contains: queryParam } },
              ],
            }
          : {}),
      },
      include: {
        mediaFiles: {
          orderBy: { slideIndex: "asc" },
        },
        publishJob: true,
      },
      orderBy: { publishedAt: "desc" },
      take,
    });

    return apiOk({
      posts,
      syncRunning: igSyncService.isRunning(),
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Gagal memuat daftar post IG.";
    return apiError("INTERNAL_ERROR", message, 500);
  }
}
