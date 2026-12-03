"use client";

import { useMemo, useState } from "react";
import { ExternalLink, FileEdit, RotateCcw } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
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
} from "@/components/upload-queue/ArticleCuratorDrawer";
import type { BpsUploadStatus } from "@/generated/prisma/enums";
import {
  formatIndoDateTime,
  INITIAL_PUBLISH_JOBS,
  type BpsArticleCategory,
  type BpsPublishJobItem,
} from "@/lib/mock-pipeline-data";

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
  const [jobs, setJobs] = useState<BpsPublishJobItem[]>(INITIAL_PUBLISH_JOBS);
  const [activeTab, setActiveTab] = useState<QueueTab>("ALL");
  const [editingJobId, setEditingJobId] = useState<string | null>(null);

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

  function handleSaveJob(
    jobId: string,
    action: CuratorSubmitAction,
    values: {
      editedTitle: string;
      category: BpsArticleCategory;
      editedContent: string;
      primaryMediaId: string | null;
    }
  ) {
    const nextStatus: BpsUploadStatus =
      action === "approve"
        ? "QUEUED_FOR_UPLOAD"
        : action === "skip"
          ? "SKIPPED"
          : "READY_FOR_REVIEW";

    setJobs((prev) =>
      prev.map((job) => {
        if (job.id !== jobId) return job;

        const updatedMediaFiles = values.primaryMediaId
          ? job.mediaFiles.map((file) => ({
              ...file,
              isPrimary: file.id === values.primaryMediaId,
            }))
          : job.mediaFiles;

        return {
          ...job,
          editedTitle: values.editedTitle,
          category: values.category,
          editedContent: values.editedContent,
          uploadStatus: nextStatus,
          errorMessage: action === "approve" ? null : job.errorMessage,
          updatedAt: new Date().toISOString(),
          mediaFiles: updatedMediaFiles,
        };
      })
    );
  }

  function handleRetryJob(jobId: string) {
    setJobs((prev) =>
      prev.map((job) =>
        job.id === jobId
          ? {
              ...job,
              uploadStatus: "QUEUED_FOR_UPLOAD",
              retryCount: job.retryCount + 1,
              errorMessage: null,
              updatedAt: new Date().toISOString(),
            }
          : job
      )
    );
  }

  return (
    <AppShell title="Antrean Web BPS" pipelineStatus="ready">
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
        </section>

        {/* Queue Table */}
        <section
          aria-label="Daftar antrean publikasi Web BPS"
          className="rounded-xl border border-border bg-card text-card-foreground"
        >
          {filteredJobs.length === 0 ? (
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
                  const primaryFile =
                    job.mediaFiles.find((file) => file.isPrimary) ??
                    job.mediaFiles[0];
                  const canRetry =
                    job.uploadStatus === "FAILED_UPLOAD" ||
                    job.uploadStatus === "NEEDS_MANUAL_ACTION";

                  return (
                    <TableRow key={job.id}>
                      <TableCell className="max-w-xs px-4 py-3 whitespace-normal">
                        <div className="space-y-1">
                          <p className="line-clamp-2 text-sm font-medium text-foreground">
                            {job.editedTitle}
                          </p>
                          <p className="font-mono text-xs text-muted-foreground">
                            {job.shortcode}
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
                              onClick={() => handleRetryJob(job.id)}
                              className="gap-1.5"
                            >
                              <RotateCcw
                                className="h-4 w-4"
                                strokeWidth={1.5}
                                aria-hidden="true"
                              />
                              <span>Retry</span>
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
