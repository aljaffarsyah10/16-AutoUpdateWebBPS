import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { buildIgJpgStoragePath, resolveStoragePath } from "@/lib/storage";

export interface ProcessImageOptions {
  publishedAt: Date;
  shortcode: string;
  slideIndex: number;
  captionRaw?: string;
  maxSizeKb?: number;
}

export interface ProcessedJpgResult {
  fileName: string;
  relativePath: string;
  absolutePath: string;
  fileSize: number;
  width: number;
  height: number;
}

function hasJpegMagicBytes(buffer: Buffer): boolean {
  return (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  );
}

export async function compressJpgBufferToLimit(
  inputBuffer: Buffer,
  maxSizeKb = 149
): Promise<{ buffer: Buffer; width: number; height: number }> {
  if (!inputBuffer || inputBuffer.length === 0) {
    throw new Error("Input image buffer is empty.");
  }

  const maxSizeBytes = maxSizeKb * 1024;
  const attempts: Array<{ width: number; quality: number }> = [
    { width: 1600, quality: 85 },
    { width: 1600, quality: 75 },
    { width: 1600, quality: 62 },
    { width: 1600, quality: 50 },
    { width: 1200, quality: 60 },
    { width: 1200, quality: 45 },
    { width: 960, quality: 55 },
    { width: 960, quality: 40 },
    { width: 720, quality: 45 },
    { width: 720, quality: 32 },
    { width: 540, quality: 35 },
    { width: 420, quality: 28 },
  ];

  let outputBuffer: Buffer | null = null;
  let width = 0;
  let height = 0;

  for (const { width: targetWidth, quality } of attempts) {
    const pipeline = sharp(inputBuffer)
      .rotate()
      .resize({ width: targetWidth, withoutEnlargement: true })
      .flatten({ background: { r: 255, g: 255, b: 255 } })
      .jpeg({ quality, mozjpeg: true });

    const { data, info } = await pipeline.toBuffer({ resolveWithObject: true });
    outputBuffer = data;
    width = info.width;
    height = info.height;

    if (data.byteLength <= maxSizeBytes) {
      break;
    }
  }

  if (!outputBuffer || outputBuffer.byteLength === 0) {
    throw new Error("Sharp produced an empty JPG buffer.");
  }

  if (!hasJpegMagicBytes(outputBuffer)) {
    throw new Error("Output buffer failed JPEG magic-byte verification.");
  }

  return { buffer: outputBuffer, width, height };
}

/**
 * Converts any image buffer (WebP, PNG, HEIC, JPEG) to a validated `.jpg` file
 * on local storage with adaptive width & quality <= maxSizeKb (default < 150 KB).
 */
export async function processImageToJpg(
  inputBuffer: Buffer,
  options: ProcessImageOptions
): Promise<ProcessedJpgResult> {
  const { buffer: outputBuffer, width, height } = await compressJpgBufferToLimit(
    inputBuffer,
    options.maxSizeKb ?? 149
  );

  const { fileName, relativePath } = buildIgJpgStoragePath(
    options.publishedAt,
    options.shortcode,
    options.slideIndex,
    options.captionRaw
  );
  const absolutePath = resolveStoragePath(relativePath);

  await fs.mkdir(path.dirname(absolutePath), { recursive: true });
  await fs.writeFile(absolutePath, outputBuffer);

  const stat = await fs.stat(absolutePath);
  if (stat.size <= 0) {
    throw new Error(`Saved JPG file is empty: ${relativePath}`);
  }

  return {
    fileName,
    relativePath,
    absolutePath,
    fileSize: stat.size,
    width,
    height,
  };
}
