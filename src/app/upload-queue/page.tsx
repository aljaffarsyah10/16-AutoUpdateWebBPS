"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ExternalLink,
  FileEdit,
  Image as ImageIcon,
  Layers,
  Play,
  RefreshCw,
  RotateCcw,
  Send,
  X,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import type { PipelineHealthStatus } from "@/components/layout/Topbar";
import { PipelineStatusBadge } from "@/components/shared/PipelineStatusBadge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
  BPS_ARTICLE_CATEGORIES,
  formatIndoDateTime,
  type ApiResponse,
  type BpsArticleCategory,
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
  const [uploadingJobId, setUploadingJobId] = useState<string | null>(null);
  const [cancellingJobId, setCancellingJobId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [bulkDialogMode, setBulkDialogMode] = useState<
    "selected" | "all_ready" | null
  >(null);
  const [bulkAutoTranslate, setBulkAutoTranslate] = useState(true);
  const [bulkOverrideCategory, setBulkOverrideCategory] = useState<
    "" | BpsArticleCategory
  >("");
  const [isBulkSubmitting, setIsBulkSubmitting] = useState(false);
  const [isProcessingQueue, setIsProcessingQueue] = useState(false);
  const [isTranslatingMissing, setIsTranslatingMissing] = useState(false);
  const [screenshotJob, setScreenshotJob] = useState<BpsPublishJobItem | null>(
    null
  );
  const [notice, setNotice] = useState<NoticeState | null>(null);

  async function handleTranslateMissing() {
    if (isTranslatingMissing) return;
    setIsTranslatingMissing(true);
    setNotice(null);
    try {
      const response = await fetch("/api/upload-queue/translate-missing", {
        method: "POST",
      });
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      const payload = (await response
        .json()
        .catch(() => null)) as ApiResponse<{ message: string }> | null;
      if (!response.ok || !payload?.success) {
        setNotice({
          tone: "error",
          message:
            payload && !payload.success
              ? payload.error.message
              : "Gagal menerjemahkan antrean kosong.",
        });
        return;
      }
      setNotice({ tone: "success", message: payload.data.message });
      await fetchQueue();
    } catch {
      setNotice({
        tone: "error",
        message: "Gagal terhubung ke server saat menerjemahkan antrean.",
      });
    } finally {
      setIsTranslatingMissing(false);
    }
  }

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
    const interval = window.setInterval(() => {
      void fetchQueue();
    }, 3000);
    return () => {
      window.clearInterval(interval);
    };
  }, [hasActiveUploads, fetchQueue]);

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

  async function handleResetToReview(jobId: string) {
    setNotice(null);
    try {
      const response = await fetch(`/api/upload-queue/${jobId}/reset-review`, {
        method: "POST",
      });
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      const payload = (await response
        .json()
        .catch(() => null)) as ApiResponse<{ message: string }> | null;
      if (!response.ok || !payload?.success) {
        setNotice({
          tone: "error",
          message:
            payload && !payload.success
              ? payload.error.message
              : "Gagal mengembalikan status konten.",
        });
        return;
      }
      setNotice({ tone: "success", message: payload.data.message });
      await fetchQueue();
    } catch {
      setNotice({
        tone: "error",
        message: "Gagal terhubung ke server saat mereset status konten.",
      });
    }
  }

  async function handleUploadNow(jobId: string) {
    if (uploadingJobId) return;
    setUploadingJobId(jobId);
    setNotice(null);

    try {
      const response = await fetch(`/api/upload-queue/${jobId}/upload-now`, {
        method: "POST",
      });
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      const payload = (await response
        .json()
        .catch(() => null)) as ApiResponse<{ message: string }> | null;

      if (!response.ok || !payload?.success) {
        setNotice({
          tone: "error",
          message:
            payload && !payload.success
              ? payload.error.message
              : "Gagal memulai upload konten ke Web BPS.",
        });
        return;
      }

      setNotice({ tone: "success", message: payload.data.message });
      await fetchQueue();
    } catch {
      setNotice({
        tone: "error",
        message: "Gagal terhubung ke server saat memulai upload konten.",
      });
    } finally {
      setUploadingJobId(null);
    }
  }

  async function handleCancelQueued(jobId: string) {
    if (cancellingJobId) return;
    setCancellingJobId(jobId);
    setNotice(null);

    try {
      const response = await fetch(`/api/upload-queue/${jobId}/cancel`, {
        method: "POST",
      });
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      const payload = (await response
        .json()
        .catch(() => null)) as ApiResponse<{ message: string }> | null;

      if (!response.ok || !payload?.success) {
        setNotice({
          tone: "error",
          message:
            payload && !payload.success
              ? payload.error.message
              : "Gagal membatalkan antrean konten.",
        });
        return;
      }

      setNotice({ tone: "info", message: payload.data.message });
      await fetchQueue();
    } catch {
      setNotice({
        tone: "error",
        message: "Gagal terhubung ke server saat membatalkan antrean.",
      });
    } finally {
      setCancellingJobId(null);
    }
  }

  async function handleProcessQueueNow() {
    if (isProcessingQueue) return;
    setIsProcessingQueue(true);
    setNotice(null);
    try {
      const response = await fetch("/api/upload-queue/process", {
        method: "POST",
      });
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      const payload = (await response
        .json()
        .catch(() => null)) as ApiResponse<{ message: string }> | null;
      if (!response.ok || !payload?.success) {
        setNotice({
          tone: "error",
          message:
            payload && !payload.success
              ? payload.error.message
              : "Gagal menjalankan antrean upload.",
        });
        return;
      }
      setNotice({ tone: "info", message: payload.data.message });
      await fetchQueue();
    } finally {
      setIsProcessingQueue(false);
    }
  }

  async function handleConfirmBulkUpload() {
    if (!bulkDialogMode || isBulkSubmitting) return;
    setIsBulkSubmitting(true);
    setNotice(null);

    try {
      const ids = Object.entries(selectedIds)
        .filter(([, checked]) => checked)
        .map(([id]) => id);

      const response = await fetch("/api/upload-queue/bulk-upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: bulkDialogMode,
          ...(bulkDialogMode === "selected" ? { ids } : {}),
          autoTranslateMissing: bulkAutoTranslate,
          ...(bulkOverrideCategory
            ? { overrideCategory: bulkOverrideCategory }
            : {}),
        }),
      });

      if (response.status === 401) {
        router.replace("/login");
        return;
      }

      const payload = (await response.json().catch(() => null)) as ApiResponse<{
        message: string;
        queuedCount: number;
      }> | null;

      if (!response.ok || !payload?.success) {
        setNotice({
          tone: "error",
          message:
            payload && !payload.success
              ? payload.error.message
              : "Gagal memproses upload sekaligus ke Web BPS.",
        });
        return;
      }

      setNotice({ tone: "success", message: payload.data.message });
      setSelectedIds({});
      setBulkDialogMode(null);
      await fetchQueue();
    } catch {
      setNotice({
        tone: "error",
        message: "Gagal terhubung ke server saat memproses upload sekaligus.",
      });
    } finally {
      setIsBulkSubmitting(false);
    }
  }

  const selectableJobs = useMemo(
    () =>
      filteredJobs.filter(
        (j) =>
          j.uploadStatus === "READY_FOR_REVIEW" ||
          j.uploadStatus === "FAILED_UPLOAD" ||
          j.uploadStatus === "NEEDS_MANUAL_ACTION"
      ),
    [filteredJobs]
  );

  const selectedCount = useMemo(
    () =>
      selectableJobs.filter((j) => Boolean(selectedIds[j.id])).length,
    [selectableJobs, selectedIds]
  );

  const allSelectableChecked =
    selectableJobs.length > 0 && selectedCount === selectableJobs.length;

  const readyOrFailedCount = useMemo(
    () =>
      jobs.filter(
        (j) =>
          j.uploadStatus === "READY_FOR_REVIEW" ||
          j.uploadStatus === "FAILED_UPLOAD" ||
          j.uploadStatus === "NEEDS_MANUAL_ACTION"
      ).length,
    [jobs]
  );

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

            <div className="flex flex-wrap items-center gap-2">
              {tabCounts.QUEUED > 0 && !queueRunning && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isProcessingQueue}
                  onClick={() => void handleProcessQueueNow()}
                  className="gap-1.5"
                >
                  <Play className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                  <span>{isProcessingQueue ? "Memulai..." : "Jalankan Antrean"}</span>
                </Button>
              )}
              {selectedCount > 0 && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setBulkDialogMode("selected")}
                  className="gap-1.5 bg-[#005B96] text-white hover:bg-[#004a7a]"
                >
                  <Send className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                  <span>Upload Terpilih ({selectedCount})</span>
                </Button>
              )}
              {readyOrFailedCount > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isTranslatingMissing}
                  onClick={() => void handleTranslateMissing()}
                  className="gap-1.5"
                >
                  <RefreshCw
                    className={
                      isTranslatingMissing ? "h-3.5 w-3.5 animate-spin" : "h-3.5 w-3.5"
                    }
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                  <span>
                    {isTranslatingMissing
                      ? "Menerjemahkan..."
                      : "Terjemahkan Kosong"}
                  </span>
                </Button>
              )}
              {readyOrFailedCount > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setBulkDialogMode("all_ready")}
                  className="gap-1.5"
                >
                  <Layers className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                  <span>Upload Semua Siap ({readyOrFailedCount})</span>
                </Button>
              )}
              <p className="text-xs text-muted-foreground tabular-nums">
                {filteredJobs.length} / {jobs.length} antrean
              </p>
            </div>
          </div>

          {hasActiveUploads && (
            <div
              role="status"
              className="mt-3 flex items-center gap-2 rounded-lg border border-status-info-border bg-status-info-bg px-3 py-2 text-xs text-status-info"
            >
              <RefreshCw
                className="h-3.5 w-3.5 animate-spin shrink-0"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <span>
                Upload ke Web BPS sedang berjalan secara berurutan ({tabCounts.QUEUED} tersisa dalam antrean). Status diperbarui otomatis.
              </span>
            </div>
          )}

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
                  <TableHead className="w-10 px-3 py-3">
                    <input
                      type="checkbox"
                      aria-label="Pilih semua konten siap upload"
                      disabled={selectableJobs.length === 0}
                      checked={allSelectableChecked}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        const next: Record<string, boolean> = {};
                        if (checked) {
                          for (const j of selectableJobs) {
                            next[j.id] = true;
                          }
                        }
                        setSelectedIds(next);
                      }}
                      className="h-4 w-4 rounded border-border accent-primary"
                    />
                  </TableHead>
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
                  const canUploadNow = job.uploadStatus === "READY_FOR_REVIEW";
                  const canCancelQueue =
                    job.uploadStatus === "QUEUED_FOR_UPLOAD";
                  const isSelectable = canUploadNow || canRetry;
                  const isRetrying = retryingJobId === job.id;
                  const isUploadingNow = uploadingJobId === job.id;
                  const isCancelling = cancellingJobId === job.id;
                  const hasEnglish = Boolean(
                    job.editedTitleEn?.trim() && job.editedContentEn?.trim()
                  );
                  const displayCategory = (
                    BPS_ARTICLE_CATEGORIES as readonly string[]
                  ).includes(job.category)
                    ? job.category
                    : "Statistik Lain";

                  return (
                    <TableRow key={job.id}>
                      <TableCell className="px-3 py-3">
                        <input
                          type="checkbox"
                          aria-label={`Pilih ${job.editedTitle}`}
                          disabled={!isSelectable}
                          checked={Boolean(selectedIds[job.id])}
                          onChange={(e) =>
                            setSelectedIds((prev) => ({
                              ...prev,
                              [job.id]: e.target.checked,
                            }))
                          }
                          className="h-4 w-4 rounded border-border accent-primary disabled:opacity-40"
                        />
                      </TableCell>
                      <TableCell className="max-w-xs px-4 py-3 whitespace-normal">
                        <div className="space-y-1">
                          <p className="line-clamp-2 text-sm font-medium text-foreground">
                            {job.editedTitle}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-xs text-muted-foreground">
                              {job.igPost.shortcode}
                            </span>
                            <span
                              className={cn(
                                "rounded px-1.5 py-0.5 text-[10px] font-medium",
                                hasEnglish
                                  ? "bg-status-success-bg text-status-success"
                                  : "bg-muted text-muted-foreground"
                              )}
                            >
                              {hasEnglish ? "ID+EN" : "ID saja"}
                            </span>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="px-4 py-3 text-xs text-text-secondary">
                        {displayCategory}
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
                          {canUploadNow && (
                            <Button
                              type="button"
                              size="sm"
                              disabled={isUploadingNow}
                              onClick={() => void handleUploadNow(job.id)}
                              className="gap-1.5 bg-[#005B96] text-white hover:bg-[#004a7a]"
                            >
                              <Send className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                              <span>{isUploadingNow ? "Mengirim..." : "Upload"}</span>
                            </Button>
                          )}
                          {canCancelQueue && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={isCancelling}
                              onClick={() => void handleCancelQueued(job.id)}
                              className="gap-1.5"
                            >
                              <X className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                              <span>{isCancelling ? "Membatalkan..." : "Batalkan"}</span>
                            </Button>
                          )}
                          {canRetry && job.errorScreenshotPath && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => setScreenshotJob(job)}
                              className="gap-1 text-status-danger hover:text-status-danger"
                            >
                              <ImageIcon className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                              <span>Error</span>
                            </Button>
                          )}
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
                          {(job.uploadStatus === "PUBLISHED" ||
                            job.uploadStatus === "SKIPPED") && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => void handleResetToReview(job.id)}
                              className="gap-1.5"
                              title="Kembalikan ke status Perlu Review agar bisa diantrekan ulang"
                            >
                              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                              <span>Siap Tinjau</span>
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

      {/* Bulk upload confirmation dialog */}
      <Dialog
        open={bulkDialogMode !== null}
        onOpenChange={(open) => {
          if (!open && !isBulkSubmitting) setBulkDialogMode(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {bulkDialogMode === "selected"
                ? `Upload ${selectedCount} Konten Terpilih`
                : `Upload Semua Konten Siap (${readyOrFailedCount})`}
            </DialogTitle>
            <DialogDescription>
              Konten akan dicek kelengkapan file .jpg (&le; 150 KB), lalu dikirim berurutan ke Web BPS.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2 text-sm">
            <label className="flex items-start gap-2.5">
              <input
                type="checkbox"
                checked={bulkAutoTranslate}
                onChange={(e) => setBulkAutoTranslate(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-border accent-primary"
              />
              <span className="text-xs leading-relaxed text-foreground">
                Terjemahkan otomatis ke English (ID &rarr; EN) untuk konten yang kolom English-nya masih kosong
              </span>
            </label>

            <div className="space-y-1.5">
              <label
                htmlFor="bulk-override-category"
                className="text-xs font-medium text-foreground"
              >
                Jenis Kegiatan Web BPS (Opsional: samakan semua)
              </label>
              <select
                id="bulk-override-category"
                value={bulkOverrideCategory}
                onChange={(e) =>
                  setBulkOverrideCategory(
                    e.target.value as "" | BpsArticleCategory
                  )
                }
                className="h-9 w-full rounded-lg border border-input bg-background px-3 text-xs text-foreground"
              >
                <option value="">Gunakan kategori masing-masing konten</option>
                {BPS_ARTICLE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              disabled={isBulkSubmitting}
              onClick={() => setBulkDialogMode(null)}
            >
              Batal
            </Button>
            <Button
              type="button"
              disabled={isBulkSubmitting}
              onClick={() => void handleConfirmBulkUpload()}
              className="gap-1.5 bg-[#005B96] text-white hover:bg-[#004a7a]"
            >
              <Send className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
              <span>{isBulkSubmitting ? "Memproses..." : "Mulai Upload"}</span>
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Error screenshot preview dialog */}
      <Dialog
        open={screenshotJob !== null}
        onOpenChange={(open) => {
          if (!open) setScreenshotJob(null);
        }}
      >
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Screenshot Error Web BPS</DialogTitle>
            <DialogDescription>
              {screenshotJob?.editedTitle}
            </DialogDescription>
          </DialogHeader>
          {screenshotJob && (
            <div className="space-y-3">
              {screenshotJob.errorMessage && (
                <div className="rounded-lg border border-status-danger-border bg-status-danger-bg p-3 text-xs text-status-danger">
                  {screenshotJob.errorMessage}
                </div>
              )}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={`/api/logs/screenshots/${screenshotJob.id}`}
                alt={`Error screenshot ${screenshotJob.editedTitle}`}
                className="max-h-[60vh] w-full rounded-lg border border-border object-contain bg-muted"
              />
            </div>
          )}
        </DialogContent>
      </Dialog>
    </AppShell>
  );
}
