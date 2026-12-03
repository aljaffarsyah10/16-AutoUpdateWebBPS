import { chromium } from "playwright";
import {
  IgFetchedPostSchema,
  type IgFetchedPost,
  type IgFetchOptions,
  type IIgFetcherAdapter,
} from "@/lib/adapters/types";

interface IgTimelineEdgeNode {
  id?: string;
  shortcode?: string;
  __typename?: string;
  is_video?: boolean;
  taken_at_timestamp?: number;
  display_url?: string;
  thumbnail_src?: string;
  edge_media_to_caption?: {
    edges?: Array<{ node?: { text?: string } }>;
  };
  edge_sidecar_to_children?: {
    edges?: Array<{
      node?: {
        is_video?: boolean;
        display_url?: string;
      };
    }>;
  };
}

interface IgWebProfileResponse {
  data?: {
    user?: {
      edge_owner_to_timeline_media?: {
        edges?: Array<{ node?: IgTimelineEdgeNode }>;
      };
    };
  };
}

function mapGraphNodeToPost(
  node: IgTimelineEdgeNode,
  includeVideoThumbnail: boolean
): IgFetchedPost | null {
  if (!node.shortcode) return null;

  const shortcode = node.shortcode;
  const igPostId = node.id || shortcode;
  const permalink = `https://www.instagram.com/p/${shortcode}/`;
  const captionRaw =
    node.edge_media_to_caption?.edges?.[0]?.node?.text ?? "";
  const publishedAt = node.taken_at_timestamp
    ? new Date(node.taken_at_timestamp * 1000)
    : new Date();

  let mediaType: "IMAGE" | "CAROUSEL" | "VIDEO" = "IMAGE";
  const mediaUrls: string[] = [];

  const sidecarEdges = node.edge_sidecar_to_children?.edges;
  if (sidecarEdges && sidecarEdges.length > 0) {
    mediaType = "CAROUSEL";
    for (const edge of sidecarEdges) {
      const url = edge.node?.display_url;
      if (url) mediaUrls.push(url);
    }
  } else if (node.is_video || node.__typename === "GraphVideo") {
    mediaType = "VIDEO";
    if (includeVideoThumbnail) {
      const thumb = node.display_url || node.thumbnail_src;
      if (thumb) mediaUrls.push(thumb);
    }
  } else {
    mediaType = "IMAGE";
    if (node.display_url) mediaUrls.push(node.display_url);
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

/**
 * Stage 1 Playwright Adapter: fetches public posts from Instagram profile.
 */
export class PlaywrightIgFetcher implements IIgFetcherAdapter {
  readonly name = "PLAYWRIGHT_IG_FETCHER";

  async fetchRecentPosts(options: IgFetchOptions): Promise<IgFetchedPost[]> {
    const username = options.username.replace(/^@/, "").trim();
    const limit = Math.max(1, Math.min(options.limit, 30));

    const browser = await chromium.launch({ headless: true });
    try {
      const context = await browser.newContext({
        userAgent:
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        viewport: { width: 1280, height: 900 },
        locale: "id-ID",
      });

      const page = await context.newPage();
      const interceptedPosts: IgFetchedPost[] = [];

      page.on("response", async (response) => {
        const url = response.url();
        if (
          url.includes("web_profile_info") ||
          url.includes("graphql/query")
        ) {
          try {
            const json = (await response.json()) as IgWebProfileResponse;
            const edges =
              json.data?.user?.edge_owner_to_timeline_media?.edges ?? [];
            for (const edge of edges) {
              if (!edge.node) continue;
              const mapped = mapGraphNodeToPost(
                edge.node,
                options.includeVideoThumbnail
              );
              if (
                mapped &&
                !interceptedPosts.some((p) => p.igPostId === mapped.igPostId)
              ) {
                interceptedPosts.push(mapped);
              }
            }
          } catch {
            // Ignore non-JSON or unrelated GraphQL responses
          }
        }
      });

      await page.goto(`https://www.instagram.com/${username}/`, {
        waitUntil: "networkidle",
        timeout: 45000,
      });

      await page.waitForTimeout(2000);

      if (interceptedPosts.length > 0) {
        return interceptedPosts.slice(0, limit);
      }

      // Fallback DOM scraping for public profile post links
      const postLinks = await page.$$eval('a[href*="/p/"]', (anchors) => {
        const seen = new Set<string>();
        const results: Array<{ href: string; shortcode: string }> = [];
        for (const a of anchors) {
          const href = a.getAttribute("href") || "";
          const match = href.match(/\/p\/([A-Za-z0-9_-]+)/);
          if (match && !seen.has(match[1])) {
            seen.add(match[1]);
            results.push({
              href: `https://www.instagram.com/p/${match[1]}/`,
              shortcode: match[1],
            });
          }
        }
        return results;
      });

      const fallbackPosts: IgFetchedPost[] = [];
      for (const item of postLinks.slice(0, limit)) {
        try {
          await page.goto(item.href, {
            waitUntil: "domcontentloaded",
            timeout: 30000,
          });
          await page.waitForTimeout(1500);

          const extracted = await page.evaluate(() => {
            const metaTitle =
              document
                .querySelector('meta[property="og:title"]')
                ?.getAttribute("content") ?? "";
            const metaDesc =
              document
                .querySelector('meta[property="og:description"]')
                ?.getAttribute("content") ?? "";
            const metaImage =
              document
                .querySelector('meta[property="og:image"]')
                ?.getAttribute("content") ?? "";
            const timeEl = document.querySelector("time[datetime]");
            const datetime = timeEl?.getAttribute("datetime") ?? "";

            const imgs = Array.from(
              document.querySelectorAll("article img[src]")
            )
              .map((img) => img.getAttribute("src") || "")
              .filter((src) => src.startsWith("http"));

            return {
              caption: metaDesc || metaTitle,
              datetime,
              mediaUrls: imgs.length > 0 ? imgs : metaImage ? [metaImage] : [],
            };
          });

          const uniqueUrls = Array.from(new Set(extracted.mediaUrls));
          if (uniqueUrls.length === 0) continue;

          const parsed = IgFetchedPostSchema.safeParse({
            igPostId: item.shortcode,
            shortcode: item.shortcode,
            permalink: item.href,
            captionRaw: extracted.caption,
            mediaType: uniqueUrls.length > 1 ? "CAROUSEL" : "IMAGE",
            publishedAt: extracted.datetime
              ? new Date(extracted.datetime)
              : new Date(),
            mediaUrls: uniqueUrls,
          });

          if (parsed.success) {
            fallbackPosts.push(parsed.data);
          }
        } catch {
          // Skip individual post errors so remaining posts still sync
        }
      }

      return fallbackPosts;
    } finally {
      await browser.close();
    }
  }
}
