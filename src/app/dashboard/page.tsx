import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import {
  PipelineStatusBadge,
  type PipelineStatus,
} from "@/components/shared/PipelineStatusBadge";
import { StatCard } from "@/components/shared/StatCard";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

interface RecentActivityItem {
  id: string;
  title: string;
  shortcode: string;
  stage: string;
  status: PipelineStatus;
  timestamp: string;
}

const RECENT_ACTIVITIES: RecentActivityItem[] = [
  {
    id: "act-1",
    title: "Rilis Indeks Harga Konsumen (IHK) Kepulauan Sitaro November 2026",
    shortcode: "DCx8K2pS9mA",
    stage: "Publikasi Web BPS",
    status: "PUBLISHED",
    timestamp: "03 Des 2026, 09:42",
  },
  {
    id: "act-2",
    title: "Infografis Perkembangan Nilai Tukar Petani Triwulan IV",
    shortcode: "DCv4M9rL2qB",
    stage: "Antrean Web BPS",
    status: "QUEUED_FOR_UPLOAD",
    timestamp: "03 Des 2026, 09:15",
  },
  {
    id: "act-3",
    title: "Sosialisasi Sensus Ekonomi 2026 Kecamatan Siau Barat",
    shortcode: "DCs7N1tW5xC",
    stage: "Kurasi Konten",
    status: "READY_FOR_REVIEW",
    timestamp: "03 Des 2026, 08:50",
  },
  {
    id: "act-4",
    title: "Data Kunjungan Wisatawan Bahari Sitaro Oktober 2026",
    shortcode: "DCp2J6vY8zD",
    stage: "Unduh Instagram",
    status: "DOWNLOADED",
    timestamp: "02 Des 2026, 16:20",
  },
  {
    id: "act-5",
    title: "Pembaruan Direktori Perusahaan Industri Pengolahan",
    shortcode: "DCm9H3kP4nE",
    stage: "Publikasi Web BPS",
    status: "FAILED_UPLOAD",
    timestamp: "02 Des 2026, 14:05",
  },
];

export default function DashboardPage() {
  return (
    <AppShell title="Dashboard" pipelineStatus="ready">
      <div className="space-y-6">
        <section aria-label="Ringkasan statistik pipeline">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Total post Instagram"
              value={48}
              context="Akun @bps_sitaro"
            />
            <StatCard
              label="File .jpg siap"
              value={62}
              context="Tervalidasi dari 48 post"
            />
            <StatCard
              label="Antrean Web BPS"
              value={4}
              context="Menunggu persetujuan"
            />
            <StatCard
              label="Tayang Web BPS"
              value={44}
              context="30 hari terakhir"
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
                Lima pembaruan terakhir dari sinkronisasi Instagram dan antrean publikasi Web BPS.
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
                className="inline-flex items-center gap-1 text-xs font-medium text-primary transition-colors duration-150 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md px-1 py-0.5"
              >
                <span>Lihat semua log</span>
              </Link>
            </div>
          </div>

          <div className="px-2 py-1 sm:px-3">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="px-3 text-xs font-medium text-text-secondary">
                    Konten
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
                {RECENT_ACTIVITIES.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell className="max-w-[360px] px-3 py-3 whitespace-normal">
                      <div className="font-medium text-foreground">
                        {item.title}
                      </div>
                      <div className="mt-0.5 font-mono text-xs text-muted-foreground">
                        {item.shortcode}
                      </div>
                    </TableCell>
                    <TableCell className="px-3 py-3 text-sm text-text-secondary">
                      {item.stage}
                    </TableCell>
                    <TableCell className="px-3 py-3">
                      <PipelineStatusBadge status={item.status} />
                    </TableCell>
                    <TableCell className="px-3 py-3 text-right font-mono text-xs tabular-nums text-muted-foreground">
                      {item.timestamp}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
