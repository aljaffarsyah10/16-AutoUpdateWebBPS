"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Info,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import type { PipelineHealthStatus } from "@/components/layout/Topbar";
import { StatCard } from "@/components/shared/StatCard";
import { Button } from "@/components/ui/button";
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
  type ApiResponse,
  type DashboardPayload,
} from "@/lib/pipeline-types";
import { cn } from "@/lib/utils";

const STAGE_LABELS: Record<ActivityStage, string> = {
  STAGE_1: "Tahap 1 · Instagram",
  STAGE_2: "Tahap 2 · Web BPS",
  SYSTEM: "Sistem",
};

const LOG_STATUS_CONFIG: Record<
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

function resolvePipelineStatus(
  data: DashboardPayload | null
): PipelineHealthStatus {
  if (!data) return "ready";
  if (data.status.syncRunning || data.status.queueRunning) return "running";
  if (data.stats.failedDownloadPosts > 0 || data.stats.failedUploadCount > 0) {
    return "error";
  }
  return "ready";
}

export default function DashboardPage() {
  const router = useRouter();
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setErrorMessage(null);

    try {
      const response = await fetch("/api/dashboard", { cache: "no-store" });

      if (response.status === 401) {
        router.replace("/login");
        return;
      }

      const payload = (await response
        .json()
        .catch(() => null)) as ApiResponse<DashboardPayload> | null;

      if (!response.ok || !payload?.success) {
        setErrorMessage(
          payload && !payload.success
            ? payload.error.message
            : "Gagal memuat data ringkasan dashboard."
        );
        return;
      }

      setData(payload.data);
    } catch {
      setErrorMessage(
        "Tidak dapat terhubung ke server untuk memuat data dashboard."
      );
    } finally {
      setIsLoading(false);
    }
  }, [router]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadDashboard();
    }, 0);

    return () => {
      window.clearTimeout(timer);
    };
  }, [loadDashboard]);

  const stats = data?.stats;
  const recentLogs = data?.recentLogs ?? [];
  const queueTotal = stats
    ? stats.readyForReviewCount + stats.queuedCount + stats.uploadingCount
    : 0;

  return (
    <AppShell title="Dashboard" pipelineStatus={resolvePipelineStatus(data)}>
      <div className="space-y-6">
        {errorMessage && (
          <div
            role="alert"
            className="flex flex-col gap-3 rounded-xl border border-status-danger-border bg-status-danger-bg px-4 py-3 text-xs text-status-danger sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex items-center gap-2">
              <AlertCircle
                className="h-4 w-4 shrink-0"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <span>{errorMessage}</span>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setIsLoading(true);
                void loadDashboard();
              }}
              className="h-8 gap-1.5 bg-card text-foreground"
            >
              <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
              <span>Muat ulang</span>
            </Button>
          </div>
        )}

        <section aria-label="Ringkasan statistik pipeline">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Total post Instagram"
              value={isLoading ? "—" : (stats?.totalPosts ?? 0)}
              context="Akun @bps_sitaro"
            />
            <StatCard
              label="File .jpg siap"
              value={isLoading ? "—" : (stats?.downloadedJpgCount ?? 0)}
              context={
                isLoading
                  ? "Memuat ringkasan media"
                  : `Tervalidasi dari ${stats?.downloadedPosts ?? 0} post`
              }
            />
            <StatCard
              label="Antrean Web BPS"
              value={isLoading ? "—" : queueTotal}
              context={
                isLoading
                  ? "Memuat status antrean"
                  : `${stats?.readyForReviewCount ?? 0} perlu review, ${(stats?.queuedCount ?? 0) + (stats?.uploadingCount ?? 0)} antrean`
              }
            />
            <StatCard
              label="Tayang Web BPS"
              value={isLoading ? "—" : (stats?.publishedCount ?? 0)}
              context="Total artikel terpublikasi"
            />
          </div>
        </section>

        <section
          aria-label="Aktivitas pipeline terbaru"
          className="rounded-xl border border-border bg-card text-card-foreground"
        >
          <div className="flex flex-col gap-3 border-b border-border px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-medium text-foreground">
                Aktivitas pipeline terbaru
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Pembaruan terbaru dari sinkronisasi Instagram dan antrean publikasi Web BPS.
              </p>
            </div>

            <div className="flex items-center gap-3">
              <Link
                href="/upload-queue"
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground transition-colors duration-150 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span>Buka antrean</span>
                <ArrowRight className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              </Link>
              <Link
                href="/logs"
                className="inline-flex items-center gap-1 rounded-md px-1 py-0.5 text-xs font-medium text-primary transition-colors duration-150 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span>Lihat semua log</span>
              </Link>
            </div>
          </div>

          {isLoading ? (
            <div className="flex items-center justify-center gap-2 px-6 py-12 text-xs text-muted-foreground">
              <RefreshCw
                className="h-4 w-4 animate-spin"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <span>Memuat aktivitas pipeline...</span>
            </div>
          ) : recentLogs.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
              <p className="text-sm font-medium text-foreground">
                Belum ada aktivitas pipeline
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Jalankan sinkronisasi Instagram di halaman Konten Instagram untuk mulai mencatat aktivitas.
              </p>
            </div>
          ) : (
            <div className="px-2 py-1 sm:px-3">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="px-3 text-xs font-medium text-text-secondary">
                      Aktivitas
                    </TableHead>
                    <TableHead className="px-3 text-xs font-medium text-text-secondary">
                      Tahap
                    </TableHead>
                    <TableHead className="px-3 text-xs font-medium text-text-secondary">
                      Status
                    </TableHead>
                    <TableHead className="px-3 text-right text-xs font-medium text-text-secondary">
                      Waktu
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {recentLogs.map((log) => {
                    const statusConfig = LOG_STATUS_CONFIG[log.status];
                    const StatusIcon = statusConfig.Icon;

                    return (
                      <TableRow key={log.id}>
                        <TableCell className="max-w-[420px] px-3 py-3 whitespace-normal">
                          <div className="text-sm font-medium text-foreground">
                            {log.message}
                          </div>
                          <div className="mt-0.5 font-mono text-xs text-muted-foreground">
                            {log.action}
                          </div>
                        </TableCell>
                        <TableCell className="px-3 py-3 text-xs text-text-secondary">
                          {STAGE_LABELS[log.stage]}
                        </TableCell>
                        <TableCell className="px-3 py-3">
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs leading-none font-medium whitespace-nowrap",
                              statusConfig.toneClass
                            )}
                          >
                            <StatusIcon
                              className="h-3.5 w-3.5 shrink-0"
                              strokeWidth={1.5}
                              aria-hidden="true"
                            />
                            <span>{statusConfig.label}</span>
                          </span>
                        </TableCell>
                        <TableCell className="px-3 py-3 text-right font-mono text-xs text-muted-foreground tabular-nums">
                          {formatIndoDateTime(log.createdAt)}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
