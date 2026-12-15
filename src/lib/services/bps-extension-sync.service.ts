import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { encryptSecret } from "@/lib/crypto";
import { getSetting } from "@/lib/services/settings.service";
import { resolveStoragePath } from "@/lib/storage";
import {
  BPS_ACTIVITY_CATEGORIES,
  type BpsActivityCategory,
} from "@/lib/adapters/types";
import type { BpsBeritaRow } from "@/lib/adapters/bps-berita-checker";
import { compressJpgBufferToLimit } from "@/lib/services/image-processor";
import {
  formatWitaIsoDate,
  isDateAfterWitaCutoff,
} from "@/lib/services/month-filter";
import { translateIdToEn } from "@/lib/services/translator.service";

const EXTENSION_TOKEN_KEY = "bps_extension_token";
const SNAPSHOT_REL_PATH = "sessions/bps-berita-snapshot.json";
const MAX_EXTENSION_PHOTO_BYTES = 149 * 1024;

export function buildExtensionCorsHeaders(
  origin: string | null,
  methods = "GET, POST, OPTIONS"
): Record<string, string> {
  const allowOrigin =
    origin &&
    (origin.startsWith("chrome-extension://") ||
      origin.startsWith("moz-extension://") ||
      origin.startsWith("edge-extension://") ||
      origin.startsWith("http://localhost") ||
      origin.startsWith("http://127.0.0.1"))
      ? origin
      : "*";

  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": methods,
    "Access-Control-Allow-Headers": "Content-Type, x-extension-token",
  };
}

export const ExtensionBeritaItemSchema = z.object({
  no: z.string().trim().min(1).max(20),
  jenisKegiatan: z.string().trim().min(1).max(100),
  judul: z.string().trim().min(1).max(500),
  tanggal: z.string().trim().min(1).max(40),
});

export const ExtensionSyncPayloadSchema = z.object({
  sourceUrl: z
    .string()
    .trim()
    .url()
    .default("https://web-be.apps.bps.go.id/berita"),
  latestDate: z.string().trim().max(40).optional().nullable(),
  items: z.array(ExtensionBeritaItemSchema).min(1).max(10),
});

export type ExtensionSyncPayload = z.infer<typeof ExtensionSyncPayloadSchema>;

export interface BpsBeritaSnapshot {
  sourceUrl: string;
  latestDate: string | null;
  items: BpsBeritaRow[];
  syncedAt: string;
  syncedBy: "EXTENSION";
}

export function getDefaultSnapshotPath(): string {
  return resolveStoragePath(SNAPSHOT_REL_PATH);
}

export async function getOrCreateExtensionToken(
  db: typeof prisma = prisma
): Promise<string> {
  const existing = await getSetting(EXTENSION_TOKEN_KEY, "");
  if (existing.trim().length >= 16) {
    return existing.trim();
  }

  return regenerateExtensionToken(db);
}

export async function regenerateExtensionToken(
  db: typeof prisma = prisma
): Promise<string> {
  const token = crypto.randomBytes(24).toString("hex");
  await db.systemSetting.upsert({
    where: { key: EXTENSION_TOKEN_KEY },
    update: {
      value: encryptSecret(token),
      isEncrypted: true,
    },
    create: {
      key: EXTENSION_TOKEN_KEY,
      value: encryptSecret(token),
      isEncrypted: true,
    },
  });
  return token;
}

export function verifyExtensionTokenValue(
  provided: string,
  expected: string
): boolean {
  const a = Buffer.from(provided.trim(), "utf8");
  const b = Buffer.from(expected.trim(), "utf8");
  if (a.length === 0 || b.length === 0 || a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

export async function saveBpsBeritaSnapshot(
  snapshot: BpsBeritaSnapshot,
  snapshotPath: string = getDefaultSnapshotPath()
): Promise<void> {
  await fs.mkdir(path.dirname(snapshotPath), { recursive: true });
  await fs.writeFile(snapshotPath, JSON.stringify(snapshot, null, 2), "utf8");
}

export async function readBpsBeritaSnapshot(
  snapshotPath: string = getDefaultSnapshotPath()
): Promise<BpsBeritaSnapshot | null> {
  try {
    const raw = await fs.readFile(snapshotPath, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return null;
    const record = parsed as Record<string, unknown>;
    if (!Array.isArray(record.items)) return null;
    return {
      sourceUrl:
        typeof record.sourceUrl === "string"
          ? record.sourceUrl
          : "https://web-be.apps.bps.go.id/berita",
      latestDate:
        typeof record.latestDate === "string" ? record.latestDate : null,
      items: record.items.slice(0, 3) as BpsBeritaRow[],
      syncedAt:
        typeof record.syncedAt === "string"
          ? record.syncedAt
          : new Date().toISOString(),
      syncedBy: "EXTENSION",
    };
  } catch {
    return null;
  }
}

export async function handleExtensionSync(
  input: {
    providedToken: string;
    body: unknown;
  },
  deps?: {
    expectedToken?: string;
    snapshotPath?: string;
    db?: typeof prisma;
  }
): Promise<
  | {
      status: 200;
      snapshot: BpsBeritaSnapshot;
      reconciledCount: number;
      message: string;
    }
  | { status: 400 | 401; code: string; message: string; details?: unknown }
> {
  const db = deps?.db ?? prisma;
  const expectedToken =
    deps?.expectedToken ?? (await getOrCreateExtensionToken(db));

  if (!verifyExtensionTokenValue(input.providedToken, expectedToken)) {
    return {
      status: 401,
      code: "UNAUTHORIZED_EXTENSION",
      message: "Token extension tidak valid atau tidak cocok.",
    };
  }

  const parsed = ExtensionSyncPayloadSchema.safeParse(input.body);
  if (!parsed.success) {
    return {
      status: 400,
      code: "VALIDATION_ERROR",
      message: "Payload data berita dari extension tidak valid.",
      details: parsed.error.flatten(),
    };
  }

  const top3 = parsed.data.items.slice(0, 3);
  const latestDate = parsed.data.latestDate || top3[0]?.tanggal || null;
  const snapshot: BpsBeritaSnapshot = {
    sourceUrl: parsed.data.sourceUrl,
    latestDate,
    items: top3,
    syncedAt: new Date().toISOString(),
    syncedBy: "EXTENSION",
  };

  await saveBpsBeritaSnapshot(snapshot, deps?.snapshotPath);

  let reconciledCount = 0;
  try {
    const candidates = await db.bpsPublishJob.findMany({
      where: {
        uploadStatus: {
          in: ["READY_FOR_REVIEW", "QUEUED_FOR_UPLOAD", "FAILED_UPLOAD"],
        },
      },
      include: {
        igPost: { select: { publishedAt: true } },
      },
      take: 100,
    });

    const remoteTitleDateKeys = new Set(
      top3.map(
        (item) =>
          `${item.judul.trim().toLowerCase()}__${item.tanggal.trim().slice(0, 10)}`
      )
    );

    for (const job of candidates) {
      const jobDate = formatWitaIsoDate(job.newsDate ?? job.igPost.publishedAt);
      const key = `${job.editedTitle.trim().toLowerCase()}__${jobDate}`;
      if (remoteTitleDateKeys.has(key)) {
        await db.bpsPublishJob.update({
          where: { id: job.id },
          data: {
            uploadStatus: "PUBLISHED",
            bpsPublishedUrl: snapshot.sourceUrl,
            errorMessage: null,
          },
        });
        reconciledCount += 1;
      }
    }
  } catch {
    // Do not fail snapshot sync if reconciliation query is unavailable
  }

  await db.activityLog.create({
    data: {
      stage: "STAGE_2",
      action: "SYNC_BPS_BERITA_EXTENSION",
      status: "SUCCESS",
      message: `Extension mengirim ${top3.length} berita terakhir Web BPS (tanggal terbaru: ${latestDate ?? "-"}, rekonsiliasi: ${reconciledCount}).`,
      metadataJson: JSON.stringify({
        sourceUrl: snapshot.sourceUrl,
        latestDate: snapshot.latestDate,
        count: top3.length,
        reconciledCount,
        syncedAt: snapshot.syncedAt,
      }),
    },
  });

  return {
    status: 200,
    snapshot,
    reconciledCount,
    message: `Berhasil menyimpan ${top3.length} berita terakhir dari Browser Extension${reconciledCount > 0 ? ` (${reconciledCount} job lokal otomatis ditandai PUBLISHED)` : ""}.`,
  };
}

function normalizeBpsCategory(category: string): BpsActivityCategory {
  if ((BPS_ACTIVITY_CATEGORIES as readonly string[]).includes(category)) {
    return category as BpsActivityCategory;
  }
  return "Statistik Lain";
}

export interface ExtensionMediaSlide {
  id: string;
  slideIndex: number;
  fileName: string;
  isPrimary: boolean;
}

export interface ExtensionUploadQueueItem {
  jobId: string;
  shortcode: string;
  category: BpsActivityCategory;
  newsDate: string;
  title: string;
  content: string;
  titleEn: string;
  contentEn: string;
  tags: string;
  uploadStatus: string;
  primaryMediaFileId: string;
  primaryFileName: string;
  mediaSlides: ExtensionMediaSlide[];
  duplicateWarning: boolean;
}

export async function getExtensionUploadQueue(
  input: {
    providedToken: string;
    includePublished?: boolean;
    ignoreCutoff?: boolean;
  },
  deps?: {
    expectedToken?: string;
    snapshot?: BpsBeritaSnapshot | null;
    db?: typeof prisma;
    translateFn?: typeof translateIdToEn;
  }
): Promise<
  | {
      status: 200;
      cutoffDate: string | null;
      items: ExtensionUploadQueueItem[];
    }
  | { status: 401; code: string; message: string }
> {
  const db = deps?.db ?? prisma;
  const expectedToken =
    deps?.expectedToken ?? (await getOrCreateExtensionToken(db));

  if (!verifyExtensionTokenValue(input.providedToken, expectedToken)) {
    return {
      status: 401,
      code: "UNAUTHORIZED_EXTENSION",
      message: "Token extension tidak valid atau tidak cocok.",
    };
  }

  const snapshot =
    deps?.snapshot !== undefined
      ? deps.snapshot
      : await readBpsBeritaSnapshot();
  const cutoffDate = input.ignoreCutoff ? null : (snapshot?.latestDate ?? null);
  const translateFn = deps?.translateFn ?? translateIdToEn;

  if (!deps?.db) {
    await backfillMissingJobNewsDates(db).catch(() => 0);
  }

  const statuses: Array<
    "READY_FOR_REVIEW" | "QUEUED_FOR_UPLOAD" | "FAILED_UPLOAD" | "PUBLISHED"
  > = ["READY_FOR_REVIEW", "QUEUED_FOR_UPLOAD", "FAILED_UPLOAD"];
  if (input.includePublished) {
    statuses.push("PUBLISHED");
  }

  const jobs = await db.bpsPublishJob.findMany({
    where: {
      uploadStatus: {
        in: statuses,
      },
    },
    include: {
      igPost: {
        include: {
          mediaFiles: {
            orderBy: { slideIndex: "asc" },
          },
        },
      },
    },
    orderBy: [{ createdAt: "desc" }],
    take: 200,
  });

  const sortedJobs = [...jobs].sort((a, b) => {
    const aTime = (a.newsDate ?? a.igPost.publishedAt).getTime();
    const bTime = (b.newsDate ?? b.igPost.publishedAt).getTime();
    return aTime - bTime;
  });

  const items: ExtensionUploadQueueItem[] = [];
  const snapshotTitles = new Set(
    (snapshot?.items ?? []).map((item) => item.judul.trim().toLowerCase())
  );

  for (const job of sortedJobs) {
    const effectiveDate = job.newsDate ?? job.igPost.publishedAt;
    if (!isDateAfterWitaCutoff(effectiveDate, cutoffDate)) {
      continue;
    }

    const primaryMedia =
      job.igPost.mediaFiles.find((mf) => mf.isPrimary) ??
      job.igPost.mediaFiles[0];
    if (!primaryMedia) {
      continue;
    }

    let titleEn = job.editedTitleEn?.trim() || "";
    let contentEn = job.editedContentEn?.trim() || "";
    if (!titleEn || !contentEn) {
      const translated = await translateFn({
        title: job.editedTitle,
        content: job.editedContent,
      }).catch(() => ({ ok: false as const, titleEn: "", contentEn: "" }));
      if (translated.ok) {
        if (!titleEn && translated.titleEn) titleEn = translated.titleEn;
        if (!contentEn && translated.contentEn) contentEn = translated.contentEn;
        if (titleEn && contentEn) {
          await db.bpsPublishJob
            .update({
              where: { id: job.id },
              data: { editedTitleEn: titleEn, editedContentEn: contentEn },
            })
            .catch(() => undefined);
        }
      }
    }

    const mediaSlides: ExtensionMediaSlide[] = job.igPost.mediaFiles.map(
      (mf, idx) => ({
        id: mf.id,
        slideIndex: typeof mf.slideIndex === "number" ? mf.slideIndex : idx,
        fileName: mf.fileName,
        isPrimary: Boolean(mf.isPrimary),
      })
    );
    const duplicateWarning = snapshotTitles.has(
      job.editedTitle.trim().toLowerCase()
    );

    items.push({
      jobId: job.id,
      shortcode: job.igPost.shortcode,
      category: normalizeBpsCategory(job.category),
      newsDate: formatWitaIsoDate(effectiveDate),
      title: job.editedTitle.slice(0, 255),
      content: job.editedContent,
      titleEn: (titleEn || job.editedTitle).slice(0, 255),
      contentEn: contentEn || job.editedContent,
      tags: (job.tags ?? "").slice(0, 100),
      uploadStatus: job.uploadStatus,
      primaryMediaFileId: primaryMedia.id,
      primaryFileName: primaryMedia.fileName,
      mediaSlides,
      duplicateWarning,
    });
  }

  return {
    status: 200,
    cutoffDate,
    items,
  };
}

export async function readExtensionMediaBuffer(
  input: { providedToken: string; mediaFileId: string },
  deps?: {
    expectedToken?: string;
    db?: typeof prisma;
    resolvePathFn?: typeof resolveStoragePath;
  }
): Promise<
  | { status: 200; buffer: Buffer; fileName: string }
  | { status: 401 | 404; code: string; message: string }
> {
  const db = deps?.db ?? prisma;
  const expectedToken =
    deps?.expectedToken ?? (await getOrCreateExtensionToken(db));

  if (!verifyExtensionTokenValue(input.providedToken, expectedToken)) {
    return {
      status: 401,
      code: "UNAUTHORIZED_EXTENSION",
      message: "Token extension tidak valid atau tidak cocok.",
    };
  }

  const media = await db.igMediaFile.findUnique({
    where: { id: input.mediaFileId },
    select: { id: true, fileName: true, filePath: true },
  });

  if (!media) {
    return {
      status: 404,
      code: "NOT_FOUND",
      message: "File media tidak ditemukan.",
    };
  }

  const resolveFn = deps?.resolvePathFn ?? resolveStoragePath;
  const absPath = resolveFn(media.filePath);

  let rawBuffer: Buffer;
  try {
    rawBuffer = await fs.readFile(absPath);
  } catch {
    return {
      status: 404,
      code: "FILE_MISSING",
      message: "Berkas gambar fisik tidak ditemukan di storage.",
    };
  }

  let finalBuffer = rawBuffer;
  if (rawBuffer.byteLength > MAX_EXTENSION_PHOTO_BYTES) {
    const compressed = await compressJpgBufferToLimit(rawBuffer, 149);
    finalBuffer = compressed.buffer;
  }

  return {
    status: 200,
    buffer: finalBuffer,
    fileName: media.fileName,
  };
}

export const ExtensionUploadResultSchema = z.object({
  jobId: z.string().trim().min(1),
  status: z.enum(["PUBLISHED", "FAILED_UPLOAD"]),
  bpsPublishedUrl: z.string().trim().url().optional().nullable(),
  errorMessage: z.string().trim().max(500).optional().nullable(),
});

export async function handleExtensionUploadResult(
  input: { providedToken: string; body: unknown },
  deps?: {
    expectedToken?: string;
    db?: typeof prisma;
  }
): Promise<
  | { status: 200; message: string }
  | { status: 400 | 401 | 404; code: string; message: string; details?: unknown }
> {
  const db = deps?.db ?? prisma;
  const expectedToken =
    deps?.expectedToken ?? (await getOrCreateExtensionToken(db));

  if (!verifyExtensionTokenValue(input.providedToken, expectedToken)) {
    return {
      status: 401,
      code: "UNAUTHORIZED_EXTENSION",
      message: "Token extension tidak valid atau tidak cocok.",
    };
  }

  const parsed = ExtensionUploadResultSchema.safeParse(input.body);
  if (!parsed.success) {
    return {
      status: 400,
      code: "VALIDATION_ERROR",
      message: "Payload hasil upload extension tidak valid.",
      details: parsed.error.flatten(),
    };
  }

  const existing = await db.bpsPublishJob.findUnique({
    where: { id: parsed.data.jobId },
    select: { id: true },
  });
  if (!existing) {
    return {
      status: 404,
      code: "NOT_FOUND",
      message: "Job upload tidak ditemukan.",
    };
  }

  await db.bpsPublishJob.update({
    where: { id: parsed.data.jobId },
    data: {
      uploadStatus: parsed.data.status,
      ...(parsed.data.status === "PUBLISHED"
        ? {
            bpsPublishedUrl:
              parsed.data.bpsPublishedUrl ??
              "https://web-be.apps.bps.go.id/berita",
            errorMessage: null,
          }
        : {
            errorMessage:
              parsed.data.errorMessage ?? "Upload melalui extension gagal.",
          }),
    },
  });

  await db.activityLog.create({
    data: {
      stage: "STAGE_2",
      action: "UPLOAD_BPS_EXTENSION",
      status: parsed.data.status === "PUBLISHED" ? "SUCCESS" : "FAILED",
      message:
        parsed.data.status === "PUBLISHED"
          ? `Job ${parsed.data.jobId} berhasil diunggah ke Web BPS via Browser Extension.`
          : `Job ${parsed.data.jobId} gagal diunggah via Browser Extension: ${parsed.data.errorMessage ?? "-"}`,
      metadataJson: JSON.stringify(parsed.data),
    },
  });

  return {
    status: 200,
    message: "Status hasil upload dari extension berhasil disimpan.",
  };
}

export async function backfillMissingJobNewsDates(
  db: typeof prisma = prisma
): Promise<number> {
  const nullJobs = await db.bpsPublishJob.findMany({
    where: { newsDate: null },
    select: {
      id: true,
      igPost: { select: { publishedAt: true } },
    },
    take: 200,
  });

  let updatedCount = 0;
  for (const job of nullJobs) {
    if (!job.igPost?.publishedAt) continue;
    await db.bpsPublishJob.update({
      where: { id: job.id },
      data: { newsDate: job.igPost.publishedAt },
    });
    updatedCount += 1;
  }
  return updatedCount;
}

export async function resetJobToReadyForReview(
  jobId: string,
  db: typeof prisma = prisma
): Promise<
  | { status: 200; message: string }
  | { status: 404; code: string; message: string }
> {
  const existing = await db.bpsPublishJob.findUnique({
    where: { id: jobId },
    select: { id: true, uploadStatus: true },
  });
  if (!existing) {
    return {
      status: 404,
      code: "NOT_FOUND",
      message: "Job tidak ditemukan.",
    };
  }

  await db.bpsPublishJob.update({
    where: { id: jobId },
    data: {
      uploadStatus: "READY_FOR_REVIEW",
      errorMessage: null,
      errorScreenshotPath: null,
    },
  });

  await db.activityLog.create({
    data: {
      stage: "STAGE_2",
      action: "RESET_TO_REVIEW",
      status: "INFO",
      message: `Job ${jobId} (sebelumnya ${existing.uploadStatus}) dikembalikan ke READY_FOR_REVIEW.`,
      metadataJson: JSON.stringify({
        jobId,
        previousStatus: existing.uploadStatus,
      }),
    },
  });

  return {
    status: 200,
    message: "Konten dikembalikan ke status Perlu Review.",
  };
}

export async function translateMissingJobs(
  db: typeof prisma = prisma,
  translateFn: typeof translateIdToEn = translateIdToEn
): Promise<{
  totalMissing: number;
  translatedCount: number;
  usedFallbackCount: number;
}> {
  const jobs = await db.bpsPublishJob.findMany({
    where: {
      uploadStatus: {
        in: ["READY_FOR_REVIEW", "QUEUED_FOR_UPLOAD", "FAILED_UPLOAD"],
      },
    },
    select: {
      id: true,
      editedTitle: true,
      editedContent: true,
      editedTitleEn: true,
      editedContentEn: true,
    },
    take: 100,
  });

  const missingJobs = jobs.filter(
    (j) => !j.editedTitleEn?.trim() || !j.editedContentEn?.trim()
  );

  let translatedCount = 0;
  let usedFallbackCount = 0;

  for (const job of missingJobs) {
    const res = await translateFn({
      title: job.editedTitle,
      content: job.editedContent,
    }).catch(() => ({ ok: false as const, titleEn: "", contentEn: "", provider: undefined }));

    if (res.ok && res.titleEn && res.contentEn) {
      await db.bpsPublishJob.update({
        where: { id: job.id },
        data: {
          editedTitleEn: job.editedTitleEn?.trim() || res.titleEn,
          editedContentEn: job.editedContentEn?.trim() || res.contentEn,
        },
      });
      translatedCount += 1;
      if (res.provider === "offline_fallback") {
        usedFallbackCount += 1;
      }
    }
  }

  return {
    totalMissing: missingJobs.length,
    translatedCount,
    usedFallbackCount,
  };
}

export async function getBpsUploadChannelStats(
  db: typeof prisma = prisma
): Promise<{
  totalPublishedCount: number;
  extensionPublishedCount: number;
  playwrightOrOtherCount: number;
}> {
  const [totalPublishedCount, extensionPublishedCount] = await Promise.all([
    db.bpsPublishJob.count({ where: { uploadStatus: "PUBLISHED" } }),
    db.activityLog.count({
      where: {
        action: "UPLOAD_BPS_EXTENSION",
        status: "SUCCESS",
      },
    }),
  ]);

  const cappedExtension = Math.min(extensionPublishedCount, totalPublishedCount);
  return {
    totalPublishedCount,
    extensionPublishedCount: cappedExtension,
    playwrightOrOtherCount: Math.max(0, totalPublishedCount - cappedExtension),
  };
}
