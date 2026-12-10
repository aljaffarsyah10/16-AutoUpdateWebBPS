import { chromium, type BrowserContext, type Page } from "playwright";
import {
  IgFetchedPostSchema,
  type IgFetchDiagnostics,
  type IgFetchedPost,
  type IgFetchOptions,
  type IgFetchStopReason,
  type IIgFetcherAdapter,
} from "@/lib/adapters/types";
import {
  parseMonthRange,
  parseWitaDateRange,
} from "@/lib/services/month-filter";

type PlaywrightCookie = Parameters<BrowserContext["addCookies"]>[0][number];

const MAX_RECENT_FETCH_LIMIT = 50;
const MAX_RECENT_SCROLL_ITERATIONS = 25;
const MAX_MONTH_SCROLL_ITERATIONS = 40;
const SCROLL_WAIT_MS = 2000;
const MAX_STAGNANT_SCROLLS = 4;
const MAX_CAROUSEL_NEXT_CLICKS = 15;

export interface IgImageCandidate {
  url?: string;
  width?: number;
  height?: number;
}

export interface IgDisplayResource {
  src?: string;
  config_width?: number;
  config_height?: number;
}

export interface DomImageCandidate {
  src?: string | null;
  srcset?: string | null;
  alt?: string | null;
  width?: number | null;
  height?: number | null;
  naturalWidth?: number | null;
  naturalHeight?: number | null;
  isAvatarOrIcon?: boolean;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0
    ? value
    : undefined;
}

function asNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

/**
 * Returns true if an Instagram CDN URL points to a small/square-cropped thumbnail
 * (e.g. s640x640, s150x150, c0.135.1080.1080a) rather than the full-resolution original.
 */
export function isCroppedOrThumbnailUrl(url: string): boolean {
  if (!url) return false;
  if (/(?:^|[/_?&=])s(?:150|240|320|480|640)x\d+(?:[/_&.]|$)/i.test(url)) {
    return true;
  }
  if (/(?:^|[/_?&=])p(?:150|240|320|480|640)x\d+(?:[/_&.]|$)/i.test(url)) {
    return true;
  }
  if (/(?:^|[/_?&=])c\d+\.\d+\.\d+\.\d+a?(?:[/_&.]|$)/i.test(url)) {
    return true;
  }
  return false;
}

/**
 * Selects the highest-resolution, uncropped image URL from Instagram API candidate lists.
 */
export function selectBestImageCandidate(input: {
  candidates?: IgImageCandidate[];
  displayResources?: IgDisplayResource[];
  displayUrl?: string | null;
  thumbnailSrc?: string | null;
}): string | null {
  interface RankedUrl {
    url: string;
    area: number;
    width: number;
    cropped: boolean;
    priority: number;
  }

  const ranked: RankedUrl[] = [];
  const addCandidate = (
    rawUrl: string | null | undefined,
    width: number,
    height: number,
    priority: number
  ) => {
    if (!rawUrl) return;
    const url = rawUrl.trim();
    if (!url.startsWith("http://") && !url.startsWith("https://")) return;
    const w = Number.isFinite(width) && width > 0 ? width : 0;
    const h = Number.isFinite(height) && height > 0 ? height : 0;
    ranked.push({
      url,
      area: w * h,
      width: w,
      cropped: isCroppedOrThumbnailUrl(url),
      priority,
    });
  };

  if (Array.isArray(input.candidates)) {
    for (const c of input.candidates) {
      addCandidate(c.url, c.width ?? 0, c.height ?? 0, 3);
    }
  }

  if (Array.isArray(input.displayResources)) {
    for (const r of input.displayResources) {
      addCandidate(r.src, r.config_width ?? 0, r.config_height ?? 0, 3);
    }
  }

  addCandidate(input.displayUrl, 0, 0, 2);
  addCandidate(input.thumbnailSrc, 0, 0, 1);

  if (ranked.length === 0) return null;

  ranked.sort((a, b) => {
    if (a.cropped !== b.cropped) return a.cropped ? 1 : -1;
    if (a.area !== b.area) return b.area - a.area;
    if (a.width !== b.width) return b.width - a.width;
    return b.priority - a.priority;
  });

  return ranked[0].url;
}

/**
 * Parses an HTML `srcset` attribute into URL/width pairs sorted descending by width.
 */
export function parseSrcset(
  srcset: string
): Array<{ url: string; width: number }> {
  const trimmed = srcset.trim();
  if (!trimmed) return [];

  const entries = trimmed.split(/,\s*(?=https?:\/\/)/);
  const parsed: Array<{ url: string; width: number }> = [];

  for (const entry of entries) {
    const part = entry.trim();
    if (!part) continue;
    const match = part.match(
      /^(https?:\/\/\S+?)(?:\s+(\d+)w|\s+(\d+(?:\.\d+)?)x)?$/i
    );
    if (!match) continue;
    const url = match[1];
    const width = match[2]
      ? Number(match[2])
      : match[3]
        ? Math.round(Number(match[3]) * 1000)
        : 0;
    parsed.push({ url, width: Number.isFinite(width) ? width : 0 });
  }

  parsed.sort((a, b) => b.width - a.width);
  return parsed;
}

/**
 * Selects the highest-resolution uncropped URL from a DOM `<img>` element,
 * filtering out profile avatars and tiny UI icons.
 */
export function selectBestUrlFromDomImage(
  img: DomImageCandidate
): string | null {
  if (img.isAvatarOrIcon) return null;

  const alt = (img.alt ?? "").toLowerCase();
  if (alt.includes("profile picture") || alt.includes("foto profil")) {
    return null;
  }

  if (
    typeof img.naturalWidth === "number" &&
    typeof img.naturalHeight === "number" &&
    img.naturalWidth > 0 &&
    img.naturalHeight > 0 &&
    img.naturalWidth < 200 &&
    img.naturalHeight < 200
  ) {
    return null;
  }

  if (
    !img.naturalWidth &&
    typeof img.width === "number" &&
    typeof img.height === "number" &&
    img.width > 0 &&
    img.height > 0 &&
    img.width < 150 &&
    img.height < 150
  ) {
    return null;
  }

  const candidates: Array<{ url: string; width: number; cropped: boolean }> =
    [];

  if (img.srcset) {
    for (const item of parseSrcset(img.srcset)) {
      candidates.push({
        url: item.url,
        width: item.width,
        cropped: isCroppedOrThumbnailUrl(item.url),
      });
    }
  }

  if (img.src) {
    const src = img.src.trim();
    if (
      (src.startsWith("http://") || src.startsWith("https://")) &&
      !candidates.some((c) => c.url === src)
    ) {
      candidates.push({
        url: src,
        width: 0,
        cropped: isCroppedOrThumbnailUrl(src),
      });
    }
  }

  const nonAvatarCandidates = candidates.filter(
    (c) => !c.url.includes("t51.2885-19")
  );
  if (nonAvatarCandidates.length === 0) return null;

  nonAvatarCandidates.sort((a, b) => {
    if (a.cropped !== b.cropped) return a.cropped ? 1 : -1;
    return b.width - a.width;
  });

  return nonAvatarCandidates[0].url;
}

/**
 * Extracts deduplicated full-resolution media URLs from DOM `<img>` elements,
 * only falling back to `meta[property="og:image"]` when no content images exist.
 */
export function extractDomPostMediaUrls(input: {
  images: DomImageCandidate[];
  metaImage?: string | null;
}): string[] {
  const urls: string[] = [];
  const seen = new Set<string>();

  for (const img of input.images) {
    const best = selectBestUrlFromDomImage(img);
    if (best && !seen.has(best)) {
      seen.add(best);
      urls.push(best);
    }
  }

  if (urls.length > 0) {
    const uncropped = urls.filter((u) => !isCroppedOrThumbnailUrl(u));
    return uncropped.length > 0 ? uncropped : urls;
  }

  const meta = input.metaImage?.trim();
  if (meta && (meta.startsWith("http://") || meta.startsWith("https://"))) {
    return [meta];
  }

  return [];
}

function extractCandidatesFromNode(
  node: Record<string, unknown>
): IgImageCandidate[] | undefined {
  const iv2 = asRecord(node.image_versions2);
  if (!iv2 || !Array.isArray(iv2.candidates)) return undefined;
  const result: IgImageCandidate[] = [];
  for (const item of iv2.candidates) {
    const rec = asRecord(item);
    if (!rec) continue;
    result.push({
      url: asString(rec.url),
      width: asNumber(rec.width),
      height: asNumber(rec.height),
    });
  }
  return result;
}

function extractDisplayResourcesFromNode(
  node: Record<string, unknown>
): IgDisplayResource[] | undefined {
  if (!Array.isArray(node.display_resources)) return undefined;
  const result: IgDisplayResource[] = [];
  for (const item of node.display_resources) {
    const rec = asRecord(item);
    if (!rec) continue;
    result.push({
      src: asString(rec.src),
      config_width: asNumber(rec.config_width),
      config_height: asNumber(rec.config_height),
    });
  }
  return result;
}

function extractBestImageFromMediaNode(
  node: Record<string, unknown>
): string | null {
  return selectBestImageCandidate({
    candidates: extractCandidatesFromNode(node),
    displayResources: extractDisplayResourcesFromNode(node),
    displayUrl: asString(node.display_url),
    thumbnailSrc: asString(node.thumbnail_src),
  });
}

function isVideoMediaNode(node: Record<string, unknown>): boolean {
  if (node.is_video === true) return true;
  if (node.media_type === 2) return true;
  const typename = asString(node.__typename);
  return typename === "GraphVideo" || typename === "XDTGraphVideo";
}

function extractCaptionText(node: Record<string, unknown>): string {
  if (typeof node.caption === "string") return node.caption;
  const captionObj = asRecord(node.caption);
  if (captionObj && typeof captionObj.text === "string") {
    return captionObj.text;
  }
  const edgeCaption = asRecord(node.edge_media_to_caption);
  if (edgeCaption && Array.isArray(edgeCaption.edges)) {
    const firstEdge = asRecord(edgeCaption.edges[0]);
    const firstNode = asRecord(firstEdge?.node);
    if (firstNode && typeof firstNode.text === "string") {
      return firstNode.text;
    }
  }
  return "";
}

function extractPublishedAt(node: Record<string, unknown>): Date | null {
  const ts =
    asNumber(node.taken_at_timestamp) ?? asNumber(node.taken_at) ?? undefined;
  if (ts !== undefined && ts > 0) {
    return new Date(ts * 1000);
  }
  return null;
}

function mapIgMediaNodeToPost(
  node: Record<string, unknown>,
  includeVideoThumbnail: boolean
): IgFetchedPost | null {
  const shortcode = asString(node.shortcode) ?? asString(node.code);
  if (!shortcode) return null;

  const publishedAt = extractPublishedAt(node);
  if (!publishedAt) return null;

  const igPostId =
    asString(node.id) ??
    (asNumber(node.pk) !== undefined ? String(node.pk) : asString(node.pk)) ??
    shortcode;
  const permalink = `https://www.instagram.com/p/${shortcode}/`;
  const captionRaw = extractCaptionText(node);

  let mediaType: "IMAGE" | "CAROUSEL" | "VIDEO" = "IMAGE";
  const mediaUrls: string[] = [];

  const carouselItems = Array.isArray(node.carousel_media)
    ? node.carousel_media
    : null;
  const sidecarObj = asRecord(node.edge_sidecar_to_children);
  const sidecarEdges =
    sidecarObj && Array.isArray(sidecarObj.edges) ? sidecarObj.edges : null;

  if (carouselItems && carouselItems.length > 0) {
    mediaType = "CAROUSEL";
    for (const rawSlide of carouselItems) {
      const slide = asRecord(rawSlide);
      if (!slide) continue;
      if (isVideoMediaNode(slide) && !includeVideoThumbnail) continue;
      const url = extractBestImageFromMediaNode(slide);
      if (url) mediaUrls.push(url);
    }
  } else if (sidecarEdges && sidecarEdges.length > 0) {
    mediaType = "CAROUSEL";
    for (const rawEdge of sidecarEdges) {
      const edge = asRecord(rawEdge);
      const slide = asRecord(edge?.node);
      if (!slide) continue;
      if (isVideoMediaNode(slide) && !includeVideoThumbnail) continue;
      const url = extractBestImageFromMediaNode(slide);
      if (url) mediaUrls.push(url);
    }
  } else if (isVideoMediaNode(node)) {
    mediaType = "VIDEO";
    if (includeVideoThumbnail) {
      const thumb = extractBestImageFromMediaNode(node);
      if (thumb) mediaUrls.push(thumb);
    }
  } else {
    mediaType = "IMAGE";
    const url = extractBestImageFromMediaNode(node);
    if (url) mediaUrls.push(url);
  }

  if (mediaUrls.length === 0) return null;

  const validated = IgFetchedPostSchema.safeParse({
    igPostId,
    shortcode,
    permalink,
    captionRaw,
    mediaType,
    publishedAt,
    mediaUrls,
  });

  return validated.success ? validated.data : null;
}

function looksLikeIgPostNode(node: Record<string, unknown>): boolean {
  const hasCode = Boolean(asString(node.shortcode) ?? asString(node.code));
  if (!hasCode) return false;
  return Boolean(
    node.image_versions2 ||
      node.carousel_media ||
      node.display_url ||
      node.display_resources ||
      node.edge_sidecar_to_children ||
      node.media_type !== undefined ||
      node.taken_at !== undefined ||
      node.taken_at_timestamp !== undefined
  );
}

function collectPostsFromUnknown(
  value: unknown,
  includeVideoThumbnail: boolean,
  results: IgFetchedPost[],
  seenShortcodes: Set<string>,
  visited: WeakSet<object>,
  depth: number
): void {
  if (depth > 35 || !value || typeof value !== "object") return;
  if (visited.has(value)) return;
  visited.add(value);

  if (Array.isArray(value)) {
    for (const item of value) {
      collectPostsFromUnknown(
        item,
        includeVideoThumbnail,
        results,
        seenShortcodes,
        visited,
        depth + 1
      );
    }
    return;
  }

  const record = value as Record<string, unknown>;
  if (looksLikeIgPostNode(record)) {
    const mapped = mapIgMediaNodeToPost(record, includeVideoThumbnail);
    if (mapped) {
      mergePosts(results, [mapped]);
      seenShortcodes.add(mapped.shortcode);
    }
    return;
  }

  for (const child of Object.values(record)) {
    collectPostsFromUnknown(
      child,
      includeVideoThumbnail,
      results,
      seenShortcodes,
      visited,
      depth + 1
    );
  }
}

/**
 * Parses legacy GraphQL and modern XDT/Polaris Instagram JSON payloads into normalized posts.
 */
export function extractPostsFromIgPayload(
  payload: unknown,
  includeVideoThumbnail: boolean
): IgFetchedPost[] {
  const results: IgFetchedPost[] = [];
  const seenShortcodes = new Set<string>();
  const visited = new WeakSet<object>();
  collectPostsFromUnknown(
    payload,
    includeVideoThumbnail,
    results,
    seenShortcodes,
    visited,
    0
  );
  return results;
}

/**
 * Extracts Instagram posts from embedded `<script type="application/json">` text blocks.
 */
export function extractPostsFromScriptTexts(
  scriptTexts: string[],
  includeVideoThumbnail: boolean
): IgFetchedPost[] {
  const results: IgFetchedPost[] = [];
  const seenShortcodes = new Set<string>();

  for (const rawText of scriptTexts) {
    const trimmed = rawText.trim();
    if (!trimmed || (!trimmed.startsWith("{") && !trimmed.startsWith("["))) {
      continue;
    }
    if (
      !trimmed.includes("image_versions2") &&
      !trimmed.includes("display_url") &&
      !trimmed.includes("display_resources") &&
      !trimmed.includes("carousel_media") &&
      !trimmed.includes("shortcode_media")
    ) {
      continue;
    }

    try {
      const parsed = JSON.parse(trimmed) as unknown;
      const posts = extractPostsFromIgPayload(parsed, includeVideoThumbnail);
      mergePosts(results, posts);
      for (const post of posts) {
        seenShortcodes.add(post.shortcode);
      }
    } catch {
      // Ignore malformed JSON script tags
    }
  }

  return results;
}

export function resolveEffectiveFetchLimit(
  requestedLimit: number,
  isMonthMode: boolean
): number {
  if (isMonthMode) return Number.POSITIVE_INFINITY;
  const normalized =
    Number.isFinite(requestedLimit) && requestedLimit > 0
      ? Math.floor(requestedLimit)
      : 10;
  return Math.max(1, Math.min(normalized, MAX_RECENT_FETCH_LIMIT));
}

export function shouldContinueRecentScroll(input: {
  currentCount: number;
  limit: number;
  stagnantScrolls: number;
  maxStagnantScrolls: number;
}): boolean {
  return (
    input.currentCount < input.limit &&
    input.stagnantScrolls < input.maxStagnantScrolls
  );
}

export async function settlePendingResponseTasks(
  pendingTasks: Set<Promise<void>>
): Promise<void> {
  if (pendingTasks.size === 0) return;
  await Promise.allSettled(Array.from(pendingTasks));
}

export function computeFetchDiagnostics(
  posts: Array<{ publishedAt: Date }>,
  extra?: {
    stopReason?: IgFetchStopReason;
    hasSessionCookie?: boolean;
    scrollIterations?: number;
  }
): IgFetchDiagnostics {
  const sortedTimestamps = posts
    .map((p) => p.publishedAt.getTime())
    .filter((ts) => Number.isFinite(ts) && ts > 0)
    .sort((a, b) => a - b);

  return {
    totalInterceptedCount: posts.length,
    oldestFetchedAt:
      sortedTimestamps.length > 0 ? new Date(sortedTimestamps[0]) : null,
    newestFetchedAt:
      sortedTimestamps.length > 0
        ? new Date(sortedTimestamps[sortedTimestamps.length - 1])
        : null,
    ...(extra?.stopReason !== undefined ? { stopReason: extra.stopReason } : {}),
    ...(extra?.hasSessionCookie !== undefined
      ? { hasSessionCookie: extra.hasSessionCookie }
      : {}),
    ...(extra?.scrollIterations !== undefined
      ? { scrollIterations: extra.scrollIterations }
      : {}),
  };
}

export function shouldStopMonthScroll(input: {
  posts: Array<{ publishedAt: Date }>;
  newBatchPosts: Array<{ publishedAt: Date }>;
  monthStart: Date;
}): boolean {
  void input.posts;
  if (input.newBatchPosts.length === 0) return false;
  const monthStartMs = input.monthStart.getTime();
  const dated = input.newBatchPosts.filter(
    (p) => p.publishedAt.getTime() > 0
  );
  if (dated.length === 0) return false;
  return dated.every((p) => p.publishedAt.getTime() < monthStartMs);
}

export function isIgTimelineResponseUrl(url: string): boolean {
  return (
    url.includes("web_profile_info") ||
    url.includes("graphql/query") ||
    url.includes("/api/graphql") ||
    url.includes("/api/v1/")
  );
}

export function sortPostsNewestFirst<T extends { publishedAt: Date }>(
  posts: T[]
): T[] {
  return [...posts].sort(
    (a, b) => b.publishedAt.getTime() - a.publishedAt.getTime()
  );
}

export function detectIgLoginWall(input: {
  url?: string;
  bodyText?: string;
  hasLoginForm?: boolean;
  hasVisiblePosts?: boolean;
}): boolean {
  if (input.url && /\/accounts\/login|\/challenge\/|\/consent\//i.test(input.url)) {
    return true;
  }
  if (input.hasLoginForm === true) return true;
  if (input.hasVisiblePosts === true) {
    return false;
  }
  if (input.bodyText) {
    const text = input.bodyText.toLowerCase();
    if (
      text.includes("log in to continue") ||
      text.includes("log in to instagram") ||
      text.includes("masuk untuk melanjutkan") ||
      text.includes("masuk ke instagram") ||
      text.includes("create an account or log in") ||
      text.includes("you must be logged in")
    ) {
      return true;
    }
  }
  return false;
}

async function assertNoLoginWall(
  page: Page,
  contextLabel: string
): Promise<void> {
  const wallState = await page.evaluate(() => {
    const hasLoginForm = Boolean(
      document.querySelector(
        'form#loginForm, input[name="username"], input[name="password"]'
      )
    );
    const hasVisiblePosts =
      document.querySelectorAll('a[href*="/p/"], a[href*="/reel/"]').length > 0;
    const bodyText = (document.body?.innerText ?? "").slice(0, 4000);
    return {
      url: window.location.href,
      bodyText,
      hasLoginForm,
      hasVisiblePosts,
    };
  });

  if (detectIgLoginWall(wallState)) {
    throw new Error(
      `NEEDS_LOGIN_COOKIE: Instagram menampilkan halaman/modal login saat ${contextLabel} (${wallState.url}). Perbarui ig_session_cookie di Settings.`
    );
  }
}

async function dismissNonBlockingDialog(page: Page): Promise<void> {
  const closeBtn = page
    .locator(
      'div[role="dialog"] button[aria-label="Close"], div[role="dialog"] button[aria-label="Tutup"], div[role="dialog"] svg[aria-label="Close"], div[role="dialog"] svg[aria-label="Tutup"]'
    )
    .first();
  const isVisible = await closeBtn.isVisible().catch(() => false);
  if (isVisible) {
    await closeBtn.click().catch(() => undefined);
    await page.waitForTimeout(250);
  }
}

async function scrollProfileGrid(page: Page): Promise<void> {
  await dismissNonBlockingDialog(page);
  await page.evaluate(() => {
    const links = Array.from(
      document.querySelectorAll('a[href*="/p/"], a[href*="/reel/"]')
    );
    const lastLink = links[links.length - 1];
    if (lastLink) {
      lastLink.scrollIntoView({ behavior: "instant", block: "end" });
    }
    window.scrollTo(0, document.body.scrollHeight);
  });
  await page.keyboard.press("End").catch(() => undefined);
  await page.mouse.wheel(0, 1400).catch(() => undefined);
}

async function waitForScrollPagination(
  page: Page,
  pendingTasks: Set<Promise<void>>
): Promise<void> {
  await Promise.race([
    page
      .waitForResponse((res) => isIgTimelineResponseUrl(res.url()), {
        timeout: SCROLL_WAIT_MS + 1500,
      })
      .catch(() => undefined),
    page.waitForTimeout(SCROLL_WAIT_MS),
  ]);
  await page.waitForTimeout(300);
  await settlePendingResponseTasks(pendingTasks);
}

function normalizeSameSite(
  value: unknown
): "Strict" | "Lax" | "None" | undefined {
  if (typeof value !== "string") return undefined;
  const lower = value.toLowerCase();
  if (lower === "strict") return "Strict";
  if (lower === "lax") return "Lax";
  if (lower === "none" || lower === "no_restriction") return "None";
  return undefined;
}

export function parseSessionCookies(rawCookie: string): PlaywrightCookie[] {
  const trimmed = rawCookie.trim();
  if (!trimmed) return [];

  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (Array.isArray(parsed)) {
        const cookies: PlaywrightCookie[] = [];
        for (const item of parsed) {
          if (!item || typeof item !== "object") continue;
          const record = item as Record<string, unknown>;
          const name = typeof record.name === "string" ? record.name.trim() : "";
          const value = typeof record.value === "string" ? record.value : "";
          if (!name) continue;

          const cookie: PlaywrightCookie = {
            name,
            value,
            domain:
              typeof record.domain === "string" && record.domain.trim()
                ? record.domain.trim()
                : ".instagram.com",
            path:
              typeof record.path === "string" && record.path.trim()
                ? record.path.trim()
                : "/",
          };

          const rawExpires =
            typeof record.expires === "number"
              ? record.expires
              : typeof record.expirationDate === "number"
                ? record.expirationDate
                : undefined;
          if (rawExpires !== undefined && Number.isFinite(rawExpires)) {
            cookie.expires = rawExpires;
          }
          if (typeof record.httpOnly === "boolean") {
            cookie.httpOnly = record.httpOnly;
          }
          if (typeof record.secure === "boolean") {
            cookie.secure = record.secure;
          }
          const sameSite = normalizeSameSite(record.sameSite);
          if (sameSite) {
            cookie.sameSite = sameSite;
          }

          cookies.push(cookie);
        }
        return cookies;
      }
    } catch {
      // Fall through to standard Cookie header string parsing
    }
  }

  const cookies: PlaywrightCookie[] = [];
  if (!trimmed.includes("=") && !trimmed.includes(";")) {
    cookies.push({
      name: "sessionid",
      value: trimmed,
      domain: ".instagram.com",
      path: "/",
    });
    return cookies;
  }

  for (const part of trimmed.split(";")) {
    const segment = part.trim();
    if (!segment) continue;
    const eqIdx = segment.indexOf("=");
    if (eqIdx <= 0) continue;
    const name = segment.slice(0, eqIdx).trim();
    const value = segment.slice(eqIdx + 1).trim();
    if (!name) continue;
    cookies.push({
      name,
      value,
      domain: ".instagram.com",
      path: "/",
    });
  }
  return cookies;
}

export function mergePosts(
  target: IgFetchedPost[],
  incoming: IgFetchedPost[]
): void {
  for (const post of incoming) {
    const existingIdx = target.findIndex(
      (p) => p.igPostId === post.igPostId || p.shortcode === post.shortcode
    );
    if (existingIdx === -1) {
      target.push(post);
      continue;
    }

    const existing = target[existingIdx];
    const existingUndated = existing.publishedAt.getTime() <= 0;
    const incomingDated = post.publishedAt.getTime() > 0;
    const existingAllCropped =
      existing.mediaUrls.length === 0 ||
      existing.mediaUrls.every(isCroppedOrThumbnailUrl);
    const incomingHasUncropped = post.mediaUrls.some(
      (u) => !isCroppedOrThumbnailUrl(u)
    );
    const shouldUpgradeMedia =
      (existingAllCropped && incomingHasUncropped) ||
      post.mediaUrls.length > existing.mediaUrls.length;

    if ((existingUndated && incomingDated) || shouldUpgradeMedia) {
      target[existingIdx] = {
        ...existing,
        ...post,
        publishedAt: incomingDated ? post.publishedAt : existing.publishedAt,
        captionRaw:
          post.captionRaw.length >= existing.captionRaw.length
            ? post.captionRaw
            : existing.captionRaw,
        mediaUrls:
          shouldUpgradeMedia ||
          (existingUndated &&
            incomingDated &&
            post.mediaUrls.length >= existing.mediaUrls.length)
            ? post.mediaUrls
            : existing.mediaUrls,
        mediaType: shouldUpgradeMedia ? post.mediaType : existing.mediaType,
      };
    }
  }
}

/**
 * Stage 1 Playwright Adapter: fetches public posts from Instagram profile.
 */
export class PlaywrightIgFetcher implements IIgFetcherAdapter {
  readonly name = "PLAYWRIGHT_IG_FETCHER";

  async fetchRecentPosts(options: IgFetchOptions): Promise<IgFetchedPost[]> {
    const username = options.username.replace(/^@/, "").trim();
    const monthRange = options.month
      ? parseMonthRange(options.month)
      : options.since && options.until
        ? parseWitaDateRange(options.since, options.until)
        : null;
    const limit = resolveEffectiveFetchLimit(
      options.limit,
      Boolean(monthRange)
    );
    const hasSessionCookie = Boolean(
      options.sessionCookie && options.sessionCookie.trim()
    );

    const browser = await chromium.launch({ headless: true });
    try {
      const context = await browser.newContext({
        userAgent:
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        viewport: { width: 1280, height: 900 },
        locale: "id-ID",
      });

      if (hasSessionCookie && options.sessionCookie) {
        const cookies = parseSessionCookies(options.sessionCookie);
        if (cookies.length > 0) {
          await context.addCookies(cookies);
        }
      }

      const page = await context.newPage();
      const interceptedPosts: IgFetchedPost[] = [];
      const pendingResponseTasks = new Set<Promise<void>>();

      page.on("response", (response) => {
        if (isIgTimelineResponseUrl(response.url())) {
          const task = (async () => {
            try {
              const json = (await response.json()) as unknown;
              const extracted = extractPostsFromIgPayload(
                json,
                options.includeVideoThumbnail
              );
              mergePosts(interceptedPosts, extracted);
            } catch {
              // Ignore non-JSON or unrelated API responses
            }
          })();
          pendingResponseTasks.add(task);
          void task.finally(() => pendingResponseTasks.delete(task));
        }
      });

      await page.goto(`https://www.instagram.com/${username}/`, {
        waitUntil: "domcontentloaded",
        timeout: 45000,
      });

      await page
        .waitForSelector('a[href*="/p/"], a[href*="/reel/"]', { timeout: 15000 })
        .catch(() => undefined);
      await page.waitForTimeout(SCROLL_WAIT_MS);
      await settlePendingResponseTasks(pendingResponseTasks);
      await assertNoLoginWall(page, "membuka profil");

      const profileScriptTexts = await page.$$eval(
        'script[type="application/json"]',
        (scripts) => scripts.map((s) => s.textContent ?? "")
      );
      mergePosts(
        interceptedPosts,
        extractPostsFromScriptTexts(
          profileScriptTexts,
          options.includeVideoThumbnail
        )
      );

      if (interceptedPosts.length > 0) {
        if (monthRange) {
          let stagnantScrolls = 0;
          let scrollIterations = 0;
          let stopReason: IgFetchStopReason = "MAX_ITERATIONS";

          for (let i = 0; i < MAX_MONTH_SCROLL_ITERATIONS; i++) {
            await assertNoLoginWall(page, "melakukan scroll bulanan");
            const prevShortcodes = new Set(
              interceptedPosts.map((p) => p.shortcode)
            );
            const prevCount = interceptedPosts.length;

            await scrollProfileGrid(page);
            scrollIterations += 1;
            await waitForScrollPagination(page, pendingResponseTasks);

            const newBatchPosts = interceptedPosts.filter(
              (p) => !prevShortcodes.has(p.shortcode)
            );
            if (
              shouldStopMonthScroll({
                posts: interceptedPosts,
                newBatchPosts,
                monthStart: monthRange.start,
              })
            ) {
              stopReason = "PAST_MONTH_START";
              break;
            }

            if (interceptedPosts.length === prevCount) {
              stagnantScrolls += 1;
              if (stagnantScrolls >= MAX_STAGNANT_SCROLLS) {
                stopReason = "STAGNANT_SCROLL";
                break;
              }
            } else {
              stagnantScrolls = 0;
            }
          }

          options.onDiagnostics?.(
            computeFetchDiagnostics(interceptedPosts, {
              stopReason,
              hasSessionCookie,
              scrollIterations,
            })
          );
          return sortPostsNewestFirst(
            interceptedPosts.filter(
              (p) =>
                p.publishedAt >= monthRange.start &&
                p.publishedAt <= monthRange.end
            )
          );
        }

        let stagnantScrolls = 0;
        let scrollIterations = 0;
        let stopReason: IgFetchStopReason =
          interceptedPosts.length >= limit ? "REACHED_LIMIT" : "MAX_ITERATIONS";

        for (
          let i = 0;
          i < MAX_RECENT_SCROLL_ITERATIONS &&
          shouldContinueRecentScroll({
            currentCount: interceptedPosts.length,
            limit,
            stagnantScrolls,
            maxStagnantScrolls: MAX_STAGNANT_SCROLLS,
          });
          i++
        ) {
          await assertNoLoginWall(page, "melakukan scroll konten terbaru");
          const prevCount = interceptedPosts.length;

          await scrollProfileGrid(page);
          scrollIterations += 1;
          await waitForScrollPagination(page, pendingResponseTasks);

          if (interceptedPosts.length >= limit) {
            stopReason = "REACHED_LIMIT";
            break;
          }

          if (interceptedPosts.length === prevCount) {
            stagnantScrolls += 1;
            if (stagnantScrolls >= MAX_STAGNANT_SCROLLS) {
              stopReason = "STAGNANT_SCROLL";
              break;
            }
          } else {
            stagnantScrolls = 0;
          }
        }

        options.onDiagnostics?.(
          computeFetchDiagnostics(interceptedPosts, {
            stopReason,
            hasSessionCookie,
            scrollIterations,
          })
        );
        return sortPostsNewestFirst(interceptedPosts).slice(0, limit);
      }

      // Fallback DOM scraping for public profile post links
      let prevLinkCount = 0;
      let stagnantScrolls = 0;
      let fallbackScrollIterations = 0;
      let fallbackStopReason: IgFetchStopReason = "MAX_ITERATIONS";
      const maxFallbackIterations = monthRange
        ? MAX_MONTH_SCROLL_ITERATIONS
        : MAX_RECENT_SCROLL_ITERATIONS;

      for (let i = 0; i < maxFallbackIterations; i++) {
        await assertNoLoginWall(page, "melakukan scroll fallback");
        const currentLinkCount = await page.$$eval(
          'a[href*="/p/"], a[href*="/reel/"]',
          (anchors) => anchors.length
        );
        if (!monthRange && currentLinkCount >= limit) {
          fallbackStopReason = "REACHED_LIMIT";
          break;
        }
        if (i > 0 && currentLinkCount === prevLinkCount) {
          stagnantScrolls += 1;
          if (stagnantScrolls >= MAX_STAGNANT_SCROLLS) {
            fallbackStopReason = !hasSessionCookie
              ? "LOGIN_WALL"
              : "STAGNANT_SCROLL";
            break;
          }
        } else {
          stagnantScrolls = 0;
        }
        prevLinkCount = currentLinkCount;

        await scrollProfileGrid(page);
        fallbackScrollIterations += 1;
        await waitForScrollPagination(page, pendingResponseTasks);
      }

      const postLinks = await page.$$eval(
        'a[href*="/p/"], a[href*="/reel/"]',
        (anchors) => {
          const seen = new Set<string>();
          const results: Array<{ href: string; shortcode: string }> = [];
          for (const a of anchors) {
            const href = a.getAttribute("href") || "";
            const match = href.match(/\/(p|reel)\/([A-Za-z0-9_-]+)/);
            if (match && !seen.has(match[2])) {
              seen.add(match[2]);
              results.push({
                href: `https://www.instagram.com/${match[1]}/${match[2]}/`,
                shortcode: match[2],
              });
            }
          }
          return results;
        }
      );

      const targetLinks = monthRange ? postLinks : postLinks.slice(0, limit);
      const fallbackPosts: IgFetchedPost[] = [];
      const allFallbackPosts: IgFetchedPost[] = [];
      let consecutiveOlderCount = 0;

      for (let idx = 0; idx < targetLinks.length; idx++) {
        const item = targetLinks[idx];
        try {
          await page.goto(item.href, {
            waitUntil: "domcontentloaded",
            timeout: 30000,
          });
          await page
            .waitForSelector("article img[src], main img[src]", {
              timeout: 5000,
            })
            .catch(() => undefined);
          await page.waitForTimeout(1000);

          let postData: IgFetchedPost | undefined = interceptedPosts.find(
            (p) => p.shortcode === item.shortcode
          );

          if (!postData) {
            const postScriptTexts = await page.$$eval(
              'script[type="application/json"]',
              (scripts) => scripts.map((s) => s.textContent ?? "")
            );
            const scriptPosts = extractPostsFromScriptTexts(
              postScriptTexts,
              options.includeVideoThumbnail
            );
            postData =
              scriptPosts.find((p) => p.shortcode === item.shortcode) ??
              scriptPosts[0];
          }

          if (!postData) {
            const collectedImages: DomImageCandidate[] = [];
            const collectVisibleImages = async () => {
              const mapElements = (imgs: Element[]) =>
                imgs.map((img) => ({
                  src: img.getAttribute("src"),
                  srcset: img.getAttribute("srcset"),
                  alt: img.getAttribute("alt"),
                  width: img.getAttribute("width")
                    ? Number(img.getAttribute("width"))
                    : null,
                  height: img.getAttribute("height")
                    ? Number(img.getAttribute("height"))
                    : null,
                  naturalWidth:
                    img instanceof HTMLImageElement ? img.naturalWidth : null,
                  naturalHeight:
                    img instanceof HTMLImageElement ? img.naturalHeight : null,
                  isAvatarOrIcon: Boolean(img.closest("header")),
                }));

              const articleImgs = await page.$$eval("article img", mapElements);
              if (articleImgs.length > 0) return articleImgs;
              return page.$$eval("main img", mapElements);
            };

            collectedImages.push(...(await collectVisibleImages()));

            for (let click = 0; click < MAX_CAROUSEL_NEXT_CLICKS; click++) {
              const nextBtn = page
                .locator(
                  'button[aria-label="Next"], button[aria-label="Berikutnya"]'
                )
                .first();
              const isVisible = await nextBtn.isVisible().catch(() => false);
              if (!isVisible) break;
              await nextBtn.click().catch(() => undefined);
              await page.waitForTimeout(450);
              collectedImages.push(...(await collectVisibleImages()));
            }

            const meta = await page.evaluate(() => ({
              metaTitle:
                document
                  .querySelector('meta[property="og:title"]')
                  ?.getAttribute("content") ?? "",
              metaDesc:
                document
                  .querySelector('meta[property="og:description"]')
                  ?.getAttribute("content") ?? "",
              metaImage:
                document
                  .querySelector('meta[property="og:image"]')
                  ?.getAttribute("content") ?? "",
              datetime:
                document
                  .querySelector("time[datetime]")
                  ?.getAttribute("datetime") ?? "",
            }));

            const mediaUrls = extractDomPostMediaUrls({
              images: collectedImages,
              metaImage: meta.metaImage,
            });
            if (mediaUrls.length === 0) continue;

            const parsed = IgFetchedPostSchema.safeParse({
              igPostId: item.shortcode,
              shortcode: item.shortcode,
              permalink: item.href,
              captionRaw: meta.metaDesc || meta.metaTitle,
              mediaType: mediaUrls.length > 1 ? "CAROUSEL" : "IMAGE",
              publishedAt: meta.datetime
                ? new Date(meta.datetime)
                : new Date(),
              mediaUrls,
            });
            if (parsed.success) {
              postData = parsed.data;
            }
          }

          if (postData) {
            allFallbackPosts.push(postData);
            if (monthRange) {
              if (postData.publishedAt < monthRange.start) {
                if (idx >= 3) {
                  consecutiveOlderCount += 1;
                  if (consecutiveOlderCount >= 3) {
                    fallbackStopReason = "PAST_MONTH_START";
                    break;
                  }
                }
                continue;
              }
              consecutiveOlderCount = 0;
              if (postData.publishedAt > monthRange.end) {
                continue;
              }
            }
            fallbackPosts.push(postData);
          }
        } catch {
          // Skip individual post errors so remaining posts still sync
        }
      }

      options.onDiagnostics?.(
        computeFetchDiagnostics(allFallbackPosts, {
          stopReason: fallbackStopReason,
          hasSessionCookie,
          scrollIterations: fallbackScrollIterations,
        })
      );
      return sortPostsNewestFirst(fallbackPosts);
    } finally {
      await browser.close();
    }
  }
}
