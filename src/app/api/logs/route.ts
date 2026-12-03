import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { apiError, apiOk } from "@/lib/api-response";
import type { ActivityStage, ActivityStatus } from "@/generated/prisma/enums";

const VALID_STAGES: ActivityStage[] = ["STAGE_1", "STAGE_2", "SYSTEM"];
const VALID_STATUSES: ActivityStatus[] = ["SUCCESS", "FAILED", "INFO"];

export async function GET(request: Request) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const url = new URL(request.url);
    const stageParam = url.searchParams.get("stage");
    const statusParam = url.searchParams.get("status");
    const pageRaw = Number(url.searchParams.get("page") || "1");
    const limitRaw = Number(url.searchParams.get("limit") || "25");

    const page = Number.isFinite(pageRaw) && pageRaw >= 1 ? Math.floor(pageRaw) : 1;
    const limit =
      Number.isFinite(limitRaw) && limitRaw >= 1
        ? Math.min(Math.floor(limitRaw), 100)
        : 25;

    const stageFilter =
      stageParam && VALID_STAGES.includes(stageParam as ActivityStage)
        ? (stageParam as ActivityStage)
        : undefined;

    const statusFilter =
      statusParam && VALID_STATUSES.includes(statusParam as ActivityStatus)
        ? (statusParam as ActivityStatus)
        : undefined;

    const where = {
      ...(stageFilter ? { stage: stageFilter } : {}),
      ...(statusFilter ? { status: statusFilter } : {}),
    };

    const [logs, total, errorScreenshots] = await Promise.all([
      prisma.activityLog.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.activityLog.count({ where }),
      prisma.bpsPublishJob.findMany({
        where: {
          errorScreenshotPath: { not: null },
        },
        orderBy: { updatedAt: "desc" },
        take: 20,
        select: {
          id: true,
          editedTitle: true,
          uploadStatus: true,
          errorMessage: true,
          errorScreenshotPath: true,
          updatedAt: true,
          igPost: {
            select: {
              shortcode: true,
            },
          },
        },
      }),
    ]);

    return apiOk({
      logs,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
      errorScreenshots,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Gagal memuat log aktivitas.";
    return apiError("INTERNAL_ERROR", message, 500);
  }
}
