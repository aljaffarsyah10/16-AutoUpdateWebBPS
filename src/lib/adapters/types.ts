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

export interface IgFetchOptions {
  username: string;
  limit: number;
  includeVideoThumbnail: boolean;
  month?: string;
  sessionCookie?: string;
}

/**
 * Stage 1 Adapter Contract: Fetches posts & metadata from Instagram.
 */
export interface IIgFetcherAdapter {
  readonly name: string;
  fetchRecentPosts(options: IgFetchOptions): Promise<IgFetchedPost[]>;
}

export const BpsUploadPayloadSchema = z.object({
  jobId: z.string().min(1),
  title: z.string().min(1).max(200),
  content: z.string().min(1),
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
