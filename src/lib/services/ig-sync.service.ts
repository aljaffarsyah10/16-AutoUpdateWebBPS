import fs from "node:fs/promises";
import { prisma } from "@/lib/prisma";
import type {
  IgFetchDiagnostics,
  IgFetchOptions,
  IgFetchedPost,
  IIgFetcherAdapter,
} from "@/lib/adapters/types";
import { PlaywrightIgFetcher } from "@/lib/adapters/ig-fetcher";
import { processImageToJpg } from "@/lib/services/image-processor";
import { inferBpsCategory, parseCaption } from "@/lib/services/caption-parser";
import {
  formatUtcDateKey,
  formatWitaDateKey,
  isDateInMonth,
  isDateInWitaRange,
  parseMonthRange,
  parseWitaDateRange,
} from "@/lib/services/month-filter";
import {
  getSetting,
  getSettingBoolean,
  getSettingNumber,
} from "@/lib/services/settings.service";
import {
  computeBufferSha256,
  findSameDateFilesInStorage,
  hasFileOnDisk,
  resolveStoragePath,
} from "@/lib/storage";

export interface IgSyncOptions {
  mode?: "recent" | "month" | "range";
  month?: string;
  since?: string;
  until?: string;
  force?: boolean;
  skipQueueTrigger?: boolean;
}

export interface IgSyncSummary {
  started: boolean;
  alreadyRunning: boolean;
  discoveredCount: number;
  downloadedCount: number;
  skippedCount: number;
  failedCount: number;
  message: string;
}

export interface DeleteIgPostResult {
  ok: boolean;
  statusCode?: number;
  message: string;
  deletedFilesCount: number;
}

const globalForSync = globalThis as unknown as {
  igSyncRunning?: boolean;
};

async function downloadImageBuffer(url: string): Promise<Buffer> {
  const response = await fetch(url, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
    },
    signal: AbortSignal.timeout(30000),
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status} saat mengunduh media.`);
  }

  const arrayBuffer = await response.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

async function removeStorageFiles(relativePaths: string[]): Promise<number> {
  let deletedCount = 0;
  for (const relPath of relativePaths) {
    try {
      const absPath = resolveStoragePath(relPath);
      await fs.unlink(absPath);
      deletedCount += 1;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code;
      if (code !== "ENOENT") {
        throw error;
      }
    }
  }
  return deletedCount;
}

export interface IgSyncSettingsReader {
  getSetting(key: string, defaultValue?: string): Promise<string>;
  getSettingNumber(key: string, defaultValue: number): Promise<number>;
  getSettingBoolean(key: string, defaultValue: boolean): Promise<boolean>;
}

export interface IgSyncServiceDeps {
  db?: typeof prisma;
  settings?: IgSyncSettingsReader;
  onFullAutoQueued?: () => Promise<unknown>;
}

export class IgSyncService {
  private readonly adapter: IIgFetcherAdapter;
  private readonly db: typeof prisma;
  private readonly settings: IgSyncSettingsReader;
  private readonly onFullAutoQueued: () => Promise<unknown>;

  constructor(adapter?: IIgFetcherAdapter, deps?: IgSyncServiceDeps) {
    this.adapter = adapter ?? new PlaywrightIgFetcher();
    this.db = deps?.db ?? prisma;
    this.settings = deps?.settings ?? {
      getSetting,
      getSettingNumber,
      getSettingBoolean,
    };
    this.onFullAutoQueued =
      deps?.onFullAutoQueued ??
      (async () => {
        const { bpsQueueService } = await import(
          "@/lib/services/bps-queue.service"
        );
        return bpsQueueService.processQueue();
      });
  }

  isRunning(): boolean {
    return Boolean(globalForSync.igSyncRunning);
  }

  async syncNow(options?: IgSyncOptions): Promise<IgSyncSummary> {
    if (globalForSync.igSyncRunning) {
      return {
        started: false,
        alreadyRunning: true,
        discoveredCount: 0,
        downloadedCount: 0,
        skippedCount: 0,
        failedCount: 0,
        message: "Sinkronisasi Instagram sedang berjalan.",
      };
    }

    globalForSync.igSyncRunning = true;
    return this.executeSync(options);
  }

  async startSyncInBackground(
    options?: IgSyncOptions
  ): Promise<IgSyncSummary> {
    if (globalForSync.igSyncRunning) {
      return {
        started: false,
        alreadyRunning: true,
        discoveredCount: 0,
        downloadedCount: 0,
        skippedCount: 0,
        failedCount: 0,
        message: "Sinkronisasi Instagram sedang berjalan.",
      };
    }

    globalForSync.igSyncRunning = true;
    void this.executeSync(options).catch((error) => {
      console.error("Background IG sync error:", error);
    });

    const modeLabel =
      options?.mode === "month" && options.month
        ? ` (${options.month})`
        : options?.mode === "range" && options.since && options.until
          ? ` (${options.since}..${options.until})`
          : "";
    return {
      started: true,
      alreadyRunning: false,
      discoveredCount: 0,
      downloadedCount: 0,
      skippedCount: 0,
      failedCount: 0,
      message: `Sinkronisasi Instagram${modeLabel} dimulai di latar belakang.`,
    };
  }

  private async executeSync(options?: IgSyncOptions): Promise<IgSyncSummary> {
    const mode = options?.mode ?? "recent";
    const month = options?.month;
    const since = options?.since;
    const until = options?.until;
    const force = Boolean(options?.force);

    let discoveredCount = 0;
    let downloadedCount = 0;
    let skippedCount = 0;
    let failedCount = 0;

    try {
      if (mode === "month") {
        if (!month) {
          throw new Error(
            "Parameter month (YYYY-MM) wajib diisi untuk mode month."
          );
        }
        parseMonthRange(month);
      } else if (mode === "range") {
        if (!since || !until) {
          throw new Error(
            "Parameter since dan until (YYYY-MM-DD) wajib diisi untuk mode range."
          );
        }
        parseWitaDateRange(since, until);
      }

      const username = await this.settings.getSetting(
        "ig_target_username",
        process.env.DEFAULT_IG_USERNAME || "bps_sitaro"
      );
      const limit = await this.settings.getSettingNumber("ig_fetch_limit", 10);
      const videoHandling = await this.settings.getSetting(
        "ig_video_handling",
        "THUMBNAIL_ONLY"
      );
      const includeVideoThumbnail =
        videoHandling !== "SKIP" && videoHandling !== "SKIP_VIDEO";
      const rawSessionCookie = await this.settings.getSetting(
        "ig_session_cookie",
        ""
      );
      const sessionCookie = rawSessionCookie.trim() || undefined;

      let adapterDiag: IgFetchDiagnostics | undefined;
      const fetchOptions: IgFetchOptions & {
        month?: string;
        since?: string;
        until?: string;
        sessionCookie?: string;
      } = {
        username,
        limit,
        includeVideoThumbnail,
        ...(mode === "month" && month ? { month } : {}),
        ...(mode === "range" && since && until ? { since, until } : {}),
        ...(sessionCookie ? { sessionCookie } : {}),
        onDiagnostics: (diag) => {
          adapterDiag = diag;
        },
      };

      const fetchedPosts = await this.adapter.fetchRecentPosts(fetchOptions);
      const posts =
        mode === "month" && month
          ? fetchedPosts.filter((p) => isDateInMonth(p.publishedAt, month))
          : mode === "range" && since && until
            ? fetchedPosts.filter((p) =>
                isDateInWitaRange(p.publishedAt, since, until)
              )
            : fetchedPosts;

      discoveredCount = posts.length;
      const sameDateHashCache = new Map<string, Set<string>>();

      for (const fetched of posts) {
        const existing = await this.db.igPost.findUnique({
          where: { igPostId: fetched.igPostId },
          include: { mediaFiles: true },
        });

        if (
          !force &&
          existing &&
          existing.fetchStatus === "DOWNLOADED" &&
          existing.mediaFiles.length > 0
        ) {
          const allFilesExist = (
            await Promise.all(
              existing.mediaFiles.map((mf) => hasFileOnDisk(mf.filePath))
            )
          ).every(Boolean);

          if (allFilesExist) {
            skippedCount += 1;
            continue;
          }
        }

        if (existing && existing.mediaFiles.length > 0) {
          await removeStorageFiles(
            existing.mediaFiles.map((mf) => mf.filePath)
          );
        }

        const outcome = await this.processPostWithDedup(fetched, {
          force,
          existedBefore: Boolean(existing),
          sameDateHashCache,
        });

        if (outcome === "downloaded") {
          downloadedCount += 1;
        } else if (outcome === "skipped") {
          skippedCount += 1;
        } else {
          failedCount += 1;
        }
      }

      const sortedTimestamps = fetchedPosts
        .map((p) => p.publishedAt.getTime())
        .filter((ts) => Number.isFinite(ts) && ts > 0)
        .sort((a, b) => a - b);
      const totalInterceptedCount =
        adapterDiag?.totalInterceptedCount ?? fetchedPosts.length;
      const oldestDate =
        sortedTimestamps.length > 0
          ? new Date(sortedTimestamps[0])
          : (adapterDiag?.oldestFetchedAt ?? null);
      const newestDate =
        sortedTimestamps.length > 0
          ? new Date(sortedTimestamps[sortedTimestamps.length - 1])
          : (adapterDiag?.newestFetchedAt ?? null);
      const oldestFetchedAt = oldestDate ? oldestDate.toISOString() : null;
      const newestFetchedAt = newestDate ? newestDate.toISOString() : null;

      const modeLabel = mode === "month" && month ? ` (${month})` : "";
      const stopReason = adapterDiag?.stopReason;
      const hasSessionCookie =
        adapterDiag?.hasSessionCookie ?? Boolean(sessionCookie);
      const scrollIterations = adapterDiag?.scrollIterations ?? 0;
      const mayNeedCookie =
        !hasSessionCookie &&
        (stopReason === "STAGNANT_SCROLL" ||
          stopReason === "LOGIN_WALL" ||
          stopReason === "MAX_ITERATIONS");
      const cookieHint = mayNeedCookie
        ? " Instagram membatasi akses tanpa login maksimal 12 post. Isi ig_session_cookie (cookie sessionid IG yang sedang login) di halaman Settings agar bisa mengambil hingga 50 post atau 1 bulan penuh."
        : "";
      const stopReasonNote = stopReason ? ` [${stopReason}]` : "";

      let message: string;
      if (discoveredCount === 0) {
        if (mode === "month" && month) {
          if (totalInterceptedCount === 0) {
            message = `Sync @${username}${modeLabel}: Tidak ada post yang ditemukan dari Instagram (0 post ter-intercept).${stopReasonNote} Periksa koneksi atau ig_session_cookie di Settings.`;
          } else {
            const oldestStr = oldestDate
              ? oldestDate.toISOString().slice(0, 10)
              : "?";
            const newestStr = newestDate
              ? newestDate.toISOString().slice(0, 10)
              : "?";
            message = `Sync @${username} (${month}): 0 post ditemukan pada bulan ${month} (${totalInterceptedCount} post ter-intercept berada di rentang ${oldestStr} s.d. ${newestStr}).${stopReasonNote}${cookieHint}`;
          }
        } else {
          message = `Sync @${username}: Tidak ada post yang ditemukan dari Instagram (0 post ter-intercept).${stopReasonNote}${cookieHint}`;
        }
      } else {
        const partialRecentNote =
          mode === "recent" &&
          discoveredCount < limit &&
          stopReason &&
          stopReason !== "REACHED_LIMIT"
            ? ` (terambil ${discoveredCount}/${limit}${stopReasonNote}${cookieHint})`
            : "";
        message = `Sync @${username}${modeLabel}: ${downloadedCount} diunduh, ${skippedCount} dilewati, ${failedCount} gagal.${partialRecentNote}`;
      }

      const isBlockedByMissingCookie =
        mayNeedCookie && discoveredCount === 0 && mode === "month";

      await this.db.activityLog.create({
        data: {
          stage: "STAGE_1",
          action: "SYNC_INSTAGRAM",
          status:
            (failedCount > 0 && downloadedCount === 0) ||
            isBlockedByMissingCookie
              ? "FAILED"
              : "SUCCESS",
          message,
          metadataJson: JSON.stringify({
            username,
            mode,
            month: month ?? null,
            force,
            limit,
            totalInterceptedCount,
            filteredOutCount: totalInterceptedCount - posts.length,
            oldestFetchedAt,
            newestFetchedAt,
            discoveredCount,
            downloadedCount,
            skippedCount,
            failedCount,
            stopReason: stopReason ?? null,
            hasSessionCookie,
            scrollIterations,
          }),
        },
      });

      if (downloadedCount > 0 && !options?.skipQueueTrigger) {
        const publishMode = await this.settings.getSetting(
          "publish_mode",
          "SEMI_AUTO"
        );
        if (publishMode === "FULL_AUTO") {
          try {
            await this.onFullAutoQueued();
          } catch (queueError) {
            console.error(
              "Gagal memproses antrean upload BPS setelah sync FULL_AUTO:",
              queueError
            );
          }
        }
      }

      return {
        started: true,
        alreadyRunning: false,
        discoveredCount,
        downloadedCount,
        skippedCount,
        failedCount,
        message,
      };
    } catch (error) {
      const rawErrorMessage =
        error instanceof Error ? error.message : "Gagal sinkronisasi Instagram.";
      const isLoginWall = /NEEDS_LOGIN_COOKIE|login/i.test(rawErrorMessage);
      const errorMessage =
        isLoginWall && !rawErrorMessage.includes("NEEDS_LOGIN_COOKIE")
          ? `NEEDS_LOGIN_COOKIE: ${rawErrorMessage}`
          : rawErrorMessage;

      await this.db.activityLog.create({
        data: {
          stage: "STAGE_1",
          action: "SYNC_INSTAGRAM",
          status: "FAILED",
          message: errorMessage,
          metadataJson: JSON.stringify({
            mode,
            month: month ?? null,
            force,
            discoveredCount,
            downloadedCount,
            skippedCount,
            failedCount: failedCount + 1,
            needsLoginCookie: isLoginWall,
          }),
        },
      });

      return {
        started: true,
        alreadyRunning: false,
        discoveredCount,
        downloadedCount,
        skippedCount,
        failedCount: failedCount + 1,
        message: errorMessage,
      };
    } finally {
      globalForSync.igSyncRunning = false;
    }
  }

  async processSinglePost(fetched: IgFetchedPost): Promise<boolean> {
    const outcome = await this.processPostWithDedup(fetched, { force: true });
    return outcome === "downloaded";
  }

  private async processPostWithDedup(
    fetched: IgFetchedPost,
    options?: {
      force?: boolean;
      existedBefore?: boolean;
      sameDateHashCache?: Map<string, Set<string>>;
    }
  ): Promise<"downloaded" | "skipped" | "failed"> {
    const force = Boolean(options?.force);
    const existedBefore = Boolean(options?.existedBefore);

    const witaDateKey = formatWitaDateKey(fetched.publishedAt);
    let existingSameDateHashes = options?.sameDateHashCache?.get(witaDateKey);

    if (!existingSameDateHashes) {
      existingSameDateHashes = new Set<string>();
      if (!force) {
        const sameDateFiles = new Set<string>(
          await findSameDateFilesInStorage(fetched.publishedAt)
        );
        if (witaDateKey !== formatUtcDateKey(fetched.publishedAt)) {
          const witaShifted = new Date(
            fetched.publishedAt.getTime() + 8 * 60 * 60 * 1000
          );
          for (const relPath of await findSameDateFilesInStorage(witaShifted)) {
            sameDateFiles.add(relPath);
          }
        }
        for (const relPath of sameDateFiles) {
          try {
            const abs = resolveStoragePath(relPath);
            const buf = await fs.readFile(abs);
            existingSameDateHashes.add(computeBufferSha256(buf));
          } catch {
            // Ignore missing/unreadable files
          }
        }
      }
      options?.sameDateHashCache?.set(witaDateKey, existingSameDateHashes);
    }

    const post = await this.db.igPost.upsert({
      where: { igPostId: fetched.igPostId },
      update: {
        captionRaw: fetched.captionRaw,
        mediaType: fetched.mediaType,
        mediaCount: fetched.mediaUrls.length,
        publishedAt: fetched.publishedAt,
        fetchStatus: "DOWNLOADING",
        errorMessage: null,
      },
      create: {
        igPostId: fetched.igPostId,
        shortcode: fetched.shortcode,
        permalink: fetched.permalink,
        captionRaw: fetched.captionRaw,
        mediaType: fetched.mediaType,
        mediaCount: fetched.mediaUrls.length,
        publishedAt: fetched.publishedAt,
        fetchStatus: "DOWNLOADING",
      },
    });

    try {
      const maxSizeKb = Math.min(
        await this.settings.getSettingNumber("jpg_max_size_kb", 149),
        149
      );

      // Clean previous partial files if retrying
      await this.db.igMediaFile.deleteMany({ where: { igPostId: post.id } });

      let savedSlidesCount = 0;

      for (let i = 0; i < fetched.mediaUrls.length; i += 1) {
        const slideIndex = i + 1;
        const rawBuffer = await downloadImageBuffer(fetched.mediaUrls[i]);
        const processed = await processImageToJpg(rawBuffer, {
          publishedAt: fetched.publishedAt,
          shortcode: fetched.shortcode,
          slideIndex,
          captionRaw: fetched.captionRaw,
          maxSizeKb,
        });

        const processedBuffer = await fs.readFile(processed.absolutePath);
        const contentHash = computeBufferSha256(processedBuffer);

        if (!force && existingSameDateHashes.has(contentHash)) {
          await fs.rm(processed.absolutePath, { force: true });
          continue;
        }

        existingSameDateHashes.add(contentHash);
        savedSlidesCount += 1;

        await this.db.igMediaFile.create({
          data: {
            igPostId: post.id,
            slideIndex,
            fileName: processed.fileName,
            filePath: processed.relativePath,
            fileSize: processed.fileSize,
            width: processed.width,
            height: processed.height,
            isPrimary: savedSlidesCount === 1,
            contentHash,
          },
        });
      }

      if (savedSlidesCount === 0) {
        if (!existedBefore) {
          await this.db.igPost.delete({ where: { id: post.id } });
        } else {
          await this.db.igPost.update({
            where: { id: post.id },
            data: {
              fetchStatus: "FAILED_DOWNLOAD",
              errorMessage:
                "Semua media dilewati karena duplikat pada tanggal yang sama.",
            },
          });
        }
        return "skipped";
      }

      await this.db.igPost.update({
        where: { id: post.id },
        data: {
          fetchStatus: "DOWNLOADED",
          errorMessage: null,
        },
      });

      await this.ensurePublishJobForPost(
        post.id,
        fetched.captionRaw,
        fetched.publishedAt
      );
      return "downloaded";
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : "Gagal mengunduh media JPG.";
      await this.db.igPost.update({
        where: { id: post.id },
        data: {
          fetchStatus: "FAILED_DOWNLOAD",
          errorMessage,
        },
      });
      return "failed";
    }
  }

  async retryPostDownload(igPostDbId: string): Promise<{
    ok: boolean;
    message: string;
  }> {
    const post = await this.db.igPost.findUnique({
      where: { id: igPostDbId },
      include: { mediaFiles: true },
    });

    if (!post) {
      return { ok: false, message: "Post Instagram tidak ditemukan." };
    }

    const username = await this.settings.getSetting(
      "ig_target_username",
      process.env.DEFAULT_IG_USERNAME || "bps_sitaro"
    );
    const videoHandling = await this.settings.getSetting(
      "ig_video_handling",
      "THUMBNAIL_ONLY"
    );
    const rawSessionCookie = await this.settings.getSetting(
      "ig_session_cookie",
      ""
    );
    const sessionCookie = rawSessionCookie.trim() || undefined;

    const witaKey = formatWitaDateKey(post.publishedAt);
    const month = `${witaKey.slice(0, 4)}-${witaKey.slice(4, 6)}`;

    const includeVideoThumbnail =
      videoHandling !== "SKIP" && videoHandling !== "SKIP_VIDEO";

    const fetchOptions: IgFetchOptions & {
      month?: string;
      sessionCookie?: string;
    } = {
      username,
      limit: 20,
      includeVideoThumbnail,
      month,
      ...(sessionCookie ? { sessionCookie } : {}),
    };

    const posts = await this.adapter.fetchRecentPosts(fetchOptions);

    const match = posts.find(
      (p) => p.igPostId === post.igPostId || p.shortcode === post.shortcode
    );

    if (!match) {
      await this.db.igPost.update({
        where: { id: post.id },
        data: {
          fetchStatus: "FAILED_DOWNLOAD",
          errorMessage: "Post tidak ditemukan kembali saat retry.",
        },
      });
      return {
        ok: false,
        message: "Post tidak ditemukan saat mengambil ulang dari Instagram.",
      };
    }

    if (post.mediaFiles.length > 0) {
      await removeStorageFiles(post.mediaFiles.map((mf) => mf.filePath));
    }

    const outcome = await this.processPostWithDedup(match, {
      force: true,
      existedBefore: true,
    });
    const success = outcome === "downloaded";

    await this.db.activityLog.create({
      data: {
        stage: "STAGE_1",
        action: "RETRY_DOWNLOAD",
        status: success ? "SUCCESS" : "FAILED",
        message: success
          ? `Berhasil mengunduh ulang JPG untuk ${post.shortcode}.`
          : `Gagal mengunduh ulang JPG untuk ${post.shortcode}.`,
      },
    });

    return {
      ok: success,
      message: success
        ? "Berhasil mengunduh ulang media JPG."
        : "Gagal mengunduh ulang media JPG.",
    };
  }

  async deletePost(
    igPostDbId: string,
    options?: { force?: boolean }
  ): Promise<DeleteIgPostResult> {
    const post = await this.db.igPost.findUnique({
      where: { id: igPostDbId },
      include: { mediaFiles: true },
    });

    if (!post) {
      return {
        ok: false,
        statusCode: 404,
        message: "Post Instagram tidak ditemukan.",
        deletedFilesCount: 0,
      };
    }

    const publishJob = await this.db.bpsPublishJob.findUnique({
      where: { igPostId: post.id },
    });

    if (
      publishJob &&
      publishJob.uploadStatus === "PUBLISHED" &&
      !options?.force
    ) {
      return {
        ok: false,
        statusCode: 409,
        message:
          "Post sudah dipublikasikan ke Web BPS. Gunakan force=true untuk menghapus.",
        deletedFilesCount: 0,
      };
    }

    const deletedFilesCount = await removeStorageFiles(
      post.mediaFiles.map((mf) => mf.filePath)
    );

    await this.db.igPost.delete({ where: { id: post.id } });

    await this.db.activityLog.create({
      data: {
        stage: "STAGE_1",
        action: "DELETE_IG_POST",
        status: "SUCCESS",
        message: `Menghapus post IG ${post.shortcode} (${deletedFilesCount} file fisik dihapus).`,
        metadataJson: JSON.stringify({
          igPostId: post.igPostId,
          shortcode: post.shortcode,
          deletedFilesCount,
          force: Boolean(options?.force),
        }),
      },
    });

    return {
      ok: true,
      statusCode: 200,
      message: `Post ${post.shortcode} berhasil dihapus.`,
      deletedFilesCount,
    };
  }

  private async ensurePublishJobForPost(
    igPostDbId: string,
    captionRaw: string,
    publishedAt?: Date
  ): Promise<void> {
    const existingJob = await this.db.bpsPublishJob.findUnique({
      where: { igPostId: igPostDbId },
    });
    if (existingJob) return;

    const publishMode = await this.settings.getSetting(
      "publish_mode",
      "SEMI_AUTO"
    );
    const defaultCategoryRaw = await this.settings.getSetting(
      "bps_default_category",
      "Statistik Lain"
    );
    const category = inferBpsCategory(captionRaw, defaultCategoryRaw);
    const autoCleanHashtags = await this.settings.getSettingBoolean(
      "auto_clean_hashtags",
      true
    );

    const parsed = parseCaption(captionRaw, {
      cleanHashtags: autoCleanHashtags,
    });

    await this.db.bpsPublishJob.create({
      data: {
        igPostId: igPostDbId,
        editedTitle: parsed.title,
        editedContent: parsed.content,
        tags: parsed.tags || null,
        newsDate: publishedAt ?? null,
        category,
        uploadStatus:
          publishMode === "FULL_AUTO"
            ? "QUEUED_FOR_UPLOAD"
            : "READY_FOR_REVIEW",
      },
    });
  }
}

export const igSyncService = new IgSyncService();
