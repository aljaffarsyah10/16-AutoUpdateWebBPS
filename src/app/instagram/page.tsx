"use client";

import { useMemo, useState } from "react";
import Image from "next/image";
import { Layers, RefreshCw, Search } from "lucide-react";
import { CarouselPreviewModal } from "@/components/instagram/CarouselPreviewModal";
import { AppShell } from "@/components/layout/AppShell";
import { PipelineStatusBadge } from "@/components/shared/PipelineStatusBadge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { IgFetchStatus } from "@/generated/prisma/enums";
import {
  formatIndoDate,
  INITIAL_IG_POSTS,
  type IgPostItem,
} from "@/lib/mock-pipeline-data";

type StatusFilter = "ALL" | "DOWNLOADED" | "DOWNLOADING" | "FAILED_DOWNLOAD";

const STATUS_FILTER_OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: "ALL", label: "Semua" },
  { value: "DOWNLOADED", label: "Terunduh" },
  { value: "DOWNLOADING", label: "Sedang unduh" },
  { value: "FAILED_DOWNLOAD", label: "Gagal" },
];

export default function InstagramPage() {
  const [posts, setPosts] = useState<IgPostItem[]>(INITIAL_IG_POSTS);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedPostId, setSelectedPostId] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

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
      else if (post.fetchStatus === "DOWNLOADING") counts.DOWNLOADING += 1;
      else if (post.fetchStatus === "FAILED_DOWNLOAD") counts.FAILED_DOWNLOAD += 1;
    }

    return counts;
  }, [posts]);

  const filteredPosts = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    return posts.filter((post) => {
      const matchesStatus =
        statusFilter === "ALL" ||
        post.fetchStatus === (statusFilter as IgFetchStatus);

      if (!matchesStatus) return false;
      if (!query) return true;

      return (
        post.captionRaw.toLowerCase().includes(query) ||
        post.shortcode.toLowerCase().includes(query) ||
        post.mediaFiles.some((file) =>
          file.fileName.toLowerCase().includes(query)
        )
      );
    });
  }, [posts, searchQuery, statusFilter]);

  function handleSyncNow() {
    if (isSyncing) return;
    setIsSyncing(true);
    setSyncNotice(null);

    window.setTimeout(() => {
      setIsSyncing(false);
      setSyncNotice(
        "Sinkronisasi @bps_sitaro selesai. Tidak ada postingan baru sejak pembaruan terakhir."
      );
    }, 600);
  }

  function handleRetryDownload(postId: string) {
    setPosts((prev) =>
      prev.map((post) =>
        post.id === postId
          ? {
              ...post,
              fetchStatus: "DOWNLOADED",
              errorMessage: null,
            }
          : post
      )
    );
  }

  return (
    <AppShell title="Konten Instagram" pipelineStatus="ready">
      <div className="space-y-6">
        {/* Top bar: Sync action, status filter, and search */}
        <section
          aria-label="Kontrol sinkronisasi dan filter konten Instagram"
          className="rounded-xl border border-border bg-card p-4"
        >
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                onClick={handleSyncNow}
                disabled={isSyncing}
                className="h-9 gap-2 bg-[#005B96] px-4 text-white hover:bg-[#004a7a]"
              >
                <RefreshCw
                  className={isSyncing ? "h-4 w-4 animate-spin" : "h-4 w-4"}
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <span>
                  {isSyncing ? "Menyinkronkan..." : "Sync IG sekarang"}
                </span>
              </Button>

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

          {syncNotice && (
            <p
              role="status"
              className="mt-3 rounded-lg border border-status-info-border bg-status-info-bg px-3 py-2 text-xs text-status-info"
            >
              {syncNotice}
            </p>
          )}
        </section>

        {/* Gallery Grid */}
        <section aria-label="Galeri postingan Instagram @bps_sitaro">
          {filteredPosts.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-border bg-card px-6 py-12 text-center">
              <p className="text-sm font-medium text-foreground">
                Tidak ada konten yang cocok
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Ubah kata kunci pencarian atau pilih filter status lainnya.
              </p>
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
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {filteredPosts.map((post) => {
                const primaryFile =
                  post.mediaFiles.find((file) => file.isPrimary) ??
                  post.mediaFiles[0];

                return (
                  <button
                    key={post.id}
                    type="button"
                    onClick={() => setSelectedPostId(post.id)}
                    className="group flex flex-col overflow-hidden rounded-xl border border-border bg-card text-left transition-colors duration-150 hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <div className="relative aspect-[4/5] w-full overflow-hidden border-b border-border bg-muted/40">
                      {primaryFile ? (
                        <Image
                          src={primaryFile.previewUrl}
                          alt={post.shortcode}
                          width={800}
                          height={1000}
                          unoptimized
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-xs text-muted-foreground">
                          Pratinjau tidak tersedia
                        </div>
                      )}

                      {post.mediaCount > 1 && (
                        <span className="absolute top-3 right-3 inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-xs font-medium text-foreground tabular-nums">
                          <Layers
                            className="h-3.5 w-3.5 text-text-secondary"
                            strokeWidth={1.5}
                            aria-hidden="true"
                          />
                          <span>{post.mediaCount} slide</span>
                        </span>
                      )}
                    </div>

                    <div className="flex flex-1 flex-col justify-between gap-3 p-4">
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <PipelineStatusBadge status={post.fetchStatus} />
                          <span className="text-xs text-muted-foreground tabular-nums">
                            {formatIndoDate(post.publishedAt)}
                          </span>
                        </div>

                        <p className="line-clamp-2 text-sm font-medium leading-snug text-foreground">
                          {post.captionRaw}
                        </p>
                      </div>

                      <div className="flex items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
                        <span className="truncate font-mono">
                          {primaryFile?.fileName ?? `${post.shortcode}.jpg`}
                        </span>
                        <span className="shrink-0 font-mono text-[11px]">
                          {post.shortcode}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>

      <CarouselPreviewModal
        post={selectedPost}
        open={selectedPost !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedPostId(null);
        }}
        onRetryDownload={handleRetryDownload}
      />
    </AppShell>
  );
}
