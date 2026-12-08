"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ExternalLink,
  FileEdit,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import type { PipelineHealthStatus } from "@/components/layout/Topbar";
import { PipelineStatusBadge } from "@/components/shared/PipelineStatusBadge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  ArticleCuratorDrawer,
  type CuratorSubmitAction,
  type CuratorSubmitPayload,
} from "@/components/upload-queue/ArticleCuratorDrawer";
import type { BpsUploadStatus } from "@/generated/prisma/enums";
import {
  formatIndoDateTime,
  type ApiResponse,
  type BpsPublishJobItem,
} from "@/lib/pipeline-types";
import { cn } from "@/lib/utils";

type QueueTab =
  | "ALL"
  | "REVIEW"
  | "QUEUED"
  | "PUBLISHED"
  | "FAILED";

const QUEUE_TABS: { value: QueueTab; label: string }[] = [
  { value: "ALL", label: "Semua" },
  { value: "REVIEW", label: "Perlu review" },
  { value: "QUEUED", label: "Dalam antrean" },
  { value: "PUBLISHED", label: "Sudah tayang" },
  { value: "FAILED", label: "Gagal" },
];

interface QueuePayload {
  jobs: BpsPublishJobItem[];
  queueRunning: boolean;
}

interface NoticeState {
  tone: "info" | "success" | "error";
  message: string;
}

function matchesTab(status: BpsUploadStatus, tab: QueueTab): boolean {
  if (tab === "ALL") return true;
  if (tab === "REVIEW") return status === "READY_FOR_REVIEW";
  if (tab === "QUEUED") {
    return status === "QUEUED_FOR_UPLOAD" || status === "UPLOADING";
  }
  if (tab === "PUBLISHED") return status === "PUBLISHED";
  return status === "FAILED_UPLOAD" || status === "NEEDS_MANUAL_ACTION";
}

export default function UploadQueuePage() {
  const router = useRouter();
  const [jobs, setJobs] = useState<BpsPublishJobItem[]>([]);
  const [queueRunning, setQueueRunning] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<QueueTab>("ALL");
  const [editingJobId, setEditingJobId] = useState<string | null>(null);
  const [retryingJobId, setRetryingJobId] = useState<string | null>(null);
  const [notice, setNotice] = useState<NoticeState | null>(null);

  const fetchQueue = useCallback(async () => {
    try {
      const response = await fetch("/api/upload-queue", {
        cache: "no-store",
      });

      if (response.status === 401) {
        router.replace("/login");
        return;
      }

      const payload = (await response
        .json()
        .catch(() => null)) as ApiResponse<QueuePayload> | null;

      if (!response.ok || !payload?.success) {
        setNotice({
          tone: "error",
          message:
            payload && !payload.success
              ? payload.error.message
              : "Gagal memuat antrean publikasi Web BPS.",
        });
        return;
      }

      setJobs(payload.data.jobs);
      setQueueRunning(payload.data.queueRunning);
    } catch {
      setNotice({
        tone: "error",
        message: "Tidak dapat terhubung ke server untuk memuat antrean upload.",
      });
    } finally {
      setIsLoading(false);
    }
  }, [router]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchQueue();
    }, 0);

    return () => {
      window.clearTimeout(timer);
    };
  }, [fetchQueue]);

  const hasActiveUploads = useMemo(
    () =>
      queueRunning ||
      jobs.some(
        (job) =>
          job.uploadStatus === "QUEUED_FOR_UPLOAD" ||
          job.uploadStatus === "UPLOADING"
      ),
    [jobs, queueRunning]
  );

  useEffect(() => {
    if (!hasActiveUploads) return;

    const intervalId = window.setInterval(() => {
      void fetchQueue();
    }, 4000);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [hasActiveUploads, fetchQueue]);

  const editingJob = useMemo(
    () => jobs.find((job) => job.id === editingJobId) ?? null,
    [jobs, editingJobId]
  );

  const tabCounts = useMemo(() => {
    const counts: Record<QueueTab, number> = {
      ALL: jobs.length,
      REVIEW: 0,
      QUEUED: 0,
      PUBLISHED: 0,
      FAILED: 0,
    };

    for (const job of jobs) {
      if (matchesTab(job.uploadStatus, "REVIEW")) counts.REVIEW += 1;
      if (matchesTab(job.uploadStatus, "QUEUED")) counts.QUEUED += 1;
      if (matchesTab(job.uploadStatus, "PUBLISHED")) counts.PUBLISHED += 1;
      if (matchesTab(job.uploadStatus, "FAILED")) counts.FAILED += 1;
    }

    return counts;
  }, [jobs]);

  const filteredJobs = useMemo(
    () => jobs.filter((job) => matchesTab(job.uploadStatus, activeTab)),
    [jobs, activeTab]
  );

  async function patchJob(
    jobId: string,
    values: CuratorSubmitPayload
  ): Promise<{ ok: boolean; error?: string }> {
    const response = await fetch(`/api/upload-queue/${jobId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        editedTitle: values.editedTitle,
        editedContent: values.editedContent,
        editedTitleEn: values.editedTitleEn || null,
        editedContentEn: values.editedContentEn || null,
        tags: values.tags || null,
        newsDate: values.newsDate || null,
        category: values.category,
        ...(values.primaryMediaFileId
          ? { primaryMediaFileId: values.primaryMediaFileId }
          : {}),
      }),
    });

    if (response.status === 401) {
      router.replace("/login");
      return { ok: false, error: "Sesi berakhir. Silakan masuk kembali." };
    }

    const payload = (await response
      .json()
      .catch(() => null)) as ApiResponse<unknown> | null;

    if (!response.ok || !payload?.success) {
      return {
        ok: false,
        error:
          payload && !payload.success
            ? payload.error.message
            : "Gagal menyimpan perubahan artikel.",
      };
    }

    return { ok: true };
  }

  async function handleSaveJob(
    jobId: string,
    action: CuratorSubmitAction,
    values: CuratorSubmitPayload
  ): Promise<{ ok: boolean; error?: string }> {
    setNotice(null);

    try {
      if (action === "draft") {
        const patchResult = await patchJob(jobId, values);
        if (!patchResult.ok) return patchResult;

        setNotice({
          tone: "success",
          message: "Perubahan draf artikel berhasil disimpan.",
        });
        await fetchQueue();
        return { ok: true };
      }

      if (action === "approve") {
        if (values.hasChanges) {
          const patchResult = await patchJob(jobId, values);
          if (!patchResult.ok) return patchResult;
        }

        const approveRes = await fetch(`/api/upload-queue/${jobId}/approve`, {
          method: "POST",
        });

        if (approveRes.status === 401) {
          router.replace("/login");
          return { ok: false, error: "Sesi berakhir. Silakan masuk kembali." };
        }

        const approvePayload = (await approveRes
          .json()
          .catch(() => null)) as ApiResponse<unknown> | null;

        if (!approveRes.ok || !approvePayload?.success) {
          return {
            ok: false,
            error:
              approvePayload && !approvePayload.success
                ? approvePayload.error.message
                : "Gagal menyetujui dan memasukkan artikel ke antrean upload.",
          };
        }

        setNotice({
          tone: "success",
          message: "Artikel disetujui dan masuk antrean upload Web BPS.",
        });
        await fetchQueue();
        return { ok: true };
      }

      // action === "skip"
      const skipRes = await fetch(`/api/upload-queue/${jobId}/skip`, {
        method: "POST",
      });

      if (skipRes.status === 401) {
        router.replace("/login");
        return { ok: false, error: "Sesi berakhir. Silakan masuk kembali." };
      }

      const skipPayload = (await skipRes
        .json()
        .catch(() => null)) as ApiResponse<unknown> | null;

      if (!skipRes.ok || !skipPayload?.success) {
        return {
          ok: false,
          error:
            skipPayload && !skipPayload.success
              ? skipPayload.error.message
              : "Gagal menandai artikel sebagai dilewati.",
        };
      }

      setNotice({
        tone: "info",
        message: "Artikel ditandai sebagai dilewati.",
      });
      await fetchQueue();
      return { ok: true };
    } catch {
      return {
        ok: false,
        error: "Gagal terhubung ke server saat memproses artikel.",
      };
    }
  }

  async function handleRetryJob(jobId: string) {
    if (retryingJobId) return;
    setRetryingJobId(jobId);
    setNotice(null);

    try {
      const response = await fetch(`/api/upload-queue/${jobId}/retry`, {
        method: "POST",
      });

      if (response.status === 401) {
        router.replace("/login");
        return;
      }

      const payload = (await response
        .json()
        .catch(() => null)) as ApiResponse<{ ok: boolean; message: string }> | null;

      if (!response.ok || !payload?.success) {
        setNotice({
          tone: "error",
          message:
            payload && !payload.success
              ? payload.error.message
              : "Gagal mengulang proses upload Web BPS.",
        });
        return;
      }

      setNotice({
        tone: "success",
        message: payload.data.message,
      });
      await fetchQueue();
    } catch {
      setNotice({
        tone: "error",
        message: "Gagal terhubung ke server saat mencoba ulang upload.",
      });
    } finally {
      setRetryingJobId(null);
    }
  }

  const pipelineStatus: PipelineHealthStatus = hasActiveUploads
    ? "running"
    : tabCounts.FAILED > 0
      ? "error"
      : "ready";

  return (
    <AppShell title="Antrean Web BPS" pipelineStatus={pipelineStatus}>
      <div className="space-y-6">
        {/* Status tabs */}
        <section
          aria-label="Filter status antrean publikasi Web BPS"
          className="rounded-xl border border-border bg-card p-4"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div
              className="flex flex-wrap items-center gap-1 rounded-lg border border-border bg-muted/40 p-1"
              role="tablist"
              aria-label="Tab status antrean"
            >
              {QUEUE_TABS.map((tab) => {
                const isActive = activeTab === tab.value;
                return (
                  <button
                    key={tab.value}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setActiveTab(tab.value)}
                    className={
                      isActive
                        ? "inline-flex items-center gap-1.5 rounded-md bg-card px-3 py-1.5 text-xs font-medium text-foreground shadow-xs transition-colors duration-150"
                        : "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs text-text-secondary transition-colors duration-150 hover:text-foreground"
                    }
                  >
                    <span>{tab.label}</span>
                    <span className="text-muted-foreground tabular-nums">
                      {tabCounts[tab.value]}
                    </span>
                  </button>
                );
              })}
            </div>

            <p className="text-xs text-muted-foreground tabular-nums">
              Menampilkan {filteredJobs.length} dari {jobs.length} antrean
            </p>
          </div>

          {notice && (
            <div
              role={notice.tone === "error" ? "alert" : "status"}
              className={cn(
                "mt-3 flex items-center gap-2 rounded-lg border px-3 py-2 text-xs",
                notice.tone === "error" &&
                  "border-status-danger-border bg-status-danger-bg text-status-danger",
                notice.tone === "success" &&
                  "border-status-success-border bg-status-success-bg text-status-success",
                notice.tone === "info" &&
                  "border-status-info-border bg-status-info-bg text-status-info"
              )}
            >
              {notice.tone === "error" && (
                <AlertCircle
                  className="h-4 w-4 shrink-0"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
              )}
              <span>{notice.message}</span>
            </div>
          )}
        </section>

        {/* Queue Table */}
        <section
          aria-label="Daftar antrean publikasi Web BPS"
          className="rounded-xl border border-border bg-card text-card-foreground"
        >
          {isLoading ? (
            <div className="flex items-center justify-center gap-2 px-6 py-12 text-xs text-muted-foreground">
              <RefreshCw
                className="h-4 w-4 animate-spin"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <span>Memuat antrean publikasi Web BPS...</span>
            </div>
          ) : filteredJobs.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
              <p className="text-sm font-medium text-foreground">
                Tidak ada antrean pada status ini
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Pilih tab lain atau sinkronkan postingan Instagram di halaman Konten Instagram.
              </p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="px-4 py-3 text-xs font-medium text-muted-foreground">
                    Judul berita
                  </TableHead>
                  <TableHead className="px-4 py-3 text-xs font-medium text-muted-foreground">
                    Kategori
                  </TableHead>
                  <TableHead className="px-4 py-3 text-xs font-medium text-muted-foreground">
                    File utama .jpg
                  </TableHead>
                  <TableHead className="px-4 py-3 text-xs font-medium text-muted-foreground">
                    Status
                  </TableHead>
                  <TableHead className="px-4 py-3 text-xs font-medium text-muted-foreground">
                    Diperbarui
                  </TableHead>
                  <TableHead className="px-4 py-3 text-xs font-medium text-muted-foreground">
                    Tautan Web BPS
                  </TableHead>
                  <TableHead className="px-4 py-3 text-right text-xs font-medium text-muted-foreground">
                    Aksi
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredJobs.map((job) => {
                  const mediaFiles = job.igPost.mediaFiles;
                  const primaryFile =
                    mediaFiles.find((file) => file.isPrimary) ?? mediaFiles[0];
                  const canRetry =
                    job.uploadStatus === "FAILED_UPLOAD" ||
                    job.uploadStatus === "NEEDS_MANUAL_ACTION";
                  const isRetrying = retryingJobId === job.id;

                  return (
                    <TableRow key={job.id}>
                      <TableCell className="max-w-xs px-4 py-3 whitespace-normal">
                        <div className="space-y-1">
                          <p className="line-clamp-2 text-sm font-medium text-foreground">
                            {job.editedTitle}
                          </p>
                          <p className="font-mono text-xs text-muted-foreground">
                            {job.igPost.shortcode}
                          </p>
                        </div>
                      </TableCell>
                      <TableCell className="px-4 py-3 text-xs text-text-secondary">
                        {job.category}
                      </TableCell>
                      <TableCell className="px-4 py-3">
                        <span className="font-mono text-xs text-foreground">
                          {primaryFile?.fileName ?? "—"}
                        </span>
                      </TableCell>
                      <TableCell className="px-4 py-3">
                        <PipelineStatusBadge status={job.uploadStatus} />
                      </TableCell>
                      <TableCell className="px-4 py-3 text-xs text-muted-foreground tabular-nums">
                        {formatIndoDateTime(job.updatedAt)}
                      </TableCell>
                      <TableCell className="px-4 py-3 text-xs">
                        {job.uploadStatus === "PUBLISHED" &&
                        job.bpsPublishedUrl ? (
                          <a
                            href={job.bpsPublishedUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                          >
                            <span>Lihat berita</span>
                            <ExternalLink
                              className="h-3.5 w-3.5"
                              strokeWidth={1.5}
                              aria-hidden="true"
                            />
                          </a>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-2">
                          {canRetry && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={isRetrying}
                              onClick={() => void handleRetryJob(job.id)}
                              className="gap-1.5"
                            >
                              <RotateCcw
                                className={
                                  isRetrying ? "h-4 w-4 animate-spin" : "h-4 w-4"
                                }
                                strokeWidth={1.5}
                                aria-hidden="true"
                              />
                              <span>{isRetrying ? "Mengulang..." : "Retry"}</span>
                            </Button>
                          )}
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setEditingJobId(job.id)}
                            className="gap-1.5"
                          >
                            <FileEdit
                              className="h-4 w-4"
                              strokeWidth={1.5}
                              aria-hidden="true"
                            />
                            <span>Tinjau & edit</span>
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </section>
      </div>

      <ArticleCuratorDrawer
        job={editingJob}
        open={editingJob !== null}
        onOpenChange={(open) => {
          if (!open) setEditingJobId(null);
        }}
        onSaveJob={handleSaveJob}
      />
    </AppShell>
  );
}
