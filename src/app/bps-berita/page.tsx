"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  ExternalLink,
  KeyRound,
  Newspaper,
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

interface BpsBeritaCheckPayload {
  ok: boolean;
  needsLogin: boolean;
  sourceUrl: string;
  checkedAt: string;
  latestDate: string | null;
  items: BpsBeritaRow[];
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

  const checkLatestBerita = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(null);

    try {
      const response = await fetch("/api/bps-berita/latest", {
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
  }, [router]);

  useEffect(() => {
    void checkLatestBerita();
  }, [checkLatestBerita]);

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
      await checkLatestBerita();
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
              untuk mengecek tanggal berita terakhir yang sudah terbit.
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
                  ? "Menunggu Login di Browser..."
                  : "Login Web BPS (Simpan Sesi)"}
              </span>
            </Button>

            <Button
              type="button"
              onClick={() => void checkLatestBerita()}
              disabled={isLoading || isOpeningSession}
              className="gap-2 bg-[#005B96] text-white hover:bg-[#004a7a]"
            >
              <RefreshCw
                className={isLoading ? "h-4 w-4 animate-spin" : "h-4 w-4"}
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <span>{isLoading ? "Memeriksa..." : "Cek 3 Berita Terakhir"}</span>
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
              <span>Status Sesi Web BPS</span>
            </div>
            <p className="mt-2 text-xl font-semibold text-foreground">
              {data?.session.hasSession
                ? data.needsLogin
                  ? "Sesi Kedaluwarsa"
                  : "Tersimpan"
                : isLoading
                  ? "Memeriksa..."
                  : "Belum Ada Sesi"}
            </p>
            <p className="mt-1 text-xs text-muted-foreground tabular-nums">
              {data?.checkedAt
                ? `Dicek: ${formatIndoDate(data.checkedAt)}`
                : "Menunggu pengecekan"}
            </p>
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
                      ? "Belum ada data karena sesi Web BPS belum login. Klik 'Login Web BPS (Simpan Sesi)' untuk login sekali."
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
      </div>
    </AppShell>
  );
}
