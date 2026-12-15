"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Globe,
  Images,
  Lock,
  PlugZap,
  Save,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ApiResponse } from "@/lib/pipeline-types";
import { cn } from "@/lib/utils";

interface SettingsFormValues {
  ig_target_username: string;
  ig_fetch_limit: number;
  ig_video_handling: "THUMBNAIL_ONLY" | "SKIP";
  jpg_max_size_kb: number;
  publish_mode: "SEMI_AUTO" | "FULL_AUTO";
  auto_clean_hashtags: boolean;
  bps_default_category: "Siaran Pers" | "Sensus dan Survey" | "Statistik Lain";
  bps_upload_adapter: "PLAYWRIGHT" | "API";
  bps_admin_url: string;
  bps_username: string;
  bps_api_endpoint: string;
  scheduler_enabled: boolean;
  scheduler_cron: string;
}

interface SecretFlags {
  hasBpsPassword: boolean;
  hasBpsApiToken: boolean;
  hasIgSessionCookie: boolean;
  hasGeminiApiKey?: boolean;
  hasOpenAiApiKey?: boolean;
}

interface SettingsGetPayload {
  settings: SettingsFormValues;
  secrets: SecretFlags;
  scheduler: {
    active: boolean;
    cronExpression: string | null;
  };
}

interface TestConnectionPayload {
  adapter: string;
  ok: boolean;
  message: string;
}

const DEFAULT_FORM: SettingsFormValues = {
  ig_target_username: "bps_sitaro",
  ig_fetch_limit: 10,
  ig_video_handling: "THUMBNAIL_ONLY",
  jpg_max_size_kb: 149,
  publish_mode: "SEMI_AUTO",
  auto_clean_hashtags: true,
  bps_default_category: "Statistik Lain",
  bps_upload_adapter: "PLAYWRIGHT",
  bps_admin_url: "",
  bps_username: "",
  bps_api_endpoint: "",
  scheduler_enabled: false,
  scheduler_cron: "0 */6 * * *",
};

const SELECT_CLASS =
  "flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export default function SettingsPage() {
  const router = useRouter();
  const [form, setForm] = useState<SettingsFormValues>(DEFAULT_FORM);
  const [secrets, setSecrets] = useState<SecretFlags>({
    hasBpsPassword: false,
    hasBpsApiToken: false,
    hasIgSessionCookie: false,
  });

  // Separate empty inputs for sensitive credentials so decrypted values are never fetched/displayed
  const [bpsPasswordInput, setBpsPasswordInput] = useState("");
  const [bpsApiTokenInput, setBpsApiTokenInput] = useState("");
  const [igSessionCookieInput, setIgSessionCookieInput] = useState("");
  const [geminiApiKeyInput, setGeminiApiKeyInput] = useState("");
  const [openaiApiKeyInput, setOpenaiApiKeyInput] = useState("");

  const [isLoading, setIsLoading] = useState(true);
  const [isForbidden, setIsForbidden] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isTestingConnection, setIsTestingConnection] = useState(false);
  const [hasBpsSession, setHasBpsSession] = useState(false);
  const [isResettingSession, setIsResettingSession] = useState(false);
  const [isTestingIgSession, setIsTestingIgSession] = useState(false);
  const [isCleaningStorage, setIsCleaningStorage] = useState(false);
  const [notice, setNotice] = useState<{
    tone: "success" | "error";
    message: string;
  } | null>(null);
  const [connectionResult, setConnectionResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function run() {
      try {
        const response = await fetch("/api/settings", { cache: "no-store" });
        if (cancelled) return;

        if (response.status === 401) {
          router.replace("/login");
          return;
        }

        if (response.status === 403) {
          setIsForbidden(true);
          return;
        }

        const payload = (await response
          .json()
          .catch(() => null)) as ApiResponse<SettingsGetPayload> | null;

        if (cancelled) return;

        if (!response.ok || !payload?.success) {
          setNotice({
            tone: "error",
            message:
              payload && !payload.success
                ? payload.error.message
                : "Gagal memuat pengaturan sistem.",
          });
          return;
        }

        setForm(payload.data.settings);
        setSecrets(payload.data.secrets);

        const sessionRes = await fetch("/api/settings/bps-session", {
          cache: "no-store",
        }).catch(() => null);
        if (!cancelled && sessionRes?.ok) {
          const sessionJson = (await sessionRes.json().catch(() => null)) as
            | ApiResponse<{ hasSession: boolean; updatedAt: string | null }>
            | null;
          if (sessionJson?.success) {
            setHasBpsSession(sessionJson.data.hasSession);
          }
        }
      } catch {
        if (!cancelled) {
          setNotice({
            tone: "error",
            message: "Tidak dapat terhubung ke server saat memuat pengaturan.",
          });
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
  }, [router]);

  async function handleSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSaving(true);
    setNotice(null);

    try {
      const response = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          ...(bpsPasswordInput.trim()
            ? { bps_password: bpsPasswordInput.trim() }
            : {}),
          ...(bpsApiTokenInput.trim()
            ? { bps_api_token: bpsApiTokenInput.trim() }
            : {}),
          ...(igSessionCookieInput.trim()
            ? { ig_session_cookie: igSessionCookieInput.trim() }
            : {}),
          ...(geminiApiKeyInput.trim()
            ? { gemini_api_key: geminiApiKeyInput.trim() }
            : {}),
          ...(openaiApiKeyInput.trim()
            ? { openai_api_key: openaiApiKeyInput.trim() }
            : {}),
        }),
      });

      if (response.status === 401) {
        router.replace("/login");
        return;
      }

      const payload = (await response
        .json()
        .catch(() => null)) as ApiResponse<SettingsGetPayload> | null;

      if (!response.ok || !payload?.success) {
        setNotice({
          tone: "error",
          message:
            payload && !payload.success
              ? payload.error.message
              : "Gagal menyimpan pengaturan.",
        });
        return;
      }

      setForm(payload.data.settings);
      setSecrets(payload.data.secrets);
      setBpsPasswordInput("");
      setBpsApiTokenInput("");
      setIgSessionCookieInput("");
      setNotice({
        tone: "success",
        message:
          "Pengaturan berhasil disimpan. Kredensial sensitif dienkripsi dengan AES-256-GCM.",
      });
    } catch {
      setNotice({
        tone: "error",
        message: "Terjadi kesalahan jaringan saat menyimpan pengaturan.",
      });
    } finally {
      setIsSaving(false);
    }
  }

  async function handleTestConnection() {
    setIsTestingConnection(true);
    setConnectionResult(null);

    try {
      const response = await fetch("/api/settings/test-connection", {
        method: "POST",
      });

      if (response.status === 401) {
        router.replace("/login");
        return;
      }

      const payload = (await response
        .json()
        .catch(() => null)) as ApiResponse<TestConnectionPayload> | null;

      if (!response.ok || !payload?.success) {
        setConnectionResult({
          ok: false,
          message:
            payload && !payload.success
              ? payload.error.message
              : "Pengujian koneksi Web BPS gagal.",
        });
        return;
      }

      setConnectionResult({
        ok: payload.data.ok,
        message: payload.data.message,
      });
    } catch {
      setConnectionResult({
        ok: false,
        message: "Tidak dapat menghubungi endpoint pengujian koneksi.",
      });
    } finally {
      setIsTestingConnection(false);
    }
  }

  return (
    <AppShell title="Pengaturan">
      {isForbidden ? (
        <div className="rounded-xl border border-status-danger-border bg-status-danger-bg p-6 text-sm text-status-danger">
          <div className="flex items-start gap-3">
            <Lock className="mt-0.5 h-5 w-5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-semibold">Akses Ditolak (Khusus Admin)</p>
              <p>
                Halaman pengaturan dan kredensial Web BPS hanya dapat diakses oleh
                pengguna dengan role <span className="font-mono font-semibold">ADMIN</span>.
              </p>
            </div>
          </div>
        </div>
      ) : (
      <form onSubmit={handleSave} className="space-y-6">
        {notice && (
          <div
            className={cn(
              "flex items-start gap-2 rounded-xl border p-4 text-sm",
              notice.tone === "success"
                ? "border-status-success-border bg-status-success-bg text-status-success"
                : "border-status-danger-border bg-status-danger-bg text-status-danger"
            )}
          >
            {notice.tone === "success" ? (
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0"
                strokeWidth={1.5}
                aria-hidden="true"
              />
            ) : (
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0"
                strokeWidth={1.5}
                aria-hidden="true"
              />
            )}
            <span>{notice.message}</span>
          </div>
        )}

        {/* Section 1: Instagram */}
        <section className="space-y-4 rounded-xl border border-border bg-card p-6">
          <div className="flex items-center gap-2 border-b border-border pb-4">
            <Images
              className="h-4 w-4 text-primary"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <div>
              <h2 className="text-base font-medium text-foreground">
                Akun &amp; Fetch Instagram
              </h2>
              <p className="text-xs text-muted-foreground">
                Konfigurasi sumber akun Instagram dan batas ukuran berkas .jpg Stage 1.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="ig_target_username"
                className="text-sm font-medium text-foreground"
              >
                Username target Instagram
              </label>
              <Input
                id="ig_target_username"
                value={form.ig_target_username}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    ig_target_username: e.target.value,
                  }))
                }
                disabled={isLoading}
                placeholder="bps_sitaro"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="ig_fetch_limit"
                className="text-sm font-medium text-foreground"
              >
                Batas post per sinkronisasi
              </label>
              <Input
                id="ig_fetch_limit"
                type="number"
                min={1}
                max={50}
                value={form.ig_fetch_limit}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    ig_fetch_limit: Number(e.target.value) || 10,
                  }))
                }
                disabled={isLoading}
                className="tabular-nums"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="ig_video_handling"
                className="text-sm font-medium text-foreground"
              >
                Penanganan konten video / Reels
              </label>
              <select
                id="ig_video_handling"
                value={form.ig_video_handling}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    ig_video_handling:
                      e.target.value === "SKIP" ? "SKIP" : "THUMBNAIL_ONLY",
                  }))
                }
                disabled={isLoading}
                className={SELECT_CLASS}
              >
                <option value="THUMBNAIL_ONLY">
                  Ambil thumbnail sebagai .jpg
                </option>
                <option value="SKIP">Lewati postingan video</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="jpg_max_size_kb"
                className="text-sm font-medium text-foreground"
              >
                Ukuran maksimal .jpg (KB)
              </label>
              <Input
                id="jpg_max_size_kb"
                type="number"
                min={50}
                max={10240}
                value={form.jpg_max_size_kb}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    jpg_max_size_kb: Number(e.target.value) || 149,
                  }))
                }
                disabled={isLoading}
                className="tabular-nums"
              />
            </div>

            <div className="space-y-1.5 md:col-span-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="ig_session_cookie"
                  className="text-sm font-medium text-foreground"
                >
                  Session cookie Instagram (opsional)
                </label>
                {secrets.hasIgSessionCookie && (
                  <span className="inline-flex items-center gap-1 rounded border border-status-success-border bg-status-success-bg px-2 py-0.5 text-xs text-status-success">
                    <Lock className="h-3 w-3" strokeWidth={1.5} aria-hidden="true" />
                    <span>Tersimpan terenkripsi</span>
                  </span>
                )}
              </div>
              <Input
                id="ig_session_cookie"
                type="password"
                value={igSessionCookieInput}
                onChange={(e) => setIgSessionCookieInput(e.target.value)}
                disabled={isLoading}
                placeholder={
                  secrets.hasIgSessionCookie
                    ? "Kosongkan jika tidak ingin mengubah cookie tersimpan"
                    : "Masukkan session cookie Instagram jika diperlukan"
                }
              />
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isLoading || isTestingIgSession}
                  onClick={async () => {
                    setIsTestingIgSession(true);
                    setNotice(null);
                    try {
                      const res = await fetch("/api/settings/test-ig-session", {
                        method: "POST",
                      });
                      const json = (await res.json().catch(() => null)) as
                        | ApiResponse<{ ok: boolean; message: string }>
                        | null;
                      if (!res.ok || !json?.success) {
                        setNotice({
                          tone: "error",
                          message:
                            json && !json.success
                              ? json.error.message
                              : "Gagal menguji sesi Instagram.",
                        });
                      } else {
                        setNotice({
                          tone: json.data.ok ? "success" : "error",
                          message: json.data.message,
                        });
                      }
                    } finally {
                      setIsTestingIgSession(false);
                    }
                  }}
                >
                  {isTestingIgSession ? "Menguji Sesi IG..." : "Tes Sesi IG"}
                </Button>
                <span className="text-xs text-muted-foreground">
                  Memverifikasi apakah cookie tersimpan mampu memuat &gt;12 post Instagram.
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Section 2: Web BPS */}
        <section className="space-y-4 rounded-xl border border-border bg-card p-6">
          <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <Globe
                className="h-4 w-4 text-primary"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <div>
                <h2 className="text-base font-medium text-foreground">
                  Mode &amp; Adapter Web BPS
                </h2>
                <p className="text-xs text-muted-foreground">
                  Atur mode kurasi berita serta kredensial unggah Web BPS (disimpan terenkripsi).
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
              {hasBpsSession && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={async () => {
                    setIsResettingSession(true);
                    try {
                      const res = await fetch("/api/settings/bps-session", {
                        method: "DELETE",
                      });
                      if (res.ok) {
                        setHasBpsSession(false);
                        setConnectionResult({
                          ok: true,
                          message:
                            "Session Web BPS tersimpan telah dihapus. Login ulang akan dilakukan pada upload berikutnya.",
                        });
                      }
                    } finally {
                      setIsResettingSession(false);
                    }
                  }}
                  disabled={isLoading || isResettingSession}
                  className="text-xs"
                >
                  {isResettingSession ? "Menghapus..." : "Reset Session"}
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                onClick={async () => {
                  await handleTestConnection();
                  const sessionRes = await fetch("/api/settings/bps-session", {
                    cache: "no-store",
                  }).catch(() => null);
                  if (sessionRes?.ok) {
                    const sessionJson = (await sessionRes
                      .json()
                      .catch(() => null)) as
                      | ApiResponse<{ hasSession: boolean; updatedAt: string | null }>
                      | null;
                    if (sessionJson?.success) {
                      setHasBpsSession(sessionJson.data.hasSession);
                    }
                  }
                }}
                disabled={isLoading || isTestingConnection}
                className="gap-1.5"
              >
                <PlugZap
                  className="h-4 w-4"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <span>
                  {isTestingConnection
                    ? "Menguji koneksi..."
                    : "Test & Simpan Session BPS"}
                </span>
              </Button>
            </div>
          </div>

          {connectionResult && (
            <div
              className={cn(
                "flex items-start gap-2 rounded-lg border p-3 text-sm",
                connectionResult.ok
                  ? "border-status-success-border bg-status-success-bg text-status-success"
                  : "border-status-danger-border bg-status-danger-bg text-status-danger"
              )}
            >
              {connectionResult.ok ? (
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 shrink-0"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
              ) : (
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
              )}
              <span>{connectionResult.message}</span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="publish_mode"
                className="text-sm font-medium text-foreground"
              >
                Mode publikasi
              </label>
              <select
                id="publish_mode"
                value={form.publish_mode}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    publish_mode:
                      e.target.value === "FULL_AUTO"
                        ? "FULL_AUTO"
                        : "SEMI_AUTO",
                  }))
                }
                disabled={isLoading}
                className={SELECT_CLASS}
              >
                <option value="SEMI_AUTO">
                  Semi-otomatis (kurasi operator sebelum unggah)
                </option>
                <option value="FULL_AUTO">
                  Otomatis penuh (langsung antre setelah fetch)
                </option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="bps_default_category"
                className="text-sm font-medium text-foreground"
              >
                Kategori default berita BPS
              </label>
              <select
                id="bps_default_category"
                value={form.bps_default_category}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    bps_default_category: e.target
                      .value as SettingsFormValues["bps_default_category"],
                  }))
                }
                disabled={isLoading}
                className={SELECT_CLASS}
              >
                <option value="Siaran Pers">Siaran Pers</option>
                <option value="Sensus dan Survey">Sensus dan Survey</option>
                <option value="Statistik Lain">Statistik Lain</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="bps_upload_adapter"
                className="text-sm font-medium text-foreground"
              >
                Adapter unggah Web BPS
              </label>
              <select
                id="bps_upload_adapter"
                value={form.bps_upload_adapter}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    bps_upload_adapter:
                      e.target.value === "API" ? "API" : "PLAYWRIGHT",
                  }))
                }
                disabled={isLoading}
                className={SELECT_CLASS}
              >
                <option value="PLAYWRIGHT">
                  Playwright (Otomasi browser admin CMS)
                </option>
                <option value="API">REST API Web BPS</option>
              </select>
            </div>

            <div className="flex items-center gap-3 pt-6">
              <input
                id="auto_clean_hashtags"
                type="checkbox"
                checked={form.auto_clean_hashtags}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    auto_clean_hashtags: e.target.checked,
                  }))
                }
                disabled={isLoading}
                className="h-4 w-4 rounded border-border accent-primary"
              />
              <label
                htmlFor="auto_clean_hashtags"
                className="text-sm text-foreground"
              >
                Bersihkan hashtag Instagram secara otomatis pada isi berita
              </label>
            </div>

            <div className="space-y-1.5 md:col-span-2">
              <label
                htmlFor="bps_admin_url"
                className="text-sm font-medium text-foreground"
              >
                URL halaman admin Web BPS (Playwright)
              </label>
              <Input
                id="bps_admin_url"
                type="url"
                value={form.bps_admin_url}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    bps_admin_url: e.target.value,
                  }))
                }
                disabled={isLoading}
                placeholder="https://sitarokab.bps.go.id/backend"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="bps_username"
                className="text-sm font-medium text-foreground"
              >
                Username admin Web BPS
              </label>
              <Input
                id="bps_username"
                value={form.bps_username}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    bps_username: e.target.value,
                  }))
                }
                disabled={isLoading}
                placeholder="operator_bps"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="bps_password"
                  className="text-sm font-medium text-foreground"
                >
                  Password admin Web BPS
                </label>
                {secrets.hasBpsPassword && (
                  <span className="inline-flex items-center gap-1 rounded border border-status-success-border bg-status-success-bg px-2 py-0.5 text-xs text-status-success">
                    <Lock className="h-3 w-3" strokeWidth={1.5} aria-hidden="true" />
                    <span>Tersimpan terenkripsi</span>
                  </span>
                )}
              </div>
              <Input
                id="bps_password"
                type="password"
                value={bpsPasswordInput}
                onChange={(e) => setBpsPasswordInput(e.target.value)}
                disabled={isLoading}
                placeholder={
                  secrets.hasBpsPassword
                    ? "Kosongkan jika tidak ingin mengubah password"
                    : "Masukkan password admin Web BPS"
                }
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="bps_api_endpoint"
                className="text-sm font-medium text-foreground"
              >
                Endpoint REST API Web BPS
              </label>
              <Input
                id="bps_api_endpoint"
                type="url"
                value={form.bps_api_endpoint}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    bps_api_endpoint: e.target.value,
                  }))
                }
                disabled={isLoading}
                placeholder="https://sitarokab.bps.go.id/api/news"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="bps_api_token"
                  className="text-sm font-medium text-foreground"
                >
                  Bearer token API Web BPS
                </label>
                {secrets.hasBpsApiToken && (
                  <span className="inline-flex items-center gap-1 rounded border border-status-success-border bg-status-success-bg px-2 py-0.5 text-xs text-status-success">
                    <Lock className="h-3 w-3" strokeWidth={1.5} aria-hidden="true" />
                    <span>Tersimpan terenkripsi</span>
                  </span>
                )}
              </div>
              <Input
                id="bps_api_token"
                type="password"
                value={bpsApiTokenInput}
                onChange={(e) => setBpsApiTokenInput(e.target.value)}
                disabled={isLoading}
                placeholder={
                  secrets.hasBpsApiToken
                    ? "Kosongkan jika tidak ingin mengubah token"
                    : "Masukkan token API Web BPS"
                }
              />
            </div>
          </div>
        </section>

        {/* Section 3: Scheduler */}
        <section className="space-y-4 rounded-xl border border-border bg-card p-6">
          <div className="flex items-center gap-2 border-b border-border pb-4">
            <Clock
              className="h-4 w-4 text-primary"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <div>
              <h2 className="text-base font-medium text-foreground">
                Penjadwalan Otomatis
              </h2>
              <p className="text-xs text-muted-foreground">
                Jalankan sinkronisasi Instagram dan antrean otomatis sesuai jadwal cron tanpa restart server.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="flex items-center gap-3 pt-2">
              <input
                id="scheduler_enabled"
                type="checkbox"
                checked={form.scheduler_enabled}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    scheduler_enabled: e.target.checked,
                  }))
                }
                disabled={isLoading}
                className="h-4 w-4 rounded border-border accent-primary"
              />
              <label
                htmlFor="scheduler_enabled"
                className="text-sm font-medium text-foreground"
              >
                Aktifkan penjadwalan otomatis (cron)
              </label>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="scheduler_cron"
                className="text-sm font-medium text-foreground"
              >
                Ekspresi cron
              </label>
              <Input
                id="scheduler_cron"
                value={form.scheduler_cron}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    scheduler_cron: e.target.value,
                  }))
                }
                disabled={isLoading}
                placeholder="0 */6 * * *"
                className="font-mono tabular-nums"
              />
              <p className="text-xs text-muted-foreground">
                Contoh: <span className="font-mono">0 */6 * * *</span> (setiap 6 jam) atau{" "}
                <span className="font-mono">0 8,16 * * *</span> (pukul 08:00 dan 16:00).
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
              <div className="w-full space-y-3">
                <div>
                  <p className="text-sm font-medium text-foreground">
                    Kunci API Terjemahan Otomatis (ID &rarr; EN)
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Opsional namun disarankan bila layanan terjemahan gratis terkena limit (HTTP 429). Tersimpan terenkripsi AES-256-GCM.
                  </p>
                </div>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="gemini_api_key" className="text-xs font-medium text-foreground">
                        Gemini API Key
                      </label>
                      {secrets.hasGeminiApiKey && (
                        <span className="inline-flex items-center gap-1 rounded border border-status-success-border bg-status-success-bg px-2 py-0.5 text-[11px] text-status-success">
                          <Lock className="h-3 w-3" strokeWidth={1.5} aria-hidden="true" />
                          <span>Tersimpan</span>
                        </span>
                      )}
                    </div>
                    <Input
                      id="gemini_api_key"
                      type="password"
                      value={geminiApiKeyInput}
                      onChange={(e) => setGeminiApiKeyInput(e.target.value)}
                      disabled={isLoading}
                      placeholder={
                        secrets.hasGeminiApiKey
                          ? "Kosongkan jika tidak ingin mengubah"
                          : "AIza..."
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="openai_api_key" className="text-xs font-medium text-foreground">
                        OpenAI API Key
                      </label>
                      {secrets.hasOpenAiApiKey && (
                        <span className="inline-flex items-center gap-1 rounded border border-status-success-border bg-status-success-bg px-2 py-0.5 text-[11px] text-status-success">
                          <Lock className="h-3 w-3" strokeWidth={1.5} aria-hidden="true" />
                          <span>Tersimpan</span>
                        </span>
                      )}
                    </div>
                    <Input
                      id="openai_api_key"
                      type="password"
                      value={openaiApiKeyInput}
                      onChange={(e) => setOpenaiApiKeyInput(e.target.value)}
                      disabled={isLoading}
                      placeholder={
                        secrets.hasOpenAiApiKey
                          ? "Kosongkan jika tidak ingin mengubah"
                          : "sk-..."
                      }
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
              <div>
                <p className="text-sm font-medium text-foreground">
                  Retensi &amp; Pembersihan Storage
                </p>
                <p className="text-xs text-muted-foreground">
                  Hapus file di <code className="font-mono">storage/error-screenshots/</code> yang lebih lama dari 30 hari.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isLoading || isCleaningStorage}
                onClick={async () => {
                  setIsCleaningStorage(true);
                  setNotice(null);
                  try {
                    const res = await fetch("/api/settings/cleanup-storage", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ maxAgeDays: 30 }),
                    });
                    const json = (await res.json().catch(() => null)) as
                      | ApiResponse<{ message: string }>
                      | null;
                    if (!res.ok || !json?.success) {
                      setNotice({
                        tone: "error",
                        message:
                          json && !json.success
                            ? json.error.message
                            : "Gagal membersihkan storage.",
                      });
                    } else {
                      setNotice({
                        tone: "success",
                        message: json.data.message,
                      });
                    }
                  } finally {
                    setIsCleaningStorage(false);
                  }
                }}
              >
                {isCleaningStorage
                  ? "Membersihkan..."
                  : "Bersihkan Screenshot Error Lama"}
              </Button>
            </div>
          </div>
        </section>

        {/* Save action bar */}
        <div className="flex items-center justify-end gap-3">
          <Button
            type="submit"
            disabled={isLoading || isSaving}
            className="gap-1.5 bg-[#005B96] text-white hover:bg-[#004a7a]"
          >
            <Save className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            <span>{isSaving ? "Menyimpan..." : "Simpan pengaturan"}</span>
          </Button>
        </div>
      </form>
      )}
    </AppShell>
  );
}
