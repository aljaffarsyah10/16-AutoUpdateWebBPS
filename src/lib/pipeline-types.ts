import type {
  ActivityStage,
  ActivityStatus,
  BpsUploadStatus,
  IgFetchStatus,
  IgMediaType,
} from "@/generated/prisma/enums";

export interface ApiSuccessResponse<T> {
  success: true;
  data: T;
  error: null;
}

export interface ApiErrorResponse {
  success: false;
  data: null;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export type ApiResponse<T> = ApiSuccessResponse<T> | ApiErrorResponse;

export interface IgMediaFileItem {
  id: string;
  igPostId: string;
  slideIndex: number;
  fileName: string;
  filePath: string;
  fileSize: number;
  width: number;
  height: number;
  isPrimary: boolean;
}

export interface IgPostItem {
  id: string;
  igPostId: string;
  shortcode: string;
  permalink: string;
  captionRaw: string;
  mediaType: IgMediaType;
  mediaCount: number;
  publishedAt: string;
  fetchStatus: IgFetchStatus;
  errorMessage: string | null;
  mediaFiles: IgMediaFileItem[];
}

export const BPS_ARTICLE_CATEGORIES = [
  "Siaran Pers",
  "Sensus dan Survey",
  "Statistik Lain",
] as const;

export type BpsArticleCategory = (typeof BPS_ARTICLE_CATEGORIES)[number];

export interface BpsPublishJobItem {
  id: string;
  igPostId: string;
  editedTitle: string;
  editedContent: string;
  editedTitleEn?: string | null;
  editedContentEn?: string | null;
  tags?: string | null;
  newsDate?: string | null;
  category: string;
  uploadStatus: BpsUploadStatus;
  retryCount: number;
  bpsPostId: string | null;
  bpsPublishedUrl: string | null;
  errorMessage: string | null;
  errorScreenshotPath?: string | null;
  createdAt: string;
  updatedAt: string;
  igPost: {
    id: string;
    shortcode: string;
    permalink: string;
    captionRaw: string;
    publishedAt?: string;
    mediaFiles: IgMediaFileItem[];
  };
  approvedBy?: {
    id: string;
    name: string;
    email: string;
  } | null;
}

export interface DashboardStats {
  totalPosts: number;
  downloadedPosts: number;
  failedDownloadPosts: number;
  downloadedJpgCount: number;
  readyForReviewCount: number;
  queuedCount: number;
  uploadingCount: number;
  publishedCount: number;
  failedUploadCount: number;
}

export interface ActivityLogItem {
  id: string;
  stage: ActivityStage;
  action: string;
  status: ActivityStatus;
  message: string;
  screenshotPath: string | null;
  metadataJson: string | null;
  createdAt: string;
}

export interface DashboardPayload {
  stats: DashboardStats;
  status: {
    syncRunning: boolean;
    queueRunning: boolean;
    scheduler: {
      started: boolean;
      cronExpression: string | null;
    };
  };
  recentLogs: ActivityLogItem[];
}

export function getMediaPreviewUrl(mediaFileId: string): string {
  return `/api/media/${mediaFileId}`;
}

export function getMediaDownloadUrl(mediaFileId: string): string {
  return `/api/media/${mediaFileId}?download=1`;
}

export function getPostDownloadZipUrl(postId: string): string {
  return `/api/instagram/posts/${postId}/download-zip`;
}

export function getErrorScreenshotUrl(jobId: string): string {
  return `/api/logs/screenshots/${jobId}`;
}

export function formatFileSizeKb(bytes: number): string {
  const kb = Math.max(1, Math.round(bytes / 1024));
  return `${kb} KB`;
}

export function formatIndoDateTime(isoString: string): string {
  const date = new Date(isoString);
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

export function formatIndoDate(isoString: string): string {
  const date = new Date(isoString);
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}
