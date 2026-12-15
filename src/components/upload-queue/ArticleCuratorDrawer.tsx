"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  AlertCircle,
  Check,
  Image as ImageIcon,
  Languages,
  Save,
  Send,
  SkipForward,
} from "lucide-react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { PipelineStatusBadge } from "@/components/shared/PipelineStatusBadge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  BPS_ARTICLE_CATEGORIES,
  formatFileSizeKb,
  getMediaPreviewUrl,
  type BpsArticleCategory,
  type BpsPublishJobItem,
} from "@/lib/pipeline-types";
import { cn } from "@/lib/utils";

const CATEGORIES = BPS_ARTICLE_CATEGORIES;

const curatorSchema = z.object({
  editedTitle: z
    .string()
    .trim()
    .min(5, "Judul (Indonesia) minimal 5 karakter")
    .max(255, "Judul (Indonesia) maksimal 255 karakter"),
  category: z.enum(["Siaran Pers", "Sensus dan Survey", "Statistik Lain"]),
  editedContent: z
    .string()
    .trim()
    .min(10, "Rincian (Indonesia) minimal 10 karakter"),
  editedTitleEn: z
    .string()
    .trim()
    .max(255, "Judul (English) maksimal 255 karakter"),
  editedContentEn: z.string().trim(),
  tags: z.string().trim().max(100, "Tags maksimal 100 karakter"),
  newsDate: z.string().trim(),
});

type CuratorFormValues = z.infer<typeof curatorSchema>;

export type CuratorSubmitAction = "approve" | "draft" | "skip";

export interface CuratorSubmitPayload extends CuratorFormValues {
  primaryMediaFileId: string | null;
  hasChanges: boolean;
}

export interface ArticleCuratorDrawerProps {
  job: BpsPublishJobItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaveJob: (
    jobId: string,
    action: CuratorSubmitAction,
    values: CuratorSubmitPayload
  ) => Promise<{ ok: boolean; error?: string }>;
}

function normalizeCategory(category: string): BpsArticleCategory {
  if ((CATEGORIES as readonly string[]).includes(category)) {
    return category as BpsArticleCategory;
  }
  return "Statistik Lain";
}

function toDateInputValue(isoOrDate?: string | null): string {
  if (!isoOrDate) return "";
  const parsed = new Date(isoOrDate);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toISOString().slice(0, 10);
}

/**
 * Slide-over curator editor for reviewing and approving a Stage 2 BPS publish job.
 */
export function ArticleCuratorDrawer({
  job,
  open,
  onOpenChange,
  onSaveJob,
}: ArticleCuratorDrawerProps) {
  const [primarySelection, setPrimarySelection] = useState<{
    jobId: string | null;
    mediaId: string | null;
  }>({ jobId: null, mediaId: null });
  const [failedMediaIds, setFailedMediaIds] = useState<Record<string, boolean>>(
    {}
  );
  const [actionError, setActionError] = useState<{
    jobId: string;
    message: string;
  } | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isTranslating, setIsTranslating] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    getValues,
    setValue,
    control,
    formState: { errors, isDirty },
  } = useForm<CuratorFormValues>({
    resolver: zodResolver(curatorSchema),
    defaultValues: {
      editedTitle: "",
      category: "Statistik Lain",
      editedContent: "",
      editedTitleEn: "",
      editedContentEn: "",
      tags: "",
      newsDate: "",
    },
  });

  const titleValue = useWatch({ control, name: "editedTitle" }) ?? "";
  const titleEnValue = useWatch({ control, name: "editedTitleEn" }) ?? "";
  const tagsValue = useWatch({ control, name: "tags" }) ?? "";

  useEffect(() => {
    if (!job) return;
    reset({
      editedTitle: job.editedTitle,
      category: normalizeCategory(job.category),
      editedContent: job.editedContent,
      editedTitleEn: job.editedTitleEn ?? "",
      editedContentEn: job.editedContentEn ?? "",
      tags: job.tags ?? "",
      newsDate: toDateInputValue(job.newsDate ?? job.igPost.publishedAt),
    });
  }, [job, reset]);

  if (!job) {
    return null;
  }

  const mediaFiles = job.igPost.mediaFiles;
  const defaultPrimary =
    mediaFiles.find((file) => file.isPrimary) ?? mediaFiles[0];
  const selectedPrimaryId =
    primarySelection.jobId === job.id
      ? primarySelection.mediaId
      : (defaultPrimary?.id ?? null);
  const primaryChanged =
    selectedPrimaryId !== null && selectedPrimaryId !== (defaultPrimary?.id ?? null);
  const hasMultipleSlides = mediaFiles.length > 1;
  const isPublished = job.uploadStatus === "PUBLISHED";
  const isBusy = isSaving;
  const visibleActionError =
    actionError?.jobId === job.id ? actionError.message : null;

  async function executeSave(
    action: CuratorSubmitAction,
    values: CuratorFormValues
  ) {
    if (!job || isBusy) return;
    setActionError(null);
    setIsSaving(true);

    try {
      const result = await onSaveJob(job.id, action, {
        ...values,
        primaryMediaFileId: selectedPrimaryId,
        hasChanges: isDirty || primaryChanged,
      });

      if (!result.ok) {
        setActionError({
          jobId: job.id,
          message: result.error ?? "Gagal menyimpan perubahan artikel.",
        });
        return;
      }

      onOpenChange(false);
    } finally {
      setIsSaving(false);
    }
  }

  async function handleAutoTranslate() {
    if (!job || isBusy || isTranslating) return;
    const current = getValues();
    if (!current.editedTitle.trim() || !current.editedContent.trim()) {
      setActionError({
        jobId: job.id,
        message: "Isi Judul dan Rincian (Indonesia) terlebih dahulu sebelum menerjemahkan.",
      });
      return;
    }

    setActionError(null);
    setIsTranslating(true);
    try {
      const response = await fetch("/api/upload-queue/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: current.editedTitle,
          content: current.editedContent,
        }),
      });
      const payload = (await response.json().catch(() => null)) as {
        success?: boolean;
        data?: { titleEn?: string; contentEn?: string; provider?: string };
        error?: { message?: string };
      } | null;

      if (!response.ok || !payload?.success || !payload.data?.titleEn || !payload.data?.contentEn) {
        setActionError({
          jobId: job.id,
          message:
            payload?.error?.message ||
            "Gagal menerjemahkan konten ke English. Silakan isi manual.",
        });
        return;
      }

      setValue("editedTitleEn", payload.data.titleEn, { shouldDirty: true });
      setValue("editedContentEn", payload.data.contentEn, { shouldDirty: true });
      if (payload.data.provider === "offline_fallback") {
        setActionError({
          jobId: job.id,
          message:
            "Terjemahan memakai kamus offline (API publik 429). Tinjau teks English atau isi GEMINI_API_KEY / OPENAI_API_KEY di Pengaturan.",
        });
      }
    } catch {
      setActionError({
        jobId: job.id,
        message: "Gagal menghubungi layanan terjemahan.",
      });
    } finally {
      setIsTranslating(false);
    }
  }

  function submitWithAction(action: CuratorSubmitAction) {
    if (action === "skip") {
      const currentValues = getValues();
      void executeSave("skip", currentValues);
      return;
    }

    void handleSubmit((values) => executeSave(action, values))();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="top-0 right-0 bottom-0 left-auto flex h-full max-h-screen w-full max-w-full translate-x-0 translate-y-0 flex-col gap-0 rounded-none border-l border-border bg-card p-0 sm:max-w-xl sm:rounded-l-xl">
        <DialogHeader className="border-b border-border px-6 py-4 pr-12">
          <div className="flex flex-wrap items-center gap-2">
            <PipelineStatusBadge status={job.uploadStatus} />
            <span className="rounded-md border border-border bg-muted px-2 py-0.5 font-mono text-xs text-text-secondary">
              {job.igPost.shortcode}
            </span>
          </div>
          <DialogTitle className="mt-1 text-base font-medium text-foreground">
            Kurasi artikel Web BPS
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Sunting judul, kategori, isi berita, dan gambar utama .jpg sebelum dikirim ke antrean unggah Web BPS.
          </DialogDescription>
        </DialogHeader>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            submitWithAction("approve");
          }}
          className="flex min-h-0 flex-1 flex-col"
        >
          <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
            {visibleActionError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-status-danger-border bg-status-danger-bg p-3 text-xs text-status-danger"
              >
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <span>{visibleActionError}</span>
              </div>
            )}

            {job.errorMessage && (
              <div className="space-y-2 rounded-lg border border-status-danger-border bg-status-danger-bg p-3 text-xs text-status-danger">
                <p>{job.errorMessage}</p>
                {job.errorScreenshotPath && (
                  <a
                    href={`/api/logs/screenshots/${job.id}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-medium underline"
                  >
                    Lihat screenshot error Web BPS
                  </a>
                )}
              </div>
            )}

            {/* Judul berita (Indonesia) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="curator-edited-title"
                  className="text-xs font-medium text-foreground"
                >
                  Judul (Indonesia)
                </label>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {titleValue.length} / 255
                </span>
              </div>
              <Input
                id="curator-edited-title"
                maxLength={255}
                disabled={isPublished || isBusy}
                aria-invalid={Boolean(errors.editedTitle)}
                {...register("editedTitle")}
              />
              {errors.editedTitle && (
                <p className="text-xs text-status-danger">
                  {errors.editedTitle.message}
                </p>
              )}
            </div>

            {/* Jenis Kegiatan & Tanggal */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="curator-category"
                  className="text-xs font-medium text-foreground"
                >
                  Jenis Kegiatan Web BPS
                </label>
                <select
                  id="curator-category"
                  disabled={isPublished || isBusy}
                  aria-invalid={Boolean(errors.category)}
                  className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground outline-none transition-colors duration-150 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60"
                  {...register("category")}
                >
                  {CATEGORIES.map((category) => (
                    <option key={category} value={category}>
                      {category}
                    </option>
                  ))}
                </select>
                {errors.category && (
                  <p className="text-xs text-status-danger">
                    {errors.category.message}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="curator-news-date"
                  className="text-xs font-medium text-foreground"
                >
                  Tanggal Berita
                </label>
                <Input
                  id="curator-news-date"
                  type="date"
                  disabled={isPublished || isBusy}
                  {...register("newsDate")}
                />
              </div>
            </div>

            {/* Rincian (Indonesia) */}
            <div className="space-y-1.5">
              <label
                htmlFor="curator-edited-content"
                className="text-xs font-medium text-foreground"
              >
                Rincian (Indonesia)
              </label>
              <textarea
                id="curator-edited-content"
                rows={6}
                disabled={isPublished || isBusy}
                aria-invalid={Boolean(errors.editedContent)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm leading-relaxed text-foreground outline-none transition-colors duration-150 placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60"
                {...register("editedContent")}
              />
              {errors.editedContent && (
                <p className="text-xs text-status-danger">
                  {errors.editedContent.message}
                </p>
              )}
            </div>

            {/* Bagian English (Required di Web BPS) */}
            <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-foreground">
                  Konten English (Wajib di Web BPS)
                </span>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isPublished || isBusy || isTranslating}
                    onClick={() => void handleAutoTranslate()}
                    className="h-7 gap-1 px-2 text-xs"
                  >
                    <Languages className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                    <span>{isTranslating ? "Menerjemahkan..." : "Auto-Terjemahkan"}</span>
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={isPublished || isBusy || isTranslating}
                    onClick={() => {
                      const current = getValues();
                      if (!current.editedTitleEn.trim()) {
                        setValue("editedTitleEn", current.editedTitle, {
                          shouldDirty: true,
                        });
                      }
                      if (!current.editedContentEn.trim()) {
                        setValue("editedContentEn", current.editedContent, {
                          shouldDirty: true,
                        });
                      }
                    }}
                    className="h-7 px-2 text-xs"
                  >
                    Salin ID
                  </Button>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="curator-edited-title-en"
                    className="text-xs font-medium text-foreground"
                  >
                    Judul (English)
                  </label>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {titleEnValue.length} / 255
                  </span>
                </div>
                <Input
                  id="curator-edited-title-en"
                  maxLength={255}
                  placeholder="Kosongkan untuk fallback otomatis dari Judul Indonesia"
                  disabled={isPublished || isBusy}
                  aria-invalid={Boolean(errors.editedTitleEn)}
                  {...register("editedTitleEn")}
                />
                {errors.editedTitleEn && (
                  <p className="text-xs text-status-danger">
                    {errors.editedTitleEn.message}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="curator-edited-content-en"
                  className="text-xs font-medium text-foreground"
                >
                  Rincian (English)
                </label>
                <textarea
                  id="curator-edited-content-en"
                  rows={4}
                  placeholder="Kosongkan untuk fallback otomatis dari Rincian Indonesia"
                  disabled={isPublished || isBusy}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm leading-relaxed text-foreground outline-none transition-colors duration-150 placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60"
                  {...register("editedContentEn")}
                />
              </div>
            </div>

            {/* Tags */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="curator-tags"
                  className="text-xs font-medium text-foreground"
                >
                  Tags (Opsional, pisahkan dengan koma)
                </label>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {tagsValue.length} / 100
                </span>
              </div>
              <Input
                id="curator-tags"
                maxLength={100}
                placeholder="bps, sitaro, statistik"
                disabled={isPublished || isBusy}
                aria-invalid={Boolean(errors.tags)}
                {...register("tags")}
              />
              {errors.tags && (
                <p className="text-xs text-status-danger">
                  {errors.tags.message}
                </p>
              )}
            </div>

            {/* Primary .jpg selector */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-foreground">
                  {hasMultipleSlides
                    ? "Pilih gambar utama (.jpg)"
                    : "Lampiran gambar (.jpg)"}
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {mediaFiles.length} berkas
                </span>
              </div>

              {mediaFiles.length === 0 ? (
                <div className="rounded-xl border border-border bg-muted/30 px-4 py-6 text-center text-xs text-muted-foreground">
                  Belum ada berkas .jpg terlampir pada postingan ini.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {mediaFiles.map((file) => {
                    const isSelected = selectedPrimaryId === file.id;
                    const isImageFailed = Boolean(failedMediaIds[file.id]);

                    return (
                      <button
                        key={file.id}
                        type="button"
                        disabled={isPublished || isBusy}
                        onClick={() =>
                          setPrimarySelection({ jobId: job.id, mediaId: file.id })
                        }
                        className={cn(
                          "flex items-center gap-3 rounded-xl border p-2.5 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60",
                          isSelected
                            ? "border-primary bg-status-info-bg"
                            : "border-border bg-background hover:bg-muted/50"
                        )}
                      >
                        {!isImageFailed ? (
                          <Image
                            src={getMediaPreviewUrl(file.id)}
                            alt={file.fileName}
                            width={80}
                            height={100}
                            unoptimized
                            onError={() =>
                              setFailedMediaIds((prev) => ({
                                ...prev,
                                [file.id]: true,
                              }))
                            }
                            className="h-12 w-10 shrink-0 rounded-md border border-border object-cover"
                          />
                        ) : (
                          <div className="flex h-12 w-10 shrink-0 items-center justify-center rounded-md border border-border bg-muted text-muted-foreground">
                            <ImageIcon className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-mono text-xs font-medium text-foreground">
                            {file.fileName}
                          </p>
                          <p className="mt-0.5 font-mono text-[11px] text-muted-foreground tabular-nums">
                            {formatFileSizeKb(file.fileSize)} · {file.width}×{file.height}
                            {file.fileSize > 150 * 1024 && (
                              <span className="ml-1 text-status-warning">(&gt;150KB, dikompres saat upload)</span>
                            )}
                          </p>
                        </div>
                        {isSelected && (
                          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
                            <Check className="h-3.5 w-3.5" strokeWidth={1.5} />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Drawer footer actions */}
          <div className="flex flex-col-reverse gap-2 border-t border-border bg-muted/40 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
            <Button
              type="button"
              variant="ghost"
              onClick={() => submitWithAction("skip")}
              disabled={isPublished || isBusy}
              className="gap-1.5 text-text-secondary hover:text-foreground"
            >
              <SkipForward className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              <span>Lewati</span>
            </Button>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => submitWithAction("draft")}
                disabled={isPublished || isBusy}
                className="gap-1.5"
              >
                <Save className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                <span>{isBusy ? "Menyimpan..." : "Simpan draf"}</span>
              </Button>
              <Button
                type="submit"
                disabled={isPublished || isBusy}
                className="gap-1.5 bg-[#005B96] text-white hover:bg-[#004a7a]"
              >
                <Send className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                <span>{isBusy ? "Memproses..." : "Approve & Upload"}</span>
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
