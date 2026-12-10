export interface ParsedCaption {
  title: string;
  content: string;
  hashtags: string[];
  tags: string;
}

export interface ParseCaptionOptions {
  cleanHashtags?: boolean;
  maxTitleLength?: number;
  maxTagsLength?: number;
}

const HASHTAG_REGEX = /#[a-zA-Z0-9_\u00C0-\u024F]+/g;

/**
 * Formats extracted hashtags into a comma-separated tag string (without `#`)
 * within Web BPS's 100-character limit on `#tags`.
 */
export function formatHashtagsToTags(
  hashtags: string[],
  maxLength = 100
): string {
  const seen = new Set<string>();
  const parts: string[] = [];
  let currentLength = 0;

  for (const raw of hashtags) {
    const clean = raw.replace(/^#+/, "").trim();
    if (!clean) continue;
    const lower = clean.toLowerCase();
    if (seen.has(lower)) continue;

    const additionLength = (parts.length > 0 ? 2 : 0) + clean.length;
    if (currentLength + additionLength > maxLength) {
      break;
    }

    seen.add(lower);
    parts.push(clean);
    currentLength += additionLength;
  }

  return parts.join(", ");
}

/**
 * Parses a raw Instagram caption into a clean article title, body content,
 * extracted hashtags, and Web BPS comma-separated tags.
 */
export function parseCaption(
  captionRaw: string,
  options: ParseCaptionOptions = {}
): ParsedCaption {
  const cleanHashtags = options.cleanHashtags ?? true;
  const maxTitleLength = options.maxTitleLength ?? 140;
  const maxTagsLength = options.maxTagsLength ?? 100;

  const normalized = captionRaw.replace(/\r\n/g, "\n").trim();
  const hashtags = Array.from(new Set(normalized.match(HASHTAG_REGEX) ?? []));
  const tags = formatHashtagsToTags(hashtags, maxTagsLength);

  let bodyText = normalized
    .replace(/\p{Extended_Pictographic}+/gu, "")
    .replace(/@[a-zA-Z0-9._]+/g, "")
    .replace(/(?:cek|lihat|klik)?\s*link\s+(?:di|pada)\s+bio[^.\n]*\.?/gi, "")
    .replace(/follow\s+akun\s+kami[^.\n]*\.?/gi, "");
  if (cleanHashtags) {
    bodyText = bodyText
      .replace(HASHTAG_REGEX, "")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  if (!bodyText) {
    return {
      title: "Berita BPS Kabupaten Kepulauan Sitaro",
      content: normalized || "Publikasi resmi BPS Kabupaten Kepulauan Sitaro.",
      hashtags,
      tags,
    };
  }

  const lines = bodyText
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const firstLine = lines[0] ?? bodyText;
  let title = firstLine.replace(/^[\p{Emoji_Presentation}\p{Extended_Pictographic}\s•\-–—]+/u, "").trim();
  if (!title) {
    title = firstLine;
  }

  if (title.length > maxTitleLength) {
    const truncated = title.slice(0, maxTitleLength);
    const lastSpace = truncated.lastIndexOf(" ");
    title = (lastSpace > 40 ? truncated.slice(0, lastSpace) : truncated).trim() + "...";
  }

  const content = lines.join("\n\n");

  return {
    title,
    content,
    hashtags,
    tags,
  };
}

export type InferredBpsCategory =
  | "Siaran Pers"
  | "Sensus dan Survey"
  | "Statistik Lain";

/**
 * Infers the Web BPS `jenis_kegiatan` option from raw caption text.
 */
export function inferBpsCategory(
  captionRaw: string,
  fallback: string = "Statistik Lain"
): InferredBpsCategory {
  const lower = captionRaw.toLowerCase();

  if (
    lower.includes("siaran pers") ||
    lower.includes("berita resmi statistik") ||
    lower.includes("inflasi") ||
    lower.includes("indeks harga konsumen") ||
    lower.includes("nilai tukar petani") ||
    lower.includes("pertumbuhan ekonomi") ||
    /\bbrs\b/.test(lower)
  ) {
    return "Siaran Pers";
  }

  if (
    lower.includes("sensus") ||
    lower.includes("survei") ||
    lower.includes("survey") ||
    lower.includes("sakernas") ||
    lower.includes("susenas") ||
    lower.includes("pendataan")
  ) {
    return "Sensus dan Survey";
  }

  if (
    fallback === "Siaran Pers" ||
    fallback === "Sensus dan Survey" ||
    fallback === "Statistik Lain"
  ) {
    return fallback;
  }

  return "Statistik Lain";
}
