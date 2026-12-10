import fs from "node:fs/promises";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { resolveStoragePath } from "@/lib/storage";

export interface StorageCleanupResult {
  deletedCount: number;
  freedBytes: number;
  maxAgeDays: number;
  message: string;
}

/**
 * Deletes old files in `storage/error-screenshots/` older than `maxAgeDays`
 * (default 30 days) while preserving `.gitkeep` and recent files.
 */
export async function cleanupOldStorageFiles(options?: {
  maxAgeDays?: number;
  now?: Date;
  errorScreenshotsDir?: string;
  db?: typeof prisma;
}): Promise<StorageCleanupResult> {
  const maxAgeDays =
    options?.maxAgeDays && options.maxAgeDays > 0
      ? Math.floor(options.maxAgeDays)
      : 30;
  const now = options?.now ?? new Date();
  const cutoffMs = now.getTime() - maxAgeDays * 24 * 60 * 60 * 1000;
  const screenshotsDir =
    options?.errorScreenshotsDir ?? resolveStoragePath("error-screenshots");
  const db = options?.db ?? prisma;

  let deletedCount = 0;
  let freedBytes = 0;

  try {
    const entries = await fs.readdir(screenshotsDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile() || entry.name === ".gitkeep") continue;
      const fullPath = path.join(screenshotsDir, entry.name);
      try {
        const stat = await fs.stat(fullPath);
        if (stat.mtimeMs < cutoffMs) {
          await fs.unlink(fullPath);
          deletedCount += 1;
          freedBytes += stat.size;
        }
      } catch {
        // Ignore individual file access/unlink races
      }
    }
  } catch (err) {
    const code =
      err && typeof err === "object" && "code" in err
        ? (err as { code?: string }).code
        : undefined;
    if (code !== "ENOENT") {
      throw err;
    }
  }

  const freedKb = Math.round(freedBytes / 1024);
  const message = `Pembersihan storage (> ${maxAgeDays} hari): ${deletedCount} screenshot error lama dihapus (${freedKb} KB dibebaskan).`;

  await db.activityLog.create({
    data: {
      stage: "SYSTEM",
      action: "STORAGE_CLEANUP",
      status: "SUCCESS",
      message,
      metadataJson: JSON.stringify({
        maxAgeDays,
        deletedCount,
        freedBytes,
      }),
    },
  });

  return {
    deletedCount,
    freedBytes,
    maxAgeDays,
    message,
  };
}
