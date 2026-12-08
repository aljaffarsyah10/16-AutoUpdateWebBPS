"use client";

import { useState } from "react";
import Image from "next/image";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FolderArchive,
  Image as ImageIcon,
  RotateCcw,
} from "lucide-react";
import { PipelineStatusBadge } from "@/components/shared/PipelineStatusBadge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  formatFileSizeKb,
  formatIndoDateTime,
  getMediaDownloadUrl,
  getMediaPreviewUrl,
  getPostDownloadZipUrl,
  type IgPostItem,
} from "@/lib/pipeline-types";

export interface CarouselPreviewModalProps {
  post: IgPostItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRetryDownload?: (postId: string) => Promise<void> | void;
  isRetrying?: boolean;
}

/**
 * Displays all .jpg slides, full raw caption, and file metadata for a Stage 1 Instagram post.
 */
export function CarouselPreviewModal({
  post,
  open,
  onOpenChange,
  onRetryDownload,
  isRetrying = false,
}: CarouselPreviewModalProps) {
  const [slideState, setSlideState] = useState<{
    postId: string | null;
    index: number;
  }>({ postId: post?.id ?? null, index: 0 });
  const [failedMediaIds, setFailedMediaIds] = useState<Record<string, boolean>>(
    {}
  );

  if (!post) {
    return null;
  }

  const activeSlideIndex =
    slideState.postId === post.id ? slideState.index : 0;
  const slides = post.mediaFiles;
  const safeIndex = Math.min(activeSlideIndex, Math.max(0, slides.length - 1));
  const activeSlide = slides[safeIndex];
  const hasMultipleSlides = slides.length > 1;
  const isSlideImageFailed = activeSlide
    ? Boolean(failedMediaIds[activeSlide.id])
    : false;

  function setActiveSlideIndex(nextIndex: number) {
    if (!post) return;
    setSlideState({ postId: post.id, index: nextIndex });
  }

  function handlePrevSlide() {
    setActiveSlideIndex(
      activeSlideIndex > 0 ? activeSlideIndex - 1 : slides.length - 1
    );
  }

  function handleNextSlide() {
    setActiveSlideIndex(
      activeSlideIndex < slides.length - 1 ? activeSlideIndex + 1 : 0
    );
  }

  function handleDownloadJpg() {
    if (!activeSlide) return;
    const link = document.createElement("a");
    link.href = getMediaDownloadUrl(activeSlide.id);
    link.download = activeSlide.fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  function handleDownloadAllZip() {
    if (!post || !hasMultipleSlides) return;
    const link = document.createElement("a");
    link.href = getPostDownloadZipUrl(post.id);
    link.download = `${post.shortcode}_jpg.zip`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto p-6 sm:max-w-3xl">
        <DialogHeader className="space-y-2 pr-8">
          <div className="flex flex-wrap items-center gap-2">
            <PipelineStatusBadge status={post.fetchStatus} />
            <span className="rounded-md border border-border bg-muted px-2 py-1 font-mono text-xs text-text-secondary">
              {post.shortcode}
            </span>
            <span className="text-xs text-muted-foreground tabular-nums">
              {formatIndoDateTime(post.publishedAt)}
            </span>
          </div>
          <DialogTitle className="text-base font-medium text-foreground">
            Pratinjau konten Instagram @bps_sitaro
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Periksa seluruh slide .jpg hasil konversi dan teks caption asli sebelum masuk ke antrean Web BPS.
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 gap-6 pt-2 md:grid-cols-12">
          {/* Left column: .jpg Slide viewer & carousel controls */}
          <div className="space-y-3 md:col-span-6">
            <div className="relative overflow-hidden rounded-xl border border-border bg-muted/40">
              {activeSlide && !isSlideImageFailed ? (
                <Image
                  src={getMediaPreviewUrl(activeSlide.id)}
                  alt={`${post.shortcode} slide ${activeSlide.slideIndex}`}
                  width={800}
                  height={1000}
                  loading="eager"
                  unoptimized
                  onError={() =>
                    setFailedMediaIds((prev) => ({
                      ...prev,
                      [activeSlide.id]: true,
                    }))
                  }
                  className="aspect-[4/5] w-full bg-background object-contain"
                />
              ) : (
                <div className="flex aspect-[4/5] w-full flex-col items-center justify-center gap-2 text-muted-foreground">
                  <ImageIcon className="h-6 w-6" strokeWidth={1.5} aria-hidden="true" />
                  <span className="text-xs">
                    {activeSlide
                      ? "Pratinjau .jpg gagal dimuat"
                      : "Berkas .jpg belum tersedia"}
                  </span>
                </div>
              )}

              {hasMultipleSlides && (
                <>
                  <button
                    type="button"
                    onClick={handlePrevSlide}
                    aria-label="Slide sebelumnya"
                    className="absolute top-1/2 left-2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg border border-border bg-card text-foreground transition-colors duration-150 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <ChevronLeft className="h-4 w-4" strokeWidth={1.5} />
                  </button>
                  <button
                    type="button"
                    onClick={handleNextSlide}
                    aria-label="Slide berikutnya"
                    className="absolute top-1/2 right-2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg border border-border bg-card text-foreground transition-colors duration-150 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <ChevronRight className="h-4 w-4" strokeWidth={1.5} />
                  </button>
                  <span className="absolute right-2 bottom-2 rounded-md border border-border bg-card px-2 py-1 text-xs font-medium text-foreground tabular-nums">
                    Slide {safeIndex + 1} dari {slides.length}
                  </span>
                </>
              )}
            </div>

            {hasMultipleSlides && (
              <div
                className="flex flex-wrap items-center gap-2"
                role="tablist"
                aria-label="Daftar slide carousel"
              >
                {slides.map((slide, index) => {
                  const isActive = index === safeIndex;
                  return (
                    <button
                      key={slide.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setActiveSlideIndex(index)}
                      className={
                        isActive
                          ? "flex items-center gap-1.5 rounded-lg border border-primary bg-status-info-bg px-2.5 py-1.5 text-xs font-medium text-primary transition-colors duration-150 tabular-nums"
                          : "flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs text-text-secondary transition-colors duration-150 hover:bg-muted tabular-nums"
                      }
                    >
                      <span>Slide {slide.slideIndex}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right column: File metadata & raw caption */}
          <div className="flex flex-col space-y-4 md:col-span-6">
            {post.fetchStatus === "FAILED_DOWNLOAD" && post.errorMessage && (
              <div className="flex items-start gap-2 rounded-lg border border-status-danger-border bg-status-danger-bg p-3 text-xs text-status-danger">
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <span>{post.errorMessage}</span>
              </div>
            )}

            {activeSlide && (
              <div className="rounded-xl border border-border bg-muted/30 p-4">
                <h3 className="text-xs font-medium text-text-secondary">
                  Metadata berkas .jpg
                </h3>
                <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                  <div className="col-span-2">
                    <dt className="text-muted-foreground">Nama berkas</dt>
                    <dd className="mt-0.5 truncate font-mono text-foreground tabular-nums">
                      {activeSlide.fileName}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Ukuran berkas</dt>
                    <dd className="mt-0.5 font-mono text-foreground tabular-nums">
                      {formatFileSizeKb(activeSlide.fileSize)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Dimensi</dt>
                    <dd className="mt-0.5 font-mono text-foreground tabular-nums">
                      {activeSlide.width} × {activeSlide.height} px
                    </dd>
                  </div>
                </dl>
              </div>
            )}

            <div className="flex flex-1 flex-col space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-medium text-text-secondary">
                  Caption asli Instagram
                </h3>
                <a
                  href={post.permalink}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                >
                  <span>Buka di Instagram</span>
                  <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                </a>
              </div>
              <div className="max-h-60 flex-1 overflow-y-auto rounded-xl border border-border bg-card p-3 text-sm leading-relaxed whitespace-pre-line text-foreground">
                {post.captionRaw}
              </div>
            </div>
          </div>
        </div>

        <DialogFooter className="-mx-6 -mb-6 mt-4 flex flex-col-reverse gap-2 border-t border-border bg-muted/40 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-xs text-muted-foreground tabular-nums">
            Total media: {post.mediaCount} slide
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {post.fetchStatus === "FAILED_DOWNLOAD" && (
              <Button
                type="button"
                variant="outline"
                disabled={isRetrying}
                onClick={() => void onRetryDownload?.(post.id)}
                className="gap-1.5"
              >
                <RotateCcw
                  className={isRetrying ? "h-4 w-4 animate-spin" : "h-4 w-4"}
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <span>{isRetrying ? "Mengunduh ulang..." : "Coba unduh ulang"}</span>
              </Button>
            )}
            {hasMultipleSlides && (
              <Button
                type="button"
                variant="outline"
                onClick={handleDownloadAllZip}
                className="gap-1.5"
              >
                <FolderArchive
                  className="h-4 w-4"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <span>Unduh semua (.zip)</span>
              </Button>
            )}
            <Button
              type="button"
              onClick={handleDownloadJpg}
              disabled={!activeSlide}
              className="gap-1.5 bg-[#005B96] text-white hover:bg-[#004a7a]"
            >
              <Download className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              <span>Unduh .jpg</span>
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
