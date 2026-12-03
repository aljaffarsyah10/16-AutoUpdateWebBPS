import { prisma } from "@/lib/prisma";
import type { IIgFetcherAdapter, IgFetchedPost } from "@/lib/adapters/types";
import { PlaywrightIgFetcher } from "@/lib/adapters/ig-fetcher";
import { processImageToJpg } from "@/lib/services/image-processor";
import { parseCaption } from "@/lib/services/caption-parser";
import {
  getSetting,
  getSettingBoolean,
  getSettingNumber,
} from "@/lib/services/settings.service";

export interface IgSyncSummary {
  started: boolean;
  alreadyRunning: boolean;
  discoveredCount: number;
  downloadedCount: number;
  skippedCount: number;
  failedCount: number;
  message: string;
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

export class IgSyncService {
  private readonly adapter: IIgFetcherAdapter;

  constructor(adapter?: IIgFetcherAdapter) {
    this.adapter = adapter ?? new PlaywrightIgFetcher();
  }

  isRunning(): boolean {
    return Boolean(globalForSync.igSyncRunning);
  }

  async syncNow(): Promise<IgSyncSummary> {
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
    let discoveredCount = 0;
    let downloadedCount = 0;
    let skippedCount = 0;
    let failedCount = 0;

    try {
      const username = await getSetting(
        "ig_target_username",
        process.env.DEFAULT_IG_USERNAME || "bps_sitaro"
      );
      const limit = await getSettingNumber("ig_fetch_limit", 10);
      const videoHandling = await getSetting(
        "ig_video_handling",
        "THUMBNAIL_ONLY"
      );
      const includeVideoThumbnail = videoHandling !== "SKIP_VIDEO";

      const posts = await this.adapter.fetchRecentPosts({
        username,
        limit,
        includeVideoThumbnail,
      });

      discoveredCount = posts.length;

      for (const fetched of posts) {
        const existing = await prisma.igPost.findUnique({
          where: { igPostId: fetched.igPostId },
          include: { mediaFiles: true },
        });

        if (
          existing &&
          existing.fetchStatus === "DOWNLOADED" &&
          existing.mediaFiles.length > 0
        ) {
          skippedCount += 1;
          continue;
        }

        const ok = await this.processSinglePost(fetched);
        if (ok) {
          downloadedCount += 1;
        } else {
          failedCount += 1;
        }
      }

      const message = `Sync @${username}: ${downloadedCount} diunduh, ${skippedCount} dilewati, ${failedCount} gagal.`;

      await prisma.activityLog.create({
        data: {
          stage: "STAGE_1",
          action: "SYNC_INSTAGRAM",
          status: failedCount > 0 && downloadedCount === 0 ? "FAILED" : "SUCCESS",
          message,
          metadataJson: JSON.stringify({
            username,
            discoveredCount,
            downloadedCount,
            skippedCount,
            failedCount,
          }),
        },
      });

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
      const errorMessage =
        error instanceof Error ? error.message : "Gagal sinkronisasi Instagram.";

      await prisma.activityLog.create({
        data: {
          stage: "STAGE_1",
          action: "SYNC_INSTAGRAM",
          status: "FAILED",
          message: errorMessage,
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
    const post = await prisma.igPost.upsert({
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
      const maxSizeKb = await getSettingNumber("jpg_max_size_kb", 2048);

      // Clean previous partial files if retrying
      await prisma.igMediaFile.deleteMany({ where: { igPostId: post.id } });

      for (let i = 0; i < fetched.mediaUrls.length; i += 1) {
        const slideIndex = i + 1;
        const rawBuffer = await downloadImageBuffer(fetched.mediaUrls[i]);
        const processed = await processImageToJpg(rawBuffer, {
          publishedAt: fetched.publishedAt,
          shortcode: fetched.shortcode,
          slideIndex,
          maxSizeKb,
        });

        await prisma.igMediaFile.create({
          data: {
            igPostId: post.id,
            slideIndex,
            fileName: processed.fileName,
            filePath: processed.relativePath,
            fileSize: processed.fileSize,
            width: processed.width,
            height: processed.height,
            isPrimary: slideIndex === 1,
          },
        });
      }

      await prisma.igPost.update({
        where: { id: post.id },
        data: {
          fetchStatus: "DOWNLOADED",
          errorMessage: null,
        },
      });

      await this.ensurePublishJobForPost(post.id, fetched.captionRaw);
      return true;
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : "Gagal mengunduh media JPG.";
      await prisma.igPost.update({
        where: { id: post.id },
        data: {
          fetchStatus: "FAILED_DOWNLOAD",
          errorMessage,
        },
      });
      return false;
    }
  }

  async retryPostDownload(igPostDbId: string): Promise<{
    ok: boolean;
    message: string;
  }> {
    const post = await prisma.igPost.findUnique({
      where: { id: igPostDbId },
    });

    if (!post) {
      return { ok: false, message: "Post Instagram tidak ditemukan." };
    }

    const username = await getSetting(
      "ig_target_username",
      process.env.DEFAULT_IG_USERNAME || "bps_sitaro"
    );
    const videoHandling = await getSetting("ig_video_handling", "THUMBNAIL_ONLY");

    const posts = await this.adapter.fetchRecentPosts({
      username,
      limit: 20,
      includeVideoThumbnail: videoHandling !== "SKIP_VIDEO",
    });

    const match = posts.find(
      (p) => p.igPostId === post.igPostId || p.shortcode === post.shortcode
    );

    if (!match) {
      await prisma.igPost.update({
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

    const success = await this.processSinglePost(match);

    await prisma.activityLog.create({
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

  private async ensurePublishJobForPost(
    igPostDbId: string,
    captionRaw: string
  ): Promise<void> {
    const existingJob = await prisma.bpsPublishJob.findUnique({
      where: { igPostId: igPostDbId },
    });
    if (existingJob) return;

    const publishMode = await getSetting("publish_mode", "SEMI_AUTO");
    const defaultCategory = await getSetting("bps_default_category", "Berita");
    const autoCleanHashtags = await getSettingBoolean(
      "auto_clean_hashtags",
      true
    );

    const parsed = parseCaption(captionRaw, {
      cleanHashtags: autoCleanHashtags,
    });

    await prisma.bpsPublishJob.create({
      data: {
        igPostId: igPostDbId,
        editedTitle: parsed.title,
        editedContent: parsed.content,
        category: defaultCategory,
        uploadStatus:
          publishMode === "FULL_AUTO"
            ? "QUEUED_FOR_UPLOAD"
            : "READY_FOR_REVIEW",
      },
    });
  }
}

export const igSyncService = new IgSyncService();
