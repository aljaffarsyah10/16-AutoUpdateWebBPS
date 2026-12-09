import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";
import { getSetting } from "@/lib/services/settings.service";
import { resolveStoragePath } from "@/lib/storage";

const BPS_STORAGE_STATE_REL = "sessions/bps-storage-state.json";
const DEFAULT_BPS_BERITA_URL = "https://web-be.apps.bps.go.id/berita";

export interface BpsBeritaRow {
  no: string;
  jenisKegiatan: string;
  judul: string;
  tanggal: string;
}

export interface BpsBeritaCheckResult {
  ok: boolean;
  needsLogin: boolean;
  sourceUrl: string;
  checkedAt: string;
  latestDate: string | null;
  items: BpsBeritaRow[];
  message: string;
}

function stripHtmlTags(raw: string): string {
  return raw
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function isPlaceholderRow(cells: string[]): boolean {
  if (cells.length < 4) return true;
  const joined = cells.join(" ").toLowerCase();
  return (
    joined.includes("no data available") ||
    joined.includes("no matching records") ||
    joined.includes("tidak ada data") ||
    joined.includes("loading")
  );
}

export function normalizeBpsBeritaTableRows(
  rawRows: Array<{ cells: string[] }>,
  limit = 3
): BpsBeritaRow[] {
  const results: BpsBeritaRow[] = [];

  for (const row of rawRows) {
    const cleaned = row.cells.map((cell) => stripHtmlTags(cell));
    if (isPlaceholderRow(cleaned)) continue;

    const no = cleaned[0] || String(results.length + 1);
    const jenisKegiatan = cleaned[1] || "-";
    const judul = cleaned[2] || "-";
    const tanggal = cleaned[3] || "-";

    results.push({
      no,
      jenisKegiatan,
      judul,
      tanggal,
    });

    if (results.length >= limit) break;
  }

  return results;
}

export function parseBpsBeritaAjaxRows(
  payload: unknown,
  limit = 3
): BpsBeritaRow[] {
  if (!payload || typeof payload !== "object") return [];
  const data = (payload as { data?: unknown }).data;
  if (!Array.isArray(data)) return [];

  const rows: Array<{ cells: string[] }> = [];
  for (const entry of data) {
    if (Array.isArray(entry)) {
      rows.push({
        cells: entry.map((cell) => (cell == null ? "" : String(cell))),
      });
    }
  }

  return normalizeBpsBeritaTableRows(rows, limit);
}

async function resolveBpsBeritaUrl(explicitUrl?: string): Promise<string> {
  if (explicitUrl) return explicitUrl;
  try {
    const adminUrl = await getSetting("bps_admin_url", DEFAULT_BPS_BERITA_URL);
    if (adminUrl.trim()) {
      return new URL("/berita", adminUrl.trim()).toString();
    }
  } catch {
    // Fallback to default URL if settings DB is unavailable in unit tests
  }
  return DEFAULT_BPS_BERITA_URL;
}

async function readExistingStorageStatePath(): Promise<string | undefined> {
  const statePath = resolveStoragePath(BPS_STORAGE_STATE_REL);
  try {
    const stat = await fs.stat(statePath);
    if (stat.size > 0) return statePath;
  } catch {
    // No saved session yet
  }
  return undefined;
}

export async function fetchLatestBpsBerita(options?: {
  limit?: number;
  targetUrl?: string;
}): Promise<BpsBeritaCheckResult> {
  const limit = options?.limit ?? 3;
  const sourceUrl = await resolveBpsBeritaUrl(options?.targetUrl);
  const checkedAt = new Date().toISOString();
  const storageStatePath = await readExistingStorageStatePath();

  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({
      viewport: { width: 1366, height: 900 },
      locale: "id-ID",
      ...(storageStatePath ? { storageState: storageStatePath } : {}),
    });

    const page = await context.newPage();
    let ajaxPayload: unknown = null;

    page.on("response", async (res) => {
      if (res.url().includes("/berita/ajax-list") && res.ok()) {
        try {
          ajaxPayload = (await res.json()) as unknown;
        } catch {
          // Ignore non-JSON
        }
      }
    });

    const response = await page.goto(sourceUrl, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });

    await page
      .waitForSelector("#sortableTable tbody tr td, input[type='password']", {
        timeout: 15000,
      })
      .catch(() => undefined);

    await page.waitForTimeout(1200);

    const currentUrl = page.url();
    const hasPasswordInput =
      (await page.locator('input[type="password"]').count()) > 0;
    const isLoginRedirect =
      /sso\.bps\.go\.id|\/login|\/auth/i.test(currentUrl) || hasPasswordInput;

    if (isLoginRedirect) {
      return {
        ok: false,
        needsLogin: true,
        sourceUrl,
        checkedAt,
        latestDate: null,
        items: [],
        message:
          "Sesi Web BPS belum login atau sudah kedaluwarsa. Klik 'Login Web BPS' untuk menyimpan sesi terlebih dahulu.",
      };
    }

    const domRows = await page.$$eval("#sortableTable tbody tr", (trs) =>
      trs.map((tr) => ({
        cells: Array.from(tr.querySelectorAll("td")).map(
          (td) => td.textContent ?? ""
        ),
      }))
    );

    let items = normalizeBpsBeritaTableRows(domRows, limit);
    if (items.length === 0 && ajaxPayload) {
      items = parseBpsBeritaAjaxRows(ajaxPayload, limit);
    }

    if (items.length > 0) {
      const savePath = resolveStoragePath(BPS_STORAGE_STATE_REL);
      await fs.mkdir(path.dirname(savePath), { recursive: true });
      await context.storageState({ path: savePath }).catch(() => undefined);
    }

    const latestDate = items[0]?.tanggal ?? null;
    const statusOk = Boolean(response && response.ok()) || items.length > 0;

    return {
      ok: statusOk,
      needsLogin: false,
      sourceUrl,
      checkedAt,
      latestDate,
      items,
      message:
        items.length > 0
          ? `Berhasil mengambil ${items.length} berita terakhir dari Web BPS (tanggal terbaru: ${latestDate}).`
          : "Tabel berita Web BPS terbuka, namun belum ada baris berita yang terbaca.",
    };
  } catch (error) {
    return {
      ok: false,
      needsLogin: false,
      sourceUrl,
      checkedAt,
      latestDate: null,
      items: [],
      message:
        error instanceof Error
          ? error.message
          : "Gagal mengambil daftar berita dari Web BPS.",
    };
  } finally {
    await browser.close();
  }
}

export async function openInteractiveBpsLoginSession(
  explicitUrl?: string
): Promise<{ ok: boolean; message: string }> {
  const sourceUrl = await resolveBpsBeritaUrl(explicitUrl);
  const savePath = resolveStoragePath(BPS_STORAGE_STATE_REL);
  const existingState = await readExistingStorageStatePath();

  const browser = await chromium.launch({ headless: false });
  try {
    const context = await browser.newContext({
      viewport: { width: 1366, height: 900 },
      locale: "id-ID",
      ...(existingState ? { storageState: existingState } : {}),
    });

    const page = await context.newPage();
    await page.goto(sourceUrl, {
      waitUntil: "domcontentloaded",
      timeout: 45000,
    });

    await page.waitForSelector("#sortableTable", { timeout: 120000 });
    await page.waitForTimeout(1000);

    await fs.mkdir(path.dirname(savePath), { recursive: true });
    await context.storageState({ path: savePath });

    return {
      ok: true,
      message: "Sesi login Web BPS berhasil disimpan.",
    };
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof Error
          ? error.message
          : "Login Web BPS dibatalkan atau melebihi batas waktu (120 detik).",
    };
  } finally {
    await browser.close();
  }
}
