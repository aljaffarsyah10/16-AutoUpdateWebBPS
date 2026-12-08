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

export function parsePostsQueryLimit(rawLimit: string | null): number {
  if (!rawLimit) return 100;
  const parsed = Number(rawLimit);
  if (!Number.isFinite(parsed) || parsed < 1) return 100;
  return Math.max(1, Math.min(Math.floor(parsed), 200));
}

export async function GET(request: Request) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const url = new URL(request.url);
    const statusParam = url.searchParams.get("status");
    const queryParam = url.searchParams.get("q")?.trim();
    const take = parsePostsQueryLimit(url.searchParams.get("limit"));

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
