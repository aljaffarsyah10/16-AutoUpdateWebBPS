"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  formatWitaIsoDate,
  getCurrentWitaMonth,
  groupPostsByWitaMonth,
} from "@/lib/services/month-filter";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  CalendarDays,
  Film,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-react";
import { CarouselPreviewModal } from "@/components/instagram/CarouselPreviewModal";
import { AppShell } from "@/components/layout/AppShell";
import type { PipelineHealthStatus } from "@/components/layout/Topbar";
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
import { Input } from "@/components/ui/input";
import type { IgFetchStatus } from "@/generated/prisma/enums";
import {
  formatIndoDate,
  getMediaPreviewUrl,
  type ActivityLogItem,
  type ApiResponse,
  type IgPostItem,
} from "@/lib/pipeline-types";
import { cn } from "@/lib/utils";

type StatusFilter = "ALL" | "DOWNLOADED" | "DOWNLOADING" | "FAILED_DOWNLOAD";
type MediaTypeFilter = "ALL" | "IMAGE" | "CAROUSEL" | "VIDEO";
type SyncMode = "recent" | "month" | "range";
type ViewMode = "grid" | "monthly_compact";
const VIEW_MODE_STORAGE_KEY = "bps_ig_view_mode";

type IgPostWithPublishJob = IgPostItem & {
  publishJob?: {
    uploadStatus?: string;
  } | null;
};

const STATUS_FILTER_OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: "ALL", label: "Semua" },
  { value: "DOWNLOADED", label: "Terunduh" },
  { value: "DOWNLOADING", label: "Sedang unduh" },
  { value: "FAILED_DOWNLOAD", label: "Gagal" },
];

interface NoticeState {
  tone: "info" | "success" | "error";
  message: string;
}

interface PostsPayload {
  posts: IgPostWithPublishJob[];
  syncRunning: boolean;
}

interface SyncSummaryPayload {
  started: boolean;
  alreadyRunning: boolean;
  discoveredCount: number;
  downloadedCount: number;
  skippedCount: number;
  failedCount: number;
  message: string;
}

export default function InstagramPage() {
  const router = useRouter();
  const [posts, setPosts] = useState<IgPostWithPublishJob[]>([]);
  const [syncRunning, setSyncRunning] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [mediaTypeFilter, setMediaTypeFilter] =
    useState<MediaTypeFilter>("ALL");
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedPostId, setSelectedPostId] = useState<string | null>(null);
  const [syncMode, setSyncMode] = useState<SyncMode>("recent");
  const [selectedMonth, setSelectedMonth] = useState<string>("");
  const [rangeSince, setRangeSince] = useState<string>("");
  const [rangeUntil, setRangeUntil] = useState<string>("");
  const [forceResync, setForceResync] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncSummary, setSyncSummary] = useState<SyncSummaryPayload | null>(
    null
  );
  const [retryingPostId, setRetryingPostId] = useState<string | null>(null);
  const [deletingPostId, setDeletingPostId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);
  const [bulkConfirm, setBulkConfirm] = useState<{
    mode: "selected" | "all";
    targetIds: string[];
    totalCount: number;
    publishedCount: number;
  } | null>(null);
  const [confirmPublishedChecked, setConfirmPublishedChecked] = useState(false);
  const [notice, setNotice] = useState<NoticeState | null>(null);
  const [failedMediaIds, setFailedMediaIds] = useState<Record<string, boolean>>(
    {}
  );
  const prevSyncRunningRef = useRef(false);

  const fetchPosts = useCallback(async () => {
    try {
      const response = await fetch("/api/instagram/posts?limit=200", {
        cache: "no-store",
      });

      if (response.status === 401) {
        router.replace("/login");
        return;
      }

      const payload = (await response
        .json()
        .catch(() => null)) as ApiResponse<PostsPayload> | null;

      if (!response.ok || !payload?.success) {
        setNotice({
          tone: "error",
          message:
            payload && !payload.success
              ? payload.error.message
              : "Gagal memuat daftar konten Instagram.",
        });
        return;
      }

      setPosts(payload.data.posts);
      setSyncRunning(payload.data.syncRunning);
      const validIds = new Set(payload.data.posts.map((post) => post.id));
      setSelectedIds((prev) => prev.filter((id) => validIds.has(id)));
    } catch {
      setNotice({
        tone: "error",
        message: "Tidak dapat terhubung ke server untuk memuat postingan Instagram.",
      });
    } finally {
      setIsLoading(false);
    }
  }, [router]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const todayWita = formatWitaIsoDate(new Date());
      setSelectedMonth((prev) => prev || getCurrentWitaMonth());
      setRangeSince((prev) => prev || `${getCurrentWitaMonth()}-01`);
      setRangeUntil((prev) => prev || todayWita);
      try {
        const savedView = window.localStorage.getItem(VIEW_MODE_STORAGE_KEY);
        if (savedView === "grid" || savedView === "monthly_compact") {
          setViewMode(savedView);
        }
      } catch {
        // Ignore storage restrictions
      }
      void fetchPosts();
    }, 0);

    return () => {
      window.clearTimeout(timer);
    };
  }, [fetchPosts]);

  function handleChangeViewMode(nextMode: ViewMode) {
    setViewMode(nextMode);
    try {
      window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, nextMode);
    } catch {
      // Ignore storage restrictions
    }
  }

  const hasActiveDownloads = useMemo(
    () =>
      syncRunning ||
      posts.some(
        (post) =>
          post.fetchStatus === "DISCOVERED" ||
          post.fetchStatus === "DOWNLOADING"
      ),
    [posts, syncRunning]
  );

  const fetchLatestSyncLog = useCallback(async () => {
    try {
      const response = await fetch("/api/logs?stage=STAGE_1&limit=5", {
        cache: "no-store",
      });

      if (response.status === 401) {
        router.replace("/login");
        return;
      }

      const payload = (await response.json().catch(() => null)) as ApiResponse<{
        logs: ActivityLogItem[];
      }> | null;

      if (!response.ok || !payload?.success) {
        return;
      }

      const latestSyncLog =
        payload.data.logs.find((log) => log.action === "SYNC_INSTAGRAM") ??
        payload.data.logs[0];

      if (!latestSyncLog) {
        setNotice({
          tone: "success",
          message: "Sinkronisasi Instagram selesai.",
        });
        setSyncSummary(null);
        return;
      }

      const tone: NoticeState["tone"] =
        latestSyncLog.status === "FAILED"
          ? "error"
          : latestSyncLog.status === "SUCCESS"
            ? "success"
            : "info";

      setNotice({
        tone,
        message: latestSyncLog.message,
      });
      setSyncSummary(null);
    } catch {
      // Abaikan kegagalan memuat log akhir agar daftar postingan tetap tampil
    }
  }, [router]);

  useEffect(() => {
    const wasRunning = prevSyncRunningRef.current;
    prevSyncRunningRef.current = syncRunning;

    if (wasRunning && !syncRunning) {
      void fetchLatestSyncLog();
    }
  }, [syncRunning, fetchLatestSyncLog]);

  useEffect(() => {
    if (!hasActiveDownloads) return;

    const intervalId = window.setInterval(() => {
      void fetchPosts();
    }, 4000);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [hasActiveDownloads, fetchPosts]);

  const selectedPost = useMemo(
    () => posts.find((item) => item.id === selectedPostId) ?? null,
    [posts, selectedPostId]
  );

  const statusCounts = useMemo(() => {
    const counts: Record<StatusFilter, number> = {
      ALL: posts.length,
      DOWNLOADED: 0,
      DOWNLOADING: 0,
      FAILED_DOWNLOAD: 0,
    };

    for (const post of posts) {
      if (post.fetchStatus === "DOWNLOADED") counts.DOWNLOADED += 1;
      else if (
        post.fetchStatus === "DOWNLOADING" ||
        post.fetchStatus === "DISCOVERED"
      ) {
        counts.DOWNLOADING += 1;
      } else if (post.fetchStatus === "FAILED_DOWNLOAD") {
        counts.FAILED_DOWNLOAD += 1;
      }
    }

    return counts;
  }, [posts]);

  const filteredPosts = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    return posts.filter((post) => {
      const matchesStatus =
        statusFilter === "ALL" ||
        (statusFilter === "DOWNLOADING"
          ? post.fetchStatus === "DOWNLOADING" ||
            post.fetchStatus === "DISCOVERED"
          : post.fetchStatus === (statusFilter as IgFetchStatus));

      if (!matchesStatus) return false;
      if (
        mediaTypeFilter !== "ALL" &&
        post.mediaType !== mediaTypeFilter
      ) {
        return false;
      }
      if (!query) return true;

      return (
        post.captionRaw.toLowerCase().includes(query) ||
        post.shortcode.toLowerCase().includes(query) ||
        post.mediaFiles.some((file) =>
          file.fileName.toLowerCase().includes(query)
        )
      );
    });
  }, [posts, searchQuery, statusFilter, mediaTypeFilter]);

  const monthlyGroups = useMemo(
    () => groupPostsByWitaMonth(filteredPosts),
    [filteredPosts]
  );

  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const allVisibleSelected = useMemo(
    () =>
      filteredPosts.length > 0 &&
      filteredPosts.every((post) => selectedIdSet.has(post.id)),
    [filteredPosts, selectedIdSet]
  );

  function toggleSelectPost(postId: string) {
    setSelectedIds((prev) =>
      prev.includes(postId)
        ? prev.filter((id) => id !== postId)
        : [...prev, postId]
    );
  }

  function handleToggleSelectAllVisible() {
    if (filteredPosts.length === 0) return;
    const visibleIds = filteredPosts.map((post) => post.id);
    if (allVisibleSelected) {
      const visibleSet = new Set(visibleIds);
      setSelectedIds((prev) => prev.filter((id) => !visibleSet.has(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
    }
  }

  function openBulkDeleteConfirm(mode: "selected" | "all") {
    if (isBulkDeleting || deletingPostId !== null) return;

    if (mode === "selected") {
      if (selectedIds.length === 0) return;
      const targetPosts = posts.filter((post) => selectedIdSet.has(post.id));
      const publishedCount = targetPosts.filter(
        (post) => post.publishJob?.uploadStatus === "PUBLISHED"
      ).length;
      setConfirmPublishedChecked(false);
      setBulkConfirm({
        mode: "selected",
        targetIds: selectedIds,
        totalCount: targetPosts.length,
        publishedCount,
      });
      return;
    }

    if (posts.length === 0) return;
    const publishedCount = posts.filter(
      (post) => post.publishJob?.uploadStatus === "PUBLISHED"
    ).length;
    setConfirmPublishedChecked(false);
    setBulkConfirm({
      mode: "all",
      targetIds: [],
      totalCount: posts.length,
      publishedCount,
    });
  }

  async function handleConfirmBulkDelete() {
    if (!bulkConfirm || isBulkDeleting) return;
    if (bulkConfirm.publishedCount > 0 && !confirmPublishedChecked) return;

    setIsBulkDeleting(true);
    setNotice(null);

    try {
      const response = await fetch("/api/instagram/posts/bulk-delete", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          mode: bulkConfirm.mode,
          ids:
            bulkConfirm.mode === "selected" ? bulkConfirm.targetIds : undefined,
          confirmPublished:
            bulkConfirm.publishedCount > 0 ? confirmPublishedChecked : false,
        }),
      });

      if (response.status === 401) {
        router.replace("/login");
        return;
      }

      const payload = (await response.json().catch(() => null)) as ApiResponse<{
        deletedPosts: number;
        deletedFiles: number;
        missingFiles: number;
      }> | null;

      if (!response.ok || !payload?.success) {
        if (response.status === 409 && payload && !payload.success) {
          const details = payload.error.details as
            | { publishedCount?: number }
            | undefined;
          const serverPublishedCount =
            typeof details?.publishedCount === "number" &&
            details.publishedCount > 0
              ? details.publishedCount
              : Math.max(1, bulkConfirm.publishedCount);
          setBulkConfirm((prev) =>
            prev ? { ...prev, publishedCount: serverPublishedCount } : null
          );
          setConfirmPublishedChecked(false);
          return;
        }
        setNotice({
          tone: "error",
          message:
            payload && !payload.success
              ? payload.error.message
              : "Gagal menghapus postingan Instagram secara massal.",
        });
        setBulkConfirm(null);
        return;
      }

      const { deletedPosts, deletedFiles, missingFiles } = payload.data;
      if (bulkConfirm.mode === "all") {
        setSelectedIds([]);
        setSelectedPostId(null);
      } else {
        const deletedSet = new Set(bulkConfirm.targetIds);
        setSelectedIds((prev) => prev.filter((id) => !deletedSet.has(id)));
        if (selectedPostId && deletedSet.has(selectedPostId)) {
          setSelectedPostId(null);
        }
      }

      setBulkConfirm(null);
      setNotice({
        tone: "success",
        message: `Berhasil menghapus ${deletedPosts} postingan dan ${deletedFiles} file lokal${
          missingFiles > 0 ? ` (${missingFiles} file sudah hilang dari disk)` : ""
        }.`,
      });

      await fetchPosts();
    } catch {
      setNotice({
        tone: "error",
        message: "Gagal terhubung ke server saat menghapus postingan massal.",
      });
      setBulkConfirm(null);
    } finally {
      setIsBulkDeleting(false);
    }
  }

  async function handleSyncNow() {
    if (isSyncing) return;

    if (syncMode === "month" && !/^\d{4}-\d{2}$/.test(selectedMonth)) {
      setNotice({
        tone: "error",
        message: "Pilih bulan yang valid (YYYY-MM) sebelum sinkronisasi per bulan.",
      });
      return;
    }

    if (
      syncMode === "range" &&
      (!/^\d{4}-\d{2}-\d{2}$/.test(rangeSince) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(rangeUntil) ||
        rangeSince > rangeUntil)
    ) {
      setNotice({
        tone: "error",
        message:
          "Pilih rentang tanggal yang valid (Dari <= Sampai) sebelum sinkronisasi.",
      });
      return;
    }

    setIsSyncing(true);
    setNotice(null);
    setSyncSummary(null);

    try {
      const response = await fetch("/api/instagram/sync", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          mode: syncMode,
          month: syncMode === "month" ? selectedMonth : undefined,
          since: syncMode === "range" ? rangeSince : undefined,
          until: syncMode === "range" ? rangeUntil : undefined,
          force: forceResync,
        }),
      });

      if (response.status === 401) {
        router.replace("/login");
        return;
      }

      const payload = (await response
        .json()
        .catch(() => null)) as ApiResponse<SyncSummaryPayload> | null;

      if (!response.ok || !payload?.success) {
        setNotice({
          tone: "error",
          message:
            payload && !payload.success
              ? payload.error.message
              : "Sinkronisasi Instagram gagal dijalankan.",
        });
        return;
      }

      const summary = payload.data;
      setSyncSummary(summary);

      if (summary.started) {
        setSyncRunning(true);
        setNotice({
          tone: "info",
          message:
            summary.message ||
            "Sinkronisasi Instagram dimulai di latar belakang. Daftar konten akan diperbarui otomatis.",
        });
      } else if (summary.alreadyRunning) {
        setSyncRunning(true);
        setNotice({
          tone: "info",
          message:
            summary.message ||
            "Sinkronisasi Instagram sedang berjalan di latar belakang.",
        });
      } else {
        setNotice({
          tone: summary.failedCount > 0 ? "info" : "success",
          message: summary.message,
        });
      }

      await fetchPosts();
    } catch {
      setNotice({
        tone: "error",
        message: "Gagal terhubung ke server saat menjalankan sinkronisasi.",
      });
    } finally {
      setIsSyncing(false);
    }
  }

  async function handleDeletePost(postId: string, isPublished = false) {
    if (deletingPostId) return;

    const confirmMessage = isPublished
      ? "Postingan ini sudah dipublikasikan ke Web BPS. Menghapusnya akan menghapus file .jpg lokal, data postingan, dan riwayat antrean terkait. Lanjutkan hapus?"
      : "Hapus postingan ini beserta seluruh file .jpg lokal di penyimpanan?";

    if (!window.confirm(confirmMessage)) {
      return;
    }

    setDeletingPostId(postId);
    setNotice(null);

    try {
      const executeDelete = async (force: boolean) => {
        const query = force ? "?force=true" : "";
        return fetch(`/api/instagram/posts/${postId}${query}`, {
          method: "DELETE",
        });
      };

      let response = await executeDelete(isPublished);

      if (response.status === 401) {
        router.replace("/login");
        return;
      }

      if (response.status === 409 && !isPublished) {
        const forceConfirmed = window.confirm(
          "Postingan ini sudah berstatus PUBLISHED di Web BPS. Tetap paksa hapus postingan dan file lokalnya?"
        );
        if (!forceConfirmed) {
          return;
        }
        response = await executeDelete(true);
        if (response.status === 401) {
          router.replace("/login");
          return;
        }
      }

      const payload = (await response
        .json()
        .catch(() => null)) as ApiResponse<{ ok?: boolean; message?: string }> | null;

      if (!response.ok || !payload?.success) {
        setNotice({
          tone: "error",
          message:
            payload && !payload.success
              ? payload.error.message
              : "Gagal menghapus postingan Instagram.",
        });
        return;
      }

      if (selectedPostId === postId) {
        setSelectedPostId(null);
      }

      setPosts((prev) => prev.filter((item) => item.id !== postId));
      setSelectedIds((prev) => prev.filter((id) => id !== postId));
      setNotice({
        tone: "success",
        message:
          payload.data?.message ??
          "Postingan dan file lokal berhasil dihapus.",
      });

      await fetchPosts();
    } catch {
      setNotice({
        tone: "error",
        message: "Gagal terhubung ke server saat menghapus postingan.",
      });
    } finally {
      setDeletingPostId(null);
    }
  }

  async function handleRetryDownload(postId: string) {
    if (retryingPostId) return;
    setRetryingPostId(postId);
    setNotice(null);

    try {
      const response = await fetch(`/api/instagram/posts/${postId}/retry`, {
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
              : "Gagal mengunduh ulang postingan Instagram.",
        });
        return;
      }

      setNotice({
        tone: "success",
        message: payload.data.message,
      });

      await fetchPosts();
    } catch {
      setNotice({
        tone: "error",
        message: "Gagal terhubung ke server saat mencoba unduh ulang.",
      });
    } finally {
      setRetryingPostId(null);
    }
  }

  const isSyncActive = isSyncing || syncRunning;

  const pipelineStatus: PipelineHealthStatus =
    isSyncActive || hasActiveDownloads
      ? "running"
      : statusCounts.FAILED_DOWNLOAD > 0
        ? "error"
        : "ready";

  return (
    <AppShell title="Konten Instagram" pipelineStatus={pipelineStatus}>
      <div className="space-y-6">
        {/* Top bar: Sync action, status filter, and search */}
        <section
          aria-label="Kontrol sinkronisasi dan filter konten Instagram"
          className="rounded-xl border border-border bg-card p-4"
        >
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <div
                className="flex items-center gap-1 rounded-lg border border-border bg-muted/40 p-1"
                role="tablist"
                aria-label="Mode sinkronisasi Instagram"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={syncMode === "recent"}
                  onClick={() => setSyncMode("recent")}
                  disabled={isSyncActive}
                  className={
                    syncMode === "recent"
                      ? "inline-flex items-center rounded-md bg-card px-3 py-1.5 text-xs font-medium text-foreground shadow-xs transition-colors duration-150"
                      : "inline-flex items-center rounded-md px-3 py-1.5 text-xs text-text-secondary transition-colors duration-150 hover:text-foreground"
                  }
                >
                  Terbaru
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={syncMode === "month"}
                  onClick={() => setSyncMode("month")}
                  disabled={isSyncActive}
                  className={
                    syncMode === "month"
                      ? "inline-flex items-center rounded-md bg-card px-3 py-1.5 text-xs font-medium text-foreground shadow-xs transition-colors duration-150"
                      : "inline-flex items-center rounded-md px-3 py-1.5 text-xs text-text-secondary transition-colors duration-150 hover:text-foreground"
                  }
                >
                  Per Bulan
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={syncMode === "range"}
                  onClick={() => setSyncMode("range")}
                  disabled={isSyncActive}
                  className={
                    syncMode === "range"
                      ? "inline-flex items-center rounded-md bg-card px-3 py-1.5 text-xs font-medium text-foreground shadow-xs transition-colors duration-150"
                      : "inline-flex items-center rounded-md px-3 py-1.5 text-xs text-text-secondary transition-colors duration-150 hover:text-foreground"
                  }
                >
                  Rentang
                </button>
              </div>

              {syncMode === "month" && (
                <input
                  type="month"
                  value={selectedMonth}
                  onChange={(event) => setSelectedMonth(event.target.value)}
                  disabled={isSyncActive}
                  aria-label="Pilih bulan sinkronisasi"
                  className="h-9 rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                />
              )}

              {syncMode === "range" && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    type="date"
                    value={rangeSince}
                    onChange={(event) => setRangeSince(event.target.value)}
                    disabled={isSyncActive}
                    aria-label="Tanggal mulai sinkronisasi"
                    className="h-9 rounded-md border border-input bg-background px-2.5 py-1 text-xs text-foreground shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                  />
                  <span className="text-xs text-muted-foreground">s.d.</span>
                  <input
                    type="date"
                    value={rangeUntil}
                    onChange={(event) => setRangeUntil(event.target.value)}
                    disabled={isSyncActive}
                    aria-label="Tanggal akhir sinkronisasi"
                    className="h-9 rounded-md border border-input bg-background px-2.5 py-1 text-xs text-foreground shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                  />
                </div>
              )}

              <Button
                type="button"
                onClick={() => void handleSyncNow()}
                disabled={isSyncActive}
                className="h-9 gap-2 bg-[#005B96] px-4 text-white hover:bg-[#004a7a]"
              >
                <RefreshCw
                  className={isSyncActive ? "h-4 w-4 animate-spin" : "h-4 w-4"}
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <span>
                  {isSyncActive ? "Menyinkronkan..." : "Sync IG sekarang"}
                </span>
              </Button>

              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-muted/30 px-3 py-1.5 text-xs text-text-secondary select-none hover:text-foreground">
                <input
                  type="checkbox"
                  checked={forceResync}
                  onChange={(event) => setForceResync(event.target.checked)}
                  disabled={isSyncActive}
                  className="h-3.5 w-3.5 rounded border-input accent-[#005B96]"
                />
                <span>Unduh ulang meski sudah ada</span>
              </label>

              <div
                className="flex flex-wrap items-center gap-1 rounded-lg border border-border bg-muted/40 p-1"
                role="tablist"
                aria-label="Filter status unduhan Instagram"
              >
                {STATUS_FILTER_OPTIONS.map((option) => {
                  const isActive = statusFilter === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setStatusFilter(option.value)}
                      className={
                        isActive
                          ? "inline-flex items-center gap-1.5 rounded-md bg-card px-3 py-1.5 text-xs font-medium text-foreground shadow-xs transition-colors duration-150"
                          : "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs text-text-secondary transition-colors duration-150 hover:text-foreground"
                      }
                    >
                      <span>{option.label}</span>
                      <span className="text-muted-foreground tabular-nums">
                        {statusCounts[option.value]}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="relative w-full lg:w-72">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <Input
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Cari caption atau shortcode"
                aria-label="Cari caption atau shortcode"
                className="h-9 pl-9 text-sm"
              />
            </div>
          </div>

          {posts.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleToggleSelectAllVisible}
                  disabled={
                    filteredPosts.length === 0 ||
                    isBulkDeleting ||
                    deletingPostId !== null
                  }
                >
                  {allVisibleSelected ? "Batal Pilih Semua" : "Pilih Semua"}
                </Button>

                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  onClick={() => openBulkDeleteConfirm("selected")}
                  disabled={
                    selectedIds.length === 0 ||
                    isBulkDeleting ||
                    deletingPostId !== null
                  }
                  className="gap-1.5"
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                  <span>Hapus Terpilih ({selectedIds.length})</span>
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => openBulkDeleteConfirm("all")}
                  disabled={
                    posts.length === 0 ||
                    isBulkDeleting ||
                    deletingPostId !== null
                  }
                  className="gap-1.5 border-status-danger-border text-status-danger hover:bg-status-danger-bg hover:text-status-danger"
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                  <span>Hapus Semua</span>
                </Button>
              </div>

              <div
                className="flex items-center gap-2"
              >
                <select
                  value={mediaTypeFilter}
                  onChange={(event) =>
                    setMediaTypeFilter(event.target.value as MediaTypeFilter)
                  }
                  aria-label="Filter tipe media"
                  className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="ALL">Semua Tipe</option>
                  <option value="IMAGE">Foto</option>
                  <option value="CAROUSEL">Carousel</option>
                  <option value="VIDEO">Video / Reels</option>
                </select>

                <div
                  className="flex items-center gap-1 rounded-lg border border-border bg-muted/40 p-1"
                  role="tablist"
                  aria-label="Tampilan galeri konten Instagram"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={viewMode === "grid"}
                    onClick={() => handleChangeViewMode("grid")}
                    className={
                      viewMode === "grid"
                        ? "inline-flex items-center gap-1.5 rounded-md bg-card px-2.5 py-1 text-xs font-medium text-foreground shadow-xs transition-colors duration-150"
                        : "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs text-text-secondary transition-colors duration-150 hover:text-foreground"
                    }
                  >
                    <LayoutGrid className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                    <span>Standar</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={viewMode === "monthly_compact"}
                    onClick={() => handleChangeViewMode("monthly_compact")}
                    className={
                      viewMode === "monthly_compact"
                        ? "inline-flex items-center gap-1.5 rounded-md bg-card px-2.5 py-1 text-xs font-medium text-foreground shadow-xs transition-colors duration-150"
                        : "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs text-text-secondary transition-colors duration-150 hover:text-foreground"
                    }
                  >
                    <CalendarDays className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                    <span>Per Bulan (Ringkas)</span>
                  </button>
                </div>
              </div>

              {selectedIds.length > 0 && (
                <span className="text-xs text-muted-foreground tabular-nums">
                  {selectedIds.length} postingan dipilih
                </span>
              )}
            </div>
          )}

          {notice && (
            <div
              role={notice.tone === "error" ? "alert" : "status"}
              className={cn(
                "mt-3 flex flex-col gap-2 rounded-lg border px-3 py-2 text-xs sm:flex-row sm:items-center sm:justify-between",
                notice.tone === "error" &&
                  "border-status-danger-border bg-status-danger-bg text-status-danger",
                notice.tone === "success" &&
                  "border-status-success-border bg-status-success-bg text-status-success",
                notice.tone === "info" &&
                  "border-status-info-border bg-status-info-bg text-status-info"
              )}
            >
              <div className="flex items-center gap-2">
                {notice.tone === "error" && (
                  <AlertCircle
                    className="h-4 w-4 shrink-0"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                )}
                <span>{notice.message}</span>
              </div>

              {syncSummary &&
                notice.tone !== "error" &&
                !(
                  (syncSummary.started || syncSummary.alreadyRunning) &&
                  syncSummary.discoveredCount === 0 &&
                  syncSummary.downloadedCount === 0
                ) && (
                <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium tabular-nums">
                  <span>Ditemukan: {syncSummary.discoveredCount}</span>
                  <span>Diunduh: {syncSummary.downloadedCount}</span>
                  <span>Dilewati: {syncSummary.skippedCount}</span>
                  <span>Gagal: {syncSummary.failedCount}</span>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Gallery Grid */}
        <section aria-label="Galeri postingan Instagram @bps_sitaro">
          {isLoading ? (
            <div className="flex items-center justify-center gap-2 rounded-xl border border-border bg-card px-6 py-12 text-xs text-muted-foreground">
              <RefreshCw
                className="h-4 w-4 animate-spin"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <span>Memuat konten Instagram...</span>
            </div>
          ) : filteredPosts.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-border bg-card px-6 py-12 text-center">
              <p className="text-sm font-medium text-foreground">
                {posts.length === 0
                  ? "Belum ada postingan Instagram"
                  : "Tidak ada konten yang cocok"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {posts.length === 0
                  ? "Klik tombol Sync IG sekarang untuk mengambil postingan terbaru dari @bps_sitaro."
                  : "Ubah kata kunci pencarian atau pilih filter status lainnya."}
              </p>
              {posts.length > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-4"
                  onClick={() => {
                    setStatusFilter("ALL");
                    setSearchQuery("");
                  }}
                >
                  Reset filter
                </Button>
              )}
            </div>
          ) : (() => {
            const renderPostCard = (
              post: IgPostWithPublishJob,
              index: number,
              compact: boolean
            ) => {
              const primaryFile =
                post.mediaFiles.find((file) => file.isPrimary) ??
                post.mediaFiles[0];
              const isImageFailed = primaryFile
                ? Boolean(failedMediaIds[primaryFile.id])
                : false;
              const isPublished =
                post.publishJob?.uploadStatus === "PUBLISHED";
              const isDeleting = deletingPostId === post.id;
              const isChecked = selectedIdSet.has(post.id);

              return (
                <div
                  key={post.id}
                  className={cn(
                    "group relative flex flex-col overflow-hidden rounded-xl border bg-card text-left transition-colors duration-150 hover:border-primary/40",
                    isChecked
                      ? "border-[#005B96] ring-2 ring-[#005B96]/20"
                      : "border-border"
                  )}
                >
                  <label
                    onClick={(event) => event.stopPropagation()}
                    className={cn(
                      "absolute z-10 inline-flex cursor-pointer items-center justify-center rounded-md border border-border bg-card/90 shadow-xs backdrop-blur-xs transition-colors hover:bg-card",
                      compact ? "top-2 left-2 p-1" : "top-3 left-3 p-1.5"
                    )}
                    title={`Pilih postingan ${post.shortcode}`}
                  >
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => toggleSelectPost(post.id)}
                      disabled={isBulkDeleting || isDeleting}
                      aria-label={`Pilih postingan ${post.shortcode}`}
                      className={cn(
                        "cursor-pointer rounded border-input accent-[#005B96]",
                        compact ? "h-3.5 w-3.5" : "h-4 w-4"
                      )}
                    />
                  </label>

                  <button
                    type="button"
                    onClick={() => setSelectedPostId(post.id)}
                    className="flex flex-1 flex-col text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <div className="relative aspect-[4/5] w-full overflow-hidden border-b border-border bg-muted/40">
                      {primaryFile && !isImageFailed ? (
                        <Image
                          src={getMediaPreviewUrl(primaryFile.id)}
                          alt={post.shortcode}
                          width={800}
                          height={1000}
                          loading={index < 8 ? "eager" : "lazy"}
                          unoptimized
                          onError={() =>
                            setFailedMediaIds((prev) => ({
                              ...prev,
                              [primaryFile.id]: true,
                            }))
                          }
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-xs text-muted-foreground">
                          <ImageIcon
                            className="h-5 w-5"
                            strokeWidth={1.5}
                            aria-hidden="true"
                          />
                          <span>Pratinjau tidak tersedia</span>
                        </div>
                      )}

                      {post.mediaType === "VIDEO" && (
                        <span
                          className={cn(
                            "absolute inline-flex items-center gap-1 rounded-md border border-border bg-card font-medium text-foreground",
                            compact
                              ? "top-2 right-2 px-1.5 py-0.5 text-[10px]"
                              : "top-3 right-3 px-2 py-1 text-xs"
                          )}
                        >
                          <Film
                            className={cn(
                              "text-text-secondary",
                              compact ? "h-3 w-3" : "h-3.5 w-3.5"
                            )}
                            strokeWidth={1.5}
                            aria-hidden="true"
                          />
                          <span>Video</span>
                        </span>
                      )}

                      {post.mediaCount > 1 && (
                        <span
                          className={cn(
                            "absolute inline-flex items-center gap-1 rounded-md border border-border bg-card font-medium text-foreground tabular-nums",
                            compact
                              ? "top-2 right-2 px-1.5 py-0.5 text-[10px]"
                              : "top-3 right-3 px-2 py-1 text-xs"
                          )}
                        >
                          <Layers
                            className={cn(
                              "text-text-secondary",
                              compact ? "h-3 w-3" : "h-3.5 w-3.5"
                            )}
                            strokeWidth={1.5}
                            aria-hidden="true"
                          />
                          <span>{post.mediaCount} slide</span>
                        </span>
                      )}
                    </div>

                    <div
                      className={cn(
                        "flex flex-1 flex-col justify-between",
                        compact ? "gap-1.5 p-2.5" : "gap-3 p-4"
                      )}
                    >
                      <div className={compact ? "space-y-1.5" : "space-y-2"}>
                        <div className="flex items-center justify-between gap-1.5">
                          <PipelineStatusBadge status={post.fetchStatus} />
                          <span
                            className={cn(
                              "text-muted-foreground tabular-nums",
                              compact ? "text-[10px]" : "text-xs"
                            )}
                          >
                            {formatIndoDate(post.publishedAt)}
                          </span>
                        </div>

                        <p
                          className={cn(
                            "font-medium leading-snug text-foreground",
                            compact
                              ? "line-clamp-2 text-xs"
                              : "line-clamp-2 text-sm"
                          )}
                        >
                          {post.captionRaw}
                        </p>
                      </div>
                    </div>
                  </button>

                  <div
                    className={cn(
                      "flex items-center justify-between gap-2 border-t border-border text-muted-foreground",
                      compact ? "px-2.5 py-2 text-[11px]" : "px-4 py-3 text-xs"
                    )}
                  >
                    <span className="truncate font-mono">
                      {primaryFile?.fileName ?? `${post.shortcode}.jpg`}
                    </span>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {!compact && (
                        <span className="font-mono text-[11px]">
                          {post.shortcode}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          void handleDeletePost(post.id, isPublished)
                        }
                        disabled={isDeleting || deletingPostId !== null}
                        aria-label={`Hapus postingan ${post.shortcode}`}
                        title="Hapus post & file lokal"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-transparent text-muted-foreground transition-colors duration-150 hover:border-status-danger-border hover:bg-status-danger-bg hover:text-status-danger disabled:pointer-events-none disabled:opacity-50"
                      >
                        {isDeleting ? (
                          <RefreshCw
                            className="h-3.5 w-3.5 animate-spin"
                            strokeWidth={1.5}
                            aria-hidden="true"
                          />
                        ) : (
                          <Trash2
                            className="h-3.5 w-3.5"
                            strokeWidth={1.5}
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              );
            };

            if (viewMode === "monthly_compact") {
              let runningIndex = 0;
              return (
                <div className="space-y-6">
                  {monthlyGroups.length > 1 && (
                    <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-2">
                      <span className="mr-1 text-xs font-medium text-muted-foreground">
                        Lompat ke bulan:
                      </span>
                      {monthlyGroups.map((group) => (
                        <a
                          key={group.monthKey}
                          href={`#month-section-${group.monthKey}`}
                          className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/40 px-2.5 py-0.5 text-xs font-medium text-foreground transition-colors hover:border-[#005B96] hover:bg-muted"
                        >
                          <span>{group.label}</span>
                          <span className="text-[10px] text-muted-foreground tabular-nums">
                            ({group.posts.length})
                          </span>
                        </a>
                      ))}
                    </div>
                  )}

                  {monthlyGroups.map((group) => (
                    <div
                      key={group.monthKey}
                      id={`month-section-${group.monthKey}`}
                      className="space-y-3 scroll-mt-4"
                    >
                      <div className="flex items-center justify-between border-b border-border pb-2">
                        <div className="flex items-center gap-2">
                          <CalendarDays
                            className="h-4 w-4 text-[#005B96]"
                            strokeWidth={1.5}
                            aria-hidden="true"
                          />
                          <h2 className="text-sm font-semibold text-foreground">
                            {group.label}
                          </h2>
                        </div>
                        <span className="rounded-full border border-border bg-muted/50 px-2.5 py-0.5 text-xs font-medium text-muted-foreground tabular-nums">
                          {group.posts.length} konten
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                        {group.posts.map((post) => {
                          const cardIndex = runningIndex++;
                          return renderPostCard(post, cardIndex, true);
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              );
            }

            return (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {filteredPosts.map((post, index) =>
                  renderPostCard(post, index, false)
                )}
              </div>
            );
          })()}
        </section>
      </div>

      <CarouselPreviewModal
        post={selectedPost}
        open={selectedPost !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedPostId(null);
        }}
        onRetryDownload={handleRetryDownload}
        isRetrying={retryingPostId === selectedPost?.id}
      />

      <Dialog
        open={bulkConfirm !== null}
        onOpenChange={(open) => {
          if (!open && !isBulkDeleting) {
            setBulkConfirm(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {bulkConfirm?.mode === "all"
                ? "Hapus Semua Postingan Instagram?"
                : `Hapus ${bulkConfirm?.totalCount ?? 0} Postingan Terpilih?`}
            </DialogTitle>
            <DialogDescription>
              {bulkConfirm?.mode === "all"
                ? `Seluruh ${bulkConfirm.totalCount} postingan Instagram, file .jpg lokal di penyimpanan, dan riwayat antrean terkait akan dihapus permanen.`
                : `${bulkConfirm?.totalCount ?? 0} postingan terpilih beserta seluruh file .jpg lokal di penyimpanan dan riwayat antrean terkait akan dihapus permanen.`}
            </DialogDescription>
          </DialogHeader>

          {bulkConfirm && bulkConfirm.publishedCount > 0 && (
            <div className="space-y-3 rounded-lg border border-status-danger-border bg-status-danger-bg p-3 text-xs text-status-danger">
              <div className="flex items-start gap-2">
                <AlertTriangle
                  className="mt-0.5 h-4 w-4 shrink-0"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <p>
                  Terdapat{" "}
                  <span className="font-semibold tabular-nums">
                    {bulkConfirm.publishedCount}
                  </span>{" "}
                  postingan yang sudah berstatus{" "}
                  <span className="font-mono font-semibold">PUBLISHED</span> di
                  Web BPS.
                </p>
              </div>
              <label className="flex cursor-pointer items-center gap-2 font-medium text-foreground select-none">
                <input
                  type="checkbox"
                  checked={confirmPublishedChecked}
                  onChange={(event) =>
                    setConfirmPublishedChecked(event.target.checked)
                  }
                  disabled={isBulkDeleting}
                  className="h-4 w-4 rounded border-input accent-[#005B96]"
                />
                <span>
                  Ya, saya mengerti dan tetap hapus postingan yang sudah
                  PUBLISHED
                </span>
              </label>
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setBulkConfirm(null)}
              disabled={isBulkDeleting}
            >
              Batal
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void handleConfirmBulkDelete()}
              disabled={
                isBulkDeleting ||
                (bulkConfirm !== null &&
                  bulkConfirm.publishedCount > 0 &&
                  !confirmPublishedChecked)
              }
              className="gap-1.5"
            >
              {isBulkDeleting ? (
                <>
                  <RefreshCw
                    className="h-3.5 w-3.5 animate-spin"
                    strokeWidth={1.5}
                  />
                  <span>Menghapus...</span>
                </>
              ) : (
                <>
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                  <span>
                    {bulkConfirm?.mode === "all"
                      ? "Hapus Semua"
                      : "Hapus Terpilih"}
                  </span>
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AppShell>
  );
}
