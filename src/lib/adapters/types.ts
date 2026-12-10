import { z } from "zod";

export const IgFetchedPostSchema = z.object({
  igPostId: z.string().min(1),
  shortcode: z.string().min(1),
  permalink: z.string().url(),
  captionRaw: z.string().default(""),
  mediaType: z.enum(["IMAGE", "CAROUSEL", "VIDEO"]),
  publishedAt: z.date(),
  mediaUrls: z.array(z.string().url()).min(1),
});

export type IgFetchedPost = z.infer<typeof IgFetchedPostSchema>;

export type IgFetchStopReason =
  | "REACHED_LIMIT"
  | "PAST_MONTH_START"
  | "STAGNANT_SCROLL"
  | "MAX_ITERATIONS"
  | "LOGIN_WALL"
  | "COMPLETED";

export interface IgFetchDiagnostics {
  totalInterceptedCount: number;
  oldestFetchedAt: Date | null;
  newestFetchedAt: Date | null;
  stopReason?: IgFetchStopReason;
  hasSessionCookie?: boolean;
  scrollIterations?: number;
}

export interface IgFetchOptions {
  username: string;
  limit: number;
  includeVideoThumbnail: boolean;
  month?: string;
  since?: string;
  until?: string;
  sessionCookie?: string;
  onDiagnostics?: (diag: IgFetchDiagnostics) => void;
}

/**
 * Stage 1 Adapter Contract: Fetches posts & metadata from Instagram.
 */
export interface IIgFetcherAdapter {
  readonly name: string;
  fetchRecentPosts(options: IgFetchOptions): Promise<IgFetchedPost[]>;
}

export const BPS_ACTIVITY_CATEGORIES = [
  "Siaran Pers",
  "Sensus dan Survey",
  "Statistik Lain",
] as const;

export type BpsActivityCategory = (typeof BPS_ACTIVITY_CATEGORIES)[number];

export const BpsUploadPayloadSchema = z.object({
  jobId: z.string().min(1),
  title: z.string().min(1).max(255),
  content: z.string().min(1),
  titleEn: z.string().min(1).max(255).optional(),
  contentEn: z.string().min(1).optional(),
  tags: z.string().max(100).optional(),
  category: z.string().min(1),
  publishedAt: z.date(),
  primaryImagePath: z.string().min(1),
  additionalImagePaths: z.array(z.string()).default([]),
});

export type BpsUploadPayload = z.infer<typeof BpsUploadPayloadSchema>;

export interface BpsUploadResult {
  success: boolean;
  bpsPostId?: string;
  bpsPublishedUrl?: string;
  needsManualAction?: boolean;
  errorCode?: string;
  errorMessage?: string;
  errorScreenshotPath?: string;
}

/**
 * Stage 2 Adapter Contract: Uploads curated article + JPG to Web BPS.
 */
export interface IBpsUploadAdapter {
  readonly name: string;
  uploadPost(payload: BpsUploadPayload): Promise<BpsUploadResult>;
  testConnection(): Promise<{ ok: boolean; message: string }>;
}
