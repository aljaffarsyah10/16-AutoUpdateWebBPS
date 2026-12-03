export interface ParsedCaption {
  title: string;
  content: string;
  hashtags: string[];
}

export interface ParseCaptionOptions {
  cleanHashtags?: boolean;
  maxTitleLength?: number;
}

const HASHTAG_REGEX = /#[a-zA-Z0-9_\u00C0-\u024F]+/g;

/**
 * Parses a raw Instagram caption into a clean article title, body content,
 * and extracted hashtags for Web BPS news publishing.
 */
export function parseCaption(
  captionRaw: string,
  options: ParseCaptionOptions = {}
): ParsedCaption {
  const cleanHashtags = options.cleanHashtags ?? true;
  const maxTitleLength = options.maxTitleLength ?? 140;

  const normalized = captionRaw.replace(/\r\n/g, "\n").trim();
  const hashtags = Array.from(new Set(normalized.match(HASHTAG_REGEX) ?? []));

  let bodyText = normalized;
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
  };
}
