"use client";

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Info,
  RefreshCw,
  ScrollText,
  XCircle,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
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
import type { ActivityStage, ActivityStatus } from "@/generated/prisma/enums";
import {
  formatIndoDateTime,
  getErrorScreenshotUrl,
  type ApiResponse,
} from "@/lib/pipeline-types";
import { cn } from "@/lib/utils";

type LogTabFilter = "ALL" | "STAGE_1" | "STAGE_2" | "FAILED";

const TAB_OPTIONS: { value: LogTabFilter; label: string }[] = [
  { value: "ALL", label: "Semua" },
  { value: "STAGE_1", label: "Tahap 1" },
  { value: "STAGE_2", label: "Tahap 2" },
  { value: "FAILED", label: "Gagal" },
];

const STAGE_LABELS: Record<ActivityStage, string> = {
  STAGE_1: "Tahap 1 · Instagram",
  STAGE_2: "Tahap 2 · Web BPS",
  SYSTEM: "Sistem",
};

const STATUS_BADGE_CONFIG: Record<
  ActivityStatus,
  { label: string; toneClass: string; Icon: typeof Info }
> = {
  INFO: {
    label: "Info",
    toneClass: "bg-status-info-bg text-status-info border-status-info-border",
    Icon: Info,
  },
  SUCCESS: {
    label: "Berhasil",
    toneClass:
      "bg-status-success-bg text-status-success border-status-success-border",
    Icon: CheckCircle2,
  },
  FAILED: {
    label: "Gagal",
    toneClass:
      "bg-status-danger-bg text-status-danger border-status-danger-border",
    Icon: XCircle,
  },
};

interface LogRow {
  id: string;
  stage: ActivityStage;
  action: string;
  status: ActivityStatus;
  message: string;
  metadataJson: string | null;
  createdAt: string;
}

interface ErrorScreenshotItem {
  id: string;
  editedTitle: string;
  uploadStatus: string;
  errorMessage: string | null;
  errorScreenshotPath: string | null;
  updatedAt: string;
  igPost: {
    shortcode: string;
  };
}

interface LogsPayload {
  logs: LogRow[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  errorScreenshots: ErrorScreenshotItem[];
}

function extractJobIdFromMetadata(metadataJson: string | null): string | null {
  if (!metadataJson) return null;
  try {
    const parsed = JSON.parse(metadataJson) as { jobId?: unknown };
    return typeof parsed.jobId === "string" ? parsed.jobId : null;
  } catch {
    return null;
  }
}

export default function LogsPage() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<LogTabFilter>("ALL");
  const [page, setPage] = useState(1);
  const [logs, setLogs] = useState<LogRow[]>([]);
  const [errorScreenshots, setErrorScreenshots] = useState<
    ErrorScreenshotItem[]
  >([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [previewScreenshot, setPreviewScreenshot] =
    useState<ErrorScreenshotItem | null>(null);
  const [screenshotLoadFailed, setScreenshotLoadFailed] = useState(false);

  const fetchLogs = useCallback(
    async (tab: LogTabFilter, targetPage: number) => {
      try {
        const params = new URLSearchParams({
          page: String(targetPage),
          limit: "25",
        });

        if (tab === "STAGE_1" || tab === "STAGE_2") {
          params.set("stage", tab);
        } else if (tab === "FAILED") {
          params.set("status", "FAILED");
        }

        const response = await fetch(`/api/logs?${params.toString()}`, {
          cache: "no-store",
        });

        if (response.status === 401) {
          router.replace("/login");
          return;
        }

        const payload = (await response
          .json()
          .catch(() => null)) as ApiResponse<LogsPayload> | null;

        if (!response.ok || !payload?.success) {
          setErrorMessage(
            payload && !payload.success
              ? payload.error.message
              : "Gagal memuat log aktivitas."
          );
          return;
        }

        setLogs(payload.data.logs);
        setTotal(payload.data.pagination.total);
        setTotalPages(payload.data.pagination.totalPages);
        setErrorScreenshots(payload.data.errorScreenshots);
      } catch {
        setErrorMessage("Tidak dapat terhubung ke server untuk memuat log.");
      } finally {
        setIsLoading(false);
      }
    },
    [router]
  );

  useEffect(() => {
    let cancelled = false;

    async function run() {
      try {
        const params = new URLSearchParams({
          page: String(page),
          limit: "25",
        });

        if (activeTab === "STAGE_1" || activeTab === "STAGE_2") {
          params.set("stage", activeTab);
        } else if (activeTab === "FAILED") {
          params.set("status", "FAILED");
        }

        const response = await fetch(`/api/logs?${params.toString()}`, {
          cache: "no-store",
        });

        if (cancelled) return;

        if (response.status === 401) {
          router.replace("/login");
          return;
        }

        const payload = (await response
          .json()
          .catch(() => null)) as ApiResponse<LogsPayload> | null;

        if (cancelled) return;

        if (!response.ok || !payload?.success) {
          setErrorMessage(
            payload && !payload.success
              ? payload.error.message
              : "Gagal memuat log aktivitas."
          );
          return;
        }

        setLogs(payload.data.logs);
        setTotal(payload.data.pagination.total);
        setTotalPages(payload.data.pagination.totalPages);
        setErrorScreenshots(payload.data.errorScreenshots);
      } catch {
        if (!cancelled) {
          setErrorMessage("Tidak dapat terhubung ke server untuk memuat log.");
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    }

    void run();
    return () => {
      cancelled = true;
    };
  }, [activeTab, page, router]);

  function handleTabChange(nextTab: LogTabFilter) {
    setIsLoading(true);
    setErrorMessage(null);
    setActiveTab(nextTab);
    setPage(1);
  }

  function handlePageChange(nextPage: number) {
    setIsLoading(true);
    setErrorMessage(null);
    setPage(nextPage);
  }

  function handleManualRefresh() {
    setIsLoading(true);
    setErrorMessage(null);
    void fetchLogs(activeTab, page);
  }

  function handleOpenScreenshot(item: ErrorScreenshotItem) {
    setScreenshotLoadFailed(false);
    setPreviewScreenshot(item);
  }

  const screenshotByJobId = new Map(
    errorScreenshots.map((item) => [item.id, item])
  );

  return (
    <AppShell
      title="Log Aktivitas"
      pipelineStatus={errorScreenshots.length > 0 ? "error" : "ready"}
    >
      <div className="space-y-6">
        {/* Header bar */}
        <section className="flex flex-col gap-4 rounded-xl border border-border bg-card p-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <h2 className="text-base font-medium text-foreground">
              Audit trail &amp; diagnosa pipeline
            </h2>
            <p className="text-sm text-muted-foreground">
              Pantau seluruh aktivitas Stage 1, Stage 2, serta tangkapan layar error Playwright Web BPS.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={handleManualRefresh}
            disabled={isLoading}
            className="gap-1.5 self-start sm:self-auto"
          >
            <RefreshCw
              className={cn("h-4 w-4", isLoading && "animate-spin")}
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <span>Muat ulang</span>
          </Button>
        </section>

        {/* Playwright error screenshots strip (when available) */}
        {errorScreenshots.length > 0 && (
          <section className="space-y-3 rounded-xl border border-status-danger-border bg-status-danger-bg p-6">
            <div className="flex items-center gap-2 text-sm font-medium text-status-danger">
              <Camera className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
              <span>
                Tangkapan layar error Playwright ({errorScreenshots.length})
              </span>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {errorScreenshots.slice(0, 6).map((item) => (
                <div
                  key={item.id}
                  className="flex flex-col justify-between gap-3 rounded-lg border border-border bg-card p-4"
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded border border-border bg-muted px-2 py-0.5 font-mono text-xs text-text-secondary">
                        {item.igPost.shortcode}
                      </span>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {formatIndoDateTime(item.updatedAt)}
                      </span>
                    </div>
                    <p className="line-clamp-1 text-sm font-medium text-foreground">
                      {item.editedTitle}
                    </p>
                    {item.errorMessage && (
                      <p className="line-clamp-2 text-xs text-status-danger">
                        {item.errorMessage}
                      </p>
                    )}
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleOpenScreenshot(item)}
                    className="w-full gap-1.5"
                  >
                    <Camera className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                    <span>Lihat screenshot</span>
                  </Button>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Filter tabs */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div
            className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-border bg-muted/50 p-1"
            role="tablist"
            aria-label="Filter log aktivitas"
          >
            {TAB_OPTIONS.map((tab) => {
              const isActive = activeTab === tab.value;
              return (
                <button
                  key={tab.value}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => handleTabChange(tab.value)}
                  className={cn(
                    "rounded-md px-3 py-1.5 text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    isActive
                      ? "bg-card text-foreground shadow-xs"
                      : "text-text-secondary hover:text-foreground"
                  )}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <span className="text-xs text-muted-foreground tabular-nums">
            Total {total} entri log
          </span>
        </div>

        {/* Error banner */}
        {errorMessage && (
          <div className="flex items-start gap-2 rounded-xl border border-status-danger-border bg-status-danger-bg p-4 text-sm text-status-danger">
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Activity log table */}
        <section className="overflow-hidden rounded-xl border border-border bg-card">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="px-4 py-3 text-xs font-medium text-text-secondary">
                  Waktu
                </TableHead>
                <TableHead className="px-4 py-3 text-xs font-medium text-text-secondary">
                  Tahap
                </TableHead>
                <TableHead className="px-4 py-3 text-xs font-medium text-text-secondary">
                  Aksi
                </TableHead>
                <TableHead className="px-4 py-3 text-xs font-medium text-text-secondary">
                  Status
                </TableHead>
                <TableHead className="px-4 py-3 text-xs font-medium text-text-secondary">
                  Pesan
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && logs.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={5}
                    className="px-4 py-12 text-center text-sm text-muted-foreground"
                  >
                    Memuat log aktivitas...
                  </TableCell>
                </TableRow>
              ) : logs.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="px-4 py-12 text-center">
                    <div className="mx-auto flex max-w-sm flex-col items-center gap-2 text-muted-foreground">
                      <ScrollText
                        className="h-6 w-6"
                        strokeWidth={1.5}
                        aria-hidden="true"
                      />
                      <span className="text-sm font-medium text-foreground">
                        Belum ada log aktivitas
                      </span>
                      <span className="text-xs">
                        Aktivitas sinkronisasi Instagram dan unggah Web BPS akan tercatat di sini.
                      </span>
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                logs.map((log) => {
                  const statusCfg = STATUS_BADGE_CONFIG[log.status];
                  const StatusIcon = statusCfg.Icon;
                  const linkedJobId = extractJobIdFromMetadata(
                    log.metadataJson
                  );
                  const linkedScreenshot = linkedJobId
                    ? screenshotByJobId.get(linkedJobId)
                    : undefined;

                  return (
                    <TableRow key={log.id} className="align-top">
                      <TableCell className="px-4 py-3 text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                        {formatIndoDateTime(log.createdAt)}
                      </TableCell>
                      <TableCell className="px-4 py-3 whitespace-nowrap">
                        <span className="inline-flex items-center rounded-md border border-border bg-muted px-2 py-0.5 text-xs font-medium text-text-secondary">
                          {STAGE_LABELS[log.stage]}
                        </span>
                      </TableCell>
                      <TableCell className="px-4 py-3 font-mono text-xs whitespace-nowrap text-foreground">
                        {log.action}
                      </TableCell>
                      <TableCell className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium",
                            statusCfg.toneClass
                          )}
                        >
                          <StatusIcon
                            className="h-3.5 w-3.5"
                            strokeWidth={1.5}
                            aria-hidden="true"
                          />
                          <span>{statusCfg.label}</span>
                        </span>
                      </TableCell>
                      <TableCell className="px-4 py-3 text-sm text-foreground">
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                          <span className="leading-relaxed">{log.message}</span>
                          {linkedScreenshot && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                handleOpenScreenshot(linkedScreenshot)
                              }
                              className="shrink-0 gap-1.5"
                            >
                              <Camera
                                className="h-4 w-4"
                                strokeWidth={1.5}
                                aria-hidden="true"
                              />
                              <span>Lihat screenshot</span>
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>

          {/* Pagination footer */}
          <div className="flex items-center justify-between border-t border-border bg-muted/30 px-4 py-3">
            <span className="text-xs text-muted-foreground tabular-nums">
              Halaman {page} dari {totalPages}
            </span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page <= 1 || isLoading}
                onClick={() => handlePageChange(Math.max(1, page - 1))}
                className="gap-1"
              >
                <ChevronLeft
                  className="h-4 w-4"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <span>Sebelumnya</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page >= totalPages || isLoading}
                onClick={() =>
                  handlePageChange(Math.min(totalPages, page + 1))
                }
                className="gap-1"
              >
                <span>Berikutnya</span>
                <ChevronRight
                  className="h-4 w-4"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
              </Button>
            </div>
          </div>
        </section>
      </div>

      {/* Playwright Error Screenshot Modal */}
      <Dialog
        open={Boolean(previewScreenshot)}
        onOpenChange={(open) => {
          if (!open) setPreviewScreenshot(null);
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto p-6 sm:max-w-4xl">
          {previewScreenshot && (
            <>
              <DialogHeader className="space-y-1 pr-8">
                <DialogTitle className="text-base font-medium text-foreground">
                  Screenshot error Playwright · {previewScreenshot.igPost.shortcode}
                </DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground">
                  {previewScreenshot.editedTitle} ·{" "}
                  <span className="tabular-nums">
                    {formatIndoDateTime(previewScreenshot.updatedAt)}
                  </span>
                </DialogDescription>
              </DialogHeader>

              {previewScreenshot.errorMessage && (
                <div className="flex items-start gap-2 rounded-lg border border-status-danger-border bg-status-danger-bg p-3 text-xs text-status-danger">
                  <AlertCircle
                    className="mt-0.5 h-4 w-4 shrink-0"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                  <span>{previewScreenshot.errorMessage}</span>
                </div>
              )}

              <div className="overflow-hidden rounded-xl border border-border bg-muted/40">
                {!screenshotLoadFailed ? (
                  <Image
                    src={getErrorScreenshotUrl(previewScreenshot.id)}
                    alt={`Screenshot error ${previewScreenshot.igPost.shortcode}`}
                    width={1366}
                    height={900}
                    loading="eager"
                    unoptimized
                    onError={() => setScreenshotLoadFailed(true)}
                    className="h-auto w-full object-contain"
                  />
                ) : (
                  <div className="flex h-64 flex-col items-center justify-center gap-2 text-muted-foreground">
                    <Camera
                      className="h-6 w-6"
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />
                    <span className="text-xs">
                      Berkas screenshot error gagal dimuat.
                    </span>
                  </div>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </AppShell>
  );
}
