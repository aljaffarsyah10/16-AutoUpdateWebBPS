"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CalendarClock,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Newspaper,
  Puzzle,
  RefreshCw,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatIndoDate, type ApiResponse } from "@/lib/pipeline-types";

interface BpsBeritaRow {
  no: string;
  jenisKegiatan: string;
  judul: string;
  tanggal: string;
}

interface CandidateAfterCutoff {
  jobId: string;
  shortcode: string;
  title: string;
  category: string;
  newsDate: string;
  uploadStatus: string;
}

interface BpsBeritaCheckPayload {
  ok: boolean;
  needsLogin: boolean;
  sourceType?: "EXTENSION" | "PLAYWRIGHT";
  sourceUrl: string;
  checkedAt: string;
  latestDate: string | null;
  items: BpsBeritaRow[];
  candidatesAfterCutoff?: CandidateAfterCutoff[];
  uploadStats?: {
    totalPublishedCount: number;
    extensionPublishedCount: number;
    playwrightOrOtherCount: number;
  };
  message: string;
  session: {
    hasSession: boolean;
    updatedAt: string | null;
  };
  localReference: {
    latestIgPost: {
      shortcode: string;
      publishedAt: string;
      captionRaw: string;
    } | null;
    latestPublishedJob: {
      editedTitle: string;
      newsDate: string | null;
      updatedAt: string;
    } | null;
  };
}

export default function BpsBeritaPage() {
  const router = useRouter();
  const [data, setData] = useState<BpsBeritaCheckPayload | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isOpeningSession, setIsOpeningSession] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [extensionToken, setExtensionToken] = useState<string>("");
  const [showToken, setShowToken] = useState(false);
  const [copiedToken, setCopiedToken] = useState(false);
  const [isRegeneratingToken, setIsRegeneratingToken] = useState(false);

  const checkLatestBerita = useCallback(
    async (mode: "default" | "playwright" = "default") => {
      setIsLoading(true);
      setErrorMessage(null);

      try {
        const endpoint =
          mode === "playwright"
            ? "/api/bps-berita/latest?source=playwright"
            : "/api/bps-berita/latest";
        const response = await fetch(endpoint, {
          cache: "no-store",
        });

        if (response.status === 401) {
          router.replace("/login");
          return;
        }

        const payload = (await response
          .json()
          .catch(() => null)) as ApiResponse<BpsBeritaCheckPayload> | null;

        if (!response.ok || !payload?.success) {
          setErrorMessage(
            payload && !payload.success
              ? payload.error.message
              : "Gagal memeriksa tabel berita Web BPS."
          );
          return;
        }

        setData(payload.data);
      } catch {
        setErrorMessage("Tidak dapat terhubung ke server.");
      } finally {
        setIsLoading(false);
      }
    },
    [router]
  );

  const fetchExtensionToken = useCallback(async () => {
    try {
      const response = await fetch("/api/bps-berita/extension-token", {
        cache: "no-store",
      });
      if (!response.ok) return;
      const payload = (await response
        .json()
        .catch(() => null)) as ApiResponse<{ token: string }> | null;
      if (payload?.success) {
        setExtensionToken(payload.data.token);
      }
    } catch {
      // Ignore token fetch errors on initial load
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void checkLatestBerita("default");
      void fetchExtensionToken();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [checkLatestBerita, fetchExtensionToken]);

  async function handleRegenerateToken() {
    if (isRegeneratingToken) return;
    setIsRegeneratingToken(true);
    try {
      const response = await fetch("/api/bps-berita/extension-token", {
        method: "POST",
      });
      const payload = (await response
        .json()
        .catch(() => null)) as ApiResponse<{ token: string }> | null;
      if (response.ok && payload?.success) {
        setExtensionToken(payload.data.token);
        setSessionNotice("Extension Token baru berhasil dibuat.");
      }
    } finally {
      setIsRegeneratingToken(false);
    }
  }

  async function handleCopyToken() {
    if (!extensionToken) return;
    await navigator.clipboard.writeText(extensionToken).catch(() => undefined);
    setCopiedToken(true);
    window.setTimeout(() => setCopiedToken(false), 2000);
  }

  async function handleInteractiveLogin() {
    if (isOpeningSession) return;
    setIsOpeningSession(true);
    setSessionNotice(null);
    setErrorMessage(null);

    try {
      const response = await fetch("/api/bps-berita/session", {
        method: "POST",
      });

      if (response.status === 401) {
        router.replace("/login");
        return;
      }

      const payload = (await response
        .json()
        .catch(() => null)) as ApiResponse<{
        ok: boolean;
        message: string;
      }> | null;

      if (!response.ok || !payload?.success) {
        setErrorMessage(
          payload && !payload.success
            ? payload.error.message
            : "Gagal membuka browser login Web BPS."
        );
        return;
      }

      if (!payload.data.ok) {
        setErrorMessage(payload.data.message);
        return;
      }

      setSessionNotice(payload.data.message);
      await checkLatestBerita("playwright");
    } catch {
      setErrorMessage("Gagal terhubung ke server saat menyimpan sesi Web BPS.");
    } finally {
      setIsOpeningSession(false);
    }
  }

  return (
    <AppShell
      title="Berita Web BPS"
      pipelineStatus={
        isLoading || isOpeningSession
          ? "running"
          : data?.ok
            ? "ready"
            : "error"
      }
    >
      <div className="space-y-6">
        {/* Action Bar */}
        <section className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-foreground">
              Cek Singkat 3 Berita Terakhir di Web BPS
            </h2>
            <p className="text-xs text-muted-foreground">
              Membaca tabel daftar berita dari{" "}
              <a
                href={data?.sourceUrl ?? "https://web-be.apps.bps.go.id/berita"}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-medium text-[#005B96] hover:underline"
              >
                <span>
                  {data?.sourceUrl ?? "https://web-be.apps.bps.go.id/berita"}
                </span>
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>{" "}
              via Browser Extension atau sesi Playwright tersimpan.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => void handleInteractiveLogin()}
              disabled={isOpeningSession || isLoading}
              className="gap-2"
            >
              <KeyRound className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              <span>
                {isOpeningSession
                  ? "Menunggu Login..."
                  : "Login Playwright (Opsional)"}
              </span>
            </Button>

            <Button
              type="button"
              onClick={() => void checkLatestBerita("default")}
              disabled={isLoading || isOpeningSession}
              className="gap-2 bg-[#005B96] text-white hover:bg-[#004a7a]"
            >
              <RefreshCw
                className={isLoading ? "h-4 w-4 animate-spin" : "h-4 w-4"}
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <span>{isLoading ? "Memuat..." : "Muat Ulang Data"}</span>
            </Button>
          </div>
        </section>

        {/* Summary Cards */}
        <section className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="rounded-xl border border-border bg-card p-4">
            <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              <CalendarClock className="h-4 w-4 text-[#005B96]" strokeWidth={1.5} aria-hidden="true" />
              <span>Tanggal Berita Terakhir (Web BPS)</span>
            </div>
            <p className="mt-2 text-xl font-semibold text-foreground tabular-nums">
              {data?.latestDate ?? (isLoading ? "Memuat..." : "Belum tersedia")}
            </p>
            <p className="mt-1 truncate text-xs text-muted-foreground">
              {data?.items[0]?.judul ?? "Belum ada judul berita terbaca."}
            </p>
          </div>

          <div className="rounded-xl border border-border bg-card p-4">
            <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              <Newspaper className="h-4 w-4 text-[#005B96]" strokeWidth={1.5} aria-hidden="true" />
              <span>Konten IG Terunduh Terbaru (Lokal)</span>
            </div>
            <p className="mt-2 text-xl font-semibold text-foreground tabular-nums">
              {data?.localReference.latestIgPost
                ? formatIndoDate(data.localReference.latestIgPost.publishedAt)
                : isLoading
                  ? "Memuat..."
                  : "Belum ada"}
            </p>
            <p className="mt-1 truncate text-xs text-muted-foreground">
              {data?.localReference.latestIgPost
                ? `Shortcode: ${data.localReference.latestIgPost.shortcode}`
                : "Jalankan Sync IG di menu Konten Instagram."}
            </p>
          </div>

          <div className="rounded-xl border border-border bg-card p-4">
            <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              <CheckCircle2 className="h-4 w-4 text-[#005B96]" strokeWidth={1.5} aria-hidden="true" />
              <span>Sumber &amp; Statistik Upload</span>
            </div>
            <p className="mt-2 text-xl font-semibold text-foreground">
              {data?.sourceType === "EXTENSION"
                ? data.items.length > 0
                  ? "Browser Extension"
                  : "Menunggu Extension"
                : data?.session.hasSession
                  ? "Playwright Session"
                  : isLoading
                    ? "Memeriksa..."
                    : "Belum Ada Data"}
            </p>
            <p className="mt-1 text-xs text-muted-foreground tabular-nums">
              Terbit: {data?.uploadStats?.totalPublishedCount ?? 0} (Ext:{" "}
              {data?.uploadStats?.extensionPublishedCount ?? 0} &bull; PW:{" "}
              {data?.uploadStats?.playwrightOrOtherCount ?? 0})
            </p>
          </div>
        </section>

        {/* Browser Extension Setup & Token */}
        <section className="rounded-xl border border-border bg-card p-4">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <Puzzle className="h-4 w-4 text-[#005B96]" strokeWidth={1.5} aria-hidden="true" />
                <h3 className="text-sm font-semibold text-foreground">
                  Sinkronisasi via Browser Extension (Chrome / Edge)
                </h3>
              </div>
              <ol className="list-decimal space-y-0.5 pl-4 text-xs text-muted-foreground">
                <li>
                  Buka <code className="font-mono text-foreground">chrome://extensions</code> → aktifkan{" "}
                  <strong>Developer mode</strong> → klik <strong>Load unpacked</strong> → pilih folder{" "}
                  <code className="font-mono text-foreground">extension/</code>.
                </li>
                <li>
                  Login manual ke{" "}
                  <code className="font-mono text-foreground">https://web-be.apps.bps.go.id/berita</code>{" "}
                  di browser Anda.
                </li>
                <li>
                  Buka popup extension <strong>BPS Sitaro Sync Helper</strong>, tempel{" "}
                  <strong>Extension Token</strong> di samping, lalu klik{" "}
                  <strong>Ambil &amp; Kirim 3 Berita Terakhir</strong>.
                </li>
              </ol>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="flex items-center gap-1.5 rounded-lg border border-input bg-background px-3 py-1.5">
                <span className="text-[11px] font-medium text-muted-foreground">
                  Token:
                </span>
                <code className="font-mono text-xs text-foreground">
                  {extensionToken
                    ? showToken
                      ? extensionToken
                      : `${extensionToken.slice(0, 6)}••••••••${extensionToken.slice(-4)}`
                    : "Memuat..."}
                </code>
                <button
                  type="button"
                  onClick={() => setShowToken((prev) => !prev)}
                  aria-label={showToken ? "Sembunyikan token" : "Tampilkan token"}
                  className="ml-1 text-muted-foreground hover:text-foreground"
                >
                  {showToken ? (
                    <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleCopyToken()}
                disabled={!extensionToken}
                className="gap-1.5"
              >
                {copiedToken ? (
                  <Check className="h-3.5 w-3.5 text-status-success" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{copiedToken ? "Tersalin" : "Salin Token"}</span>
              </Button>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleRegenerateToken()}
                disabled={isRegeneratingToken}
              >
                {isRegeneratingToken ? "Membuat..." : "Buat Token Baru"}
              </Button>
            </div>
          </div>
        </section>

        {/* Status / Error Notice */}
        {(errorMessage || sessionNotice || (data && !data.ok)) && (
          <div
            className={
              errorMessage || data?.needsLogin || (data && !data.ok)
                ? "flex items-start gap-2.5 rounded-xl border border-status-danger-border bg-status-danger-bg px-4 py-3 text-xs text-status-danger"
                : "flex items-start gap-2.5 rounded-xl border border-status-success-border bg-status-success-bg px-4 py-3 text-xs text-status-success"
            }
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
            <span>{errorMessage || sessionNotice || data?.message}</span>
          </div>
        )}

        {/* Table of 3 Latest Berita */}
        <section className="overflow-hidden rounded-xl border border-border bg-card">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <h3 className="text-sm font-semibold text-foreground">
              3 Berita Terakhir di Tabel Web BPS
            </h3>
            <span className="text-xs text-muted-foreground tabular-nums">
              {data?.items.length ?? 0} data ditampilkan
            </span>
          </div>

          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-16">No</TableHead>
                <TableHead className="w-44">Jenis Kegiatan</TableHead>
                <TableHead>Judul (Indonesia)</TableHead>
                <TableHead className="w-36">Tanggal</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={4} className="py-8 text-center text-xs text-muted-foreground">
                    Mengambil data dari Web BPS...
                  </TableCell>
                </TableRow>
              ) : !data || data.items.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="py-8 text-center text-xs text-muted-foreground">
                    {data?.needsLogin
                      ? "Belum ada data. Gunakan Browser Extension BPS Sitaro Sync Helper pada tab web-be.apps.bps.go.id/berita yang sudah login, lalu klik Muat Ulang Data."
                      : "Belum ada data berita yang dapat ditampilkan."}
                  </TableCell>
                </TableRow>
              ) : (
                data.items.map((row, idx) => (
                  <TableRow key={`${row.no}-${idx}`}>
                    <TableCell className="font-mono text-xs tabular-nums">
                      {row.no}
                    </TableCell>
                    <TableCell className="text-xs font-medium">
                      {row.jenisKegiatan}
                    </TableCell>
                    <TableCell className="text-sm font-medium text-foreground">
                      {row.judul}
                    </TableCell>
                    <TableCell className="font-mono text-xs tabular-nums">
                      {row.tanggal}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </section>

        {/* Candidates After Cutoff Date */}
        <section className="overflow-hidden rounded-xl border border-border bg-card">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <div>
              <h3 className="text-sm font-semibold text-foreground">
                Konten Siap Upload (Setelah Tanggal {data?.latestDate ?? "-"})
              </h3>
              <p className="text-xs text-muted-foreground">
                Daftar konten lokal yang lebih baru dari berita terakhir Web BPS dan siap diisi oleh Browser Extension di halaman{" "}
                <code className="font-mono text-foreground">/berita/create</code>.
              </p>
            </div>
            <span className="rounded-full border border-border bg-muted/50 px-2.5 py-0.5 text-xs font-medium text-muted-foreground tabular-nums">
              {data?.candidatesAfterCutoff?.length ?? 0} konten
            </span>
          </div>

          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-32">Tanggal</TableHead>
                <TableHead className="w-40">Kategori</TableHead>
                <TableHead>Judul Konten</TableHead>
                <TableHead className="w-36">Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {!data?.candidatesAfterCutoff || data.candidatesAfterCutoff.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="py-6 text-center text-xs text-muted-foreground">
                    {data?.latestDate
                      ? `Tidak ada konten baru setelah tanggal ${data.latestDate}.`
                      : "Sinkronkan 3 berita terakhir terlebih dahulu untuk menentukan batas tanggal."}
                  </TableCell>
                </TableRow>
              ) : (
                data.candidatesAfterCutoff.map((cand) => (
                  <TableRow key={cand.jobId}>
                    <TableCell className="font-mono text-xs tabular-nums">
                      {cand.newsDate}
                    </TableCell>
                    <TableCell className="text-xs font-medium">
                      {cand.category}
                    </TableCell>
                    <TableCell className="text-sm font-medium text-foreground">
                      {cand.title}
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {cand.uploadStatus}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </section>
      </div>
    </AppShell>
  );
}
