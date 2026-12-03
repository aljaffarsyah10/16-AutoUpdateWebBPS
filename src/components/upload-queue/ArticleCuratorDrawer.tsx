"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  AlertCircle,
  Check,
  Image as ImageIcon,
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
  formatFileSizeKb,
  getMediaPreviewUrl,
  type BpsArticleCategory,
  type BpsPublishJobItem,
} from "@/lib/pipeline-types";
import { cn } from "@/lib/utils";

const CATEGORIES: BpsArticleCategory[] = [
  "Berita",
  "Kegiatan",
  "Infografis",
  "Pengumuman",
];

const curatorSchema = z.object({
  editedTitle: z
    .string()
    .trim()
    .min(5, "Judul berita minimal 5 karakter")
    .max(200, "Judul berita maksimal 200 karakter"),
  category: z.enum(["Berita", "Kegiatan", "Infografis", "Pengumuman"]),
  editedContent: z
    .string()
    .trim()
    .min(10, "Isi berita minimal 10 karakter"),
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
  if (CATEGORIES.includes(category as BpsArticleCategory)) {
    return category as BpsArticleCategory;
  }
  return "Berita";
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

  const {
    register,
    handleSubmit,
    reset,
    getValues,
    control,
    formState: { errors, isDirty },
  } = useForm<CuratorFormValues>({
    resolver: zodResolver(curatorSchema),
    defaultValues: {
      editedTitle: "",
      category: "Berita",
      editedContent: "",
    },
  });

  const titleValue = useWatch({ control, name: "editedTitle" }) ?? "";

  useEffect(() => {
    if (!job) return;
    reset({
      editedTitle: job.editedTitle,
      category: normalizeCategory(job.category),
      editedContent: job.editedContent,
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
              <div className="rounded-lg border border-status-danger-border bg-status-danger-bg p-3 text-xs text-status-danger">
                {job.errorMessage}
              </div>
            )}

            {/* Judul berita */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="curator-edited-title"
                  className="text-xs font-medium text-foreground"
                >
                  Judul berita
                </label>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {titleValue.length} / 200
                </span>
              </div>
              <Input
                id="curator-edited-title"
                maxLength={200}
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

            {/* Kategori */}
            <div className="space-y-1.5">
              <label
                htmlFor="curator-category"
                className="text-xs font-medium text-foreground"
              >
                Kategori Web BPS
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

            {/* Isi berita */}
            <div className="space-y-1.5">
              <label
                htmlFor="curator-edited-content"
                className="text-xs font-medium text-foreground"
              >
                Isi berita
              </label>
              <textarea
                id="curator-edited-content"
                rows={7}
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
