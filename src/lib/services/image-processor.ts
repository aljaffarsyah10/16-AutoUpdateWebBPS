import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { buildIgJpgStoragePath, resolveStoragePath } from "@/lib/storage";

export interface ProcessImageOptions {
  publishedAt: Date;
  shortcode: string;
  slideIndex: number;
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

/**
 * Converts any image buffer (WebP, PNG, HEIC, JPEG) to a validated `.jpg` file
 * on local storage with max width 1600px and adaptive quality <= maxSizeKb.
 */
export async function processImageToJpg(
  inputBuffer: Buffer,
  options: ProcessImageOptions
): Promise<ProcessedJpgResult> {
  if (!inputBuffer || inputBuffer.length === 0) {
    throw new Error("Input image buffer is empty.");
  }

  const maxSizeBytes = (options.maxSizeKb ?? 2048) * 1024;
  const qualitySteps = [88, 80, 72, 64, 55, 45];

  let outputBuffer: Buffer | null = null;
  let width = 0;
  let height = 0;

  for (const quality of qualitySteps) {
    const pipeline = sharp(inputBuffer)
      .rotate()
      .resize({ width: 1600, withoutEnlargement: true })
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

  const { fileName, relativePath } = buildIgJpgStoragePath(
    options.publishedAt,
    options.shortcode,
    options.slideIndex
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
