import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

export function getStorageRoot(): string {
  const configured = process.env.STORAGE_ROOT || "./storage";
  return path.resolve(process.cwd(), configured);
}

/**
 * Resolves a relative path safely inside STORAGE_ROOT, preventing path traversal.
 */
export function resolveStoragePath(relativePath: string): string {
  const root = getStorageRoot();
  const normalized = path.normalize(relativePath).replace(/^([/\\])+/, "");
  const resolved = path.resolve(root, normalized);

  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw new Error("Invalid storage path: path traversal detected.");
  }

  return resolved;
}

/**
 * Extracts and sanitizes the first non-empty line of an Instagram caption
 * for safe filesystem naming (`namakegiatan`).
 */
export function slugifyCaptionFirstLine(
  captionRaw: string,
  maxLength = 60
): string {
  const normalized = captionRaw.replace(/\r\n/g, "\n").trim();
  const firstLine =
    normalized
      .split("\n")
      .map((line) => line.trim())
      .find((line) => line.length > 0) ?? "";

  const cleaned = firstLine
    .replace(/#[a-zA-Z0-9_\u00C0-\u024F]+/g, "")
    .replace(/^[\p{Emoji_Presentation}\p{Extended_Pictographic}\s•\-–—]+/u, "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

  if (!cleaned) return "";
  if (cleaned.length <= maxLength) return cleaned;
  return cleaned.slice(0, maxLength).replace(/_+$/g, "");
}

/**
 * Builds relative path and filename for downloaded Instagram JPG files:
 * - When `captionRaw` is provided: `downloads/YYYY-MM/DDMMYYYY_<namakegiatan>[_02].jpg`
 * - Fallback when `captionRaw` is omitted/empty: `downloads/YYYY-MM/YYYYMMDD_<shortcode>_<slide_index>.jpg`
 */
export function buildIgJpgStoragePath(
  publishedAt: Date,
  shortcode: string,
  slideIndex: number,
  captionRaw?: string
): { fileName: string; relativePath: string } {
  const year = publishedAt.getUTCFullYear();
  const month = String(publishedAt.getUTCMonth() + 1).padStart(2, "0");
  const day = String(publishedAt.getUTCDate()).padStart(2, "0");
  const safeShortcode = shortcode.replace(/[^a-zA-Z0-9_-]/g, "");
  const paddedSlide = String(slideIndex).padStart(2, "0");

  const activitySlug = captionRaw ? slugifyCaptionFirstLine(captionRaw) : "";
  const fileName = activitySlug
    ? slideIndex > 1
      ? `${day}${month}${year}_${activitySlug}_${paddedSlide}.jpg`
      : `${day}${month}${year}_${activitySlug}.jpg`
    : `${year}${month}${day}_${safeShortcode}_${paddedSlide}.jpg`;

  const relativePath = path.join("downloads", `${year}-${month}`, fileName);

  return { fileName, relativePath };
}

/**
 * Builds relative path for Playwright error screenshots:
 * `error-screenshots/<job_id>.png`
 */
export function buildErrorScreenshotPath(jobId: string): string {
  const safeId = jobId.replace(/[^a-zA-Z0-9_-]/g, "");
  return path.join("error-screenshots", `${safeId}.png`);
}

/**
 * Computes deterministic SHA-256 hex digest for a buffer.
 */
export function computeBufferSha256(buffer: Buffer): string {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

/**
 * Checks whether a relative storage path exists as a regular file on disk.
 */
export async function hasFileOnDisk(relativePath: string): Promise<boolean> {
  try {
    const abs = resolveStoragePath(relativePath);
    const stat = await fs.stat(abs);
    return stat.isFile();
  } catch {
    return false;
  }
}

/**
 * Lists relative paths of `.jpg` files in `downloads/YYYY-MM/` matching `YYYYMMDD_*.jpg`.
 */
export async function findSameDateFilesInStorage(
  publishedAt: Date
): Promise<string[]> {
  const year = publishedAt.getUTCFullYear();
  const month = String(publishedAt.getUTCMonth() + 1).padStart(2, "0");
  const day = String(publishedAt.getUTCDate()).padStart(2, "0");

  const monthDirRel = path.join("downloads", `${year}-${month}`);
  const monthDirAbs = resolveStoragePath(monthDirRel);
  const ymdPrefix = `${year}${month}${day}_`;
  const dmyPrefix = `${day}${month}${year}_`;

  try {
    const entries = await fs.readdir(monthDirAbs, { withFileTypes: true });
    return entries
      .filter(
        (entry) =>
          entry.isFile() &&
          (entry.name.startsWith(ymdPrefix) ||
            entry.name.startsWith(dmyPrefix)) &&
          entry.name.toLowerCase().endsWith(".jpg")
      )
      .map((entry) => path.join(monthDirRel, entry.name));
  } catch {
    return [];
  }
}
