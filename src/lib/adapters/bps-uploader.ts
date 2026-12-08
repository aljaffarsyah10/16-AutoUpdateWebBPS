import fs from "node:fs/promises";
import path from "node:path";
import { chromium, type Page } from "playwright";
import sharp from "sharp";
import {
  BPS_ACTIVITY_CATEGORIES,
  BpsUploadPayloadSchema,
  type BpsActivityCategory,
  type BpsUploadPayload,
  type BpsUploadResult,
  type IBpsUploadAdapter,
} from "@/lib/adapters/types";
import { buildErrorScreenshotPath, resolveStoragePath } from "@/lib/storage";
import { getSetting } from "@/lib/services/settings.service";

const BPS_STORAGE_STATE_REL = "sessions/bps-storage-state.json";
const MAX_BPS_PHOTO_BYTES = 150 * 1024;

export async function getBpsSessionStatus(): Promise<{
  hasSession: boolean;
  updatedAt: string | null;
}> {
  const statePath = resolveStoragePath(BPS_STORAGE_STATE_REL);
  try {
    const stat = await fs.stat(statePath);
    return {
      hasSession: stat.size > 0,
      updatedAt: stat.mtime.toISOString(),
    };
  } catch {
    return { hasSession: false, updatedAt: null };
  }
}

export async function clearBpsSession(): Promise<void> {
  const statePath = resolveStoragePath(BPS_STORAGE_STATE_REL);
  await fs.unlink(statePath).catch(() => undefined);
}

function normalizeBpsCategory(category: string): BpsActivityCategory {
  if ((BPS_ACTIVITY_CATEGORIES as readonly string[]).includes(category)) {
    return category as BpsActivityCategory;
  }
  return "Statistik Lain";
}

function formatDateForBpsInput(date: Date): {
  isoDate: string;
  year: number;
  month: number;
  day: number;
} {
  // Format in Asia/Makassar (UTC+8)
  const wita = new Date(date.getTime() + 8 * 60 * 60 * 1000);
  const year = wita.getUTCFullYear();
  const month = wita.getUTCMonth() + 1;
  const day = wita.getUTCDate();
  const mm = String(month).padStart(2, "0");
  const dd = String(day).padStart(2, "0");
  return {
    isoDate: `${year}-${mm}-${dd}`,
    year,
    month,
    day,
  };
}

function contentToQuillHtml(text: string): string {
  const paragraphs = text
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (paragraphs.length === 0) {
    return "<p><br></p>";
  }

  return paragraphs
    .map((p) => {
      const escaped = p
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/\n/g, "<br>");
      return `<p>${escaped}</p>`;
    })
    .join("");
}

async function ensureBpsPhotoUnderLimit(
  sourcePath: string,
  jobId: string
): Promise<{ uploadPath: string; cleanupTemp: boolean }> {
  const stat = await fs.stat(sourcePath);
  if (stat.size <= MAX_BPS_PHOTO_BYTES) {
    return { uploadPath: sourcePath, cleanupTemp: false };
  }

  const inputBuffer = await fs.readFile(sourcePath);
  const targetBytes = 148 * 1024;
  const attempts: Array<{ width: number; quality: number }> = [
    { width: 1200, quality: 65 },
    { width: 960, quality: 55 },
    { width: 720, quality: 45 },
    { width: 540, quality: 35 },
    { width: 420, quality: 28 },
  ];

  let compressed: Buffer | null = null;
  for (const { width, quality } of attempts) {
    const buf = await sharp(inputBuffer)
      .rotate()
      .resize({ width, withoutEnlargement: true })
      .flatten({ background: { r: 255, g: 255, b: 255 } })
      .jpeg({ quality, mozjpeg: true })
      .toBuffer();
    compressed = buf;
    if (buf.byteLength <= targetBytes) {
      break;
    }
  }

  if (!compressed || compressed.byteLength === 0) {
    return { uploadPath: sourcePath, cleanupTemp: false };
  }

  const tempPath = resolveStoragePath(`temp/bps-upload-${jobId}.jpg`);
  await fs.mkdir(path.dirname(tempPath), { recursive: true });
  await fs.writeFile(tempPath, compressed);
  return { uploadPath: tempPath, cleanupTemp: true };
}

async function fillQuillEditor(
  page: Page,
  editorSelector: string,
  hiddenSelector: string,
  text: string
): Promise<boolean> {
  const editor = page.locator(`${editorSelector} .ql-editor`).first();
  const hasQuill = (await editor.count()) > 0;
  const html = contentToQuillHtml(text);

  if (hasQuill) {
    await editor.evaluate((el, nextHtml) => {
      el.innerHTML = nextHtml;
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }, html);
  }

  const hidden = page.locator(hiddenSelector).first();
  if ((await hidden.count()) > 0) {
    await hidden.evaluate(
      (el, val) => {
        const input = el as HTMLInputElement;
        if (!input.value || input.value.trim().length === 0) {
          input.value = val;
          input.dispatchEvent(new Event("change", { bubbles: true }));
        }
      },
      hasQuill ? html : text
    );
  }

  return hasQuill || (await hidden.count()) > 0;
}

async function saveErrorScreenshot(
  page: Page,
  jobId: string
): Promise<string | undefined> {
  try {
    const relativePath = buildErrorScreenshotPath(jobId);
    const absolutePath = resolveStoragePath(relativePath);
    await fs.mkdir(path.dirname(absolutePath), { recursive: true });
    await page.screenshot({ path: absolutePath, fullPage: true });
    return relativePath;
  } catch {
    return undefined;
  }
}

async function detectManualBlocker(page: Page): Promise<string | null> {
  const bodyText = (await page.textContent("body").catch(() => "")) ?? "";
  const lower = bodyText.toLowerCase();

  if (
    lower.includes("captcha") ||
    lower.includes("recaptcha") ||
    lower.includes("verify you are human") ||
    (await page.locator('iframe[src*="recaptcha"], iframe[src*="hcaptcha"]').count()) > 0
  ) {
    return "CAPTCHA terdeteksi pada halaman Web BPS. Diperlukan tindakan manual.";
  }

  if (
    lower.includes("two-factor") ||
    lower.includes("2fa") ||
    lower.includes("kode otp") ||
    lower.includes("verifikasi otp")
  ) {
    return "Verifikasi 2FA/OTP terdeteksi pada Web BPS. Diperlukan tindakan manual.";
  }

  return null;
}

/**
 * Stage 2 Adapter: Uploads curated news + JPG via Web BPS REST API.
 */
export class ApiBpsUploadAdapter implements IBpsUploadAdapter {
  readonly name = "API_BPS_UPLOADER";

  async testConnection(): Promise<{ ok: boolean; message: string }> {
    const endpoint = await getSetting("bps_api_endpoint", "");
    const token = await getSetting("bps_api_token", "");

    if (!endpoint || !token) {
      return {
        ok: false,
        message: "BPS API endpoint atau token belum dikonfigurasi.",
      };
    }

    try {
      const response = await fetch(endpoint, {
        method: "HEAD",
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(10000),
      });
      return {
        ok: response.ok || response.status === 405,
        message: `Endpoint merespons HTTP ${response.status}.`,
      };
    } catch (error) {
      return {
        ok: false,
        message:
          error instanceof Error ? error.message : "Gagal menghubungi BPS API.",
      };
    }
  }

  async uploadPost(payload: BpsUploadPayload): Promise<BpsUploadResult> {
    const validated = BpsUploadPayloadSchema.safeParse(payload);
    if (!validated.success) {
      return {
        success: false,
        errorCode: "INVALID_PAYLOAD",
        errorMessage: "Payload upload BPS tidak valid.",
      };
    }

    const endpoint = await getSetting("bps_api_endpoint", "");
    const token = await getSetting("bps_api_token", "");

    if (!endpoint || !token) {
      return {
        success: false,
        needsManualAction: true,
        errorCode: "MISSING_CREDENTIALS",
        errorMessage: "BPS API endpoint atau token belum diatur di Pengaturan.",
      };
    }

    try {
      const imageBuffer = await fs.readFile(validated.data.primaryImagePath);
      const formData = new FormData();
      formData.append("title", validated.data.title);
      formData.append("content", validated.data.content);
      formData.append("category", validated.data.category);
      formData.append("publishedAt", validated.data.publishedAt.toISOString());
      formData.append(
        "image",
        new Blob([imageBuffer], { type: "image/jpeg" }),
        path.basename(validated.data.primaryImagePath)
      );

      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
        },
        body: formData,
        signal: AbortSignal.timeout(30000),
      });

      if (!response.ok) {
        const text = await response.text().catch(() => "");
        return {
          success: false,
          errorCode: `HTTP_${response.status}`,
          errorMessage: `BPS API error (${response.status}): ${text.slice(0, 200)}`,
        };
      }

      const data = (await response.json().catch(() => ({}))) as {
        id?: string;
        postId?: string;
        url?: string;
        publishedUrl?: string;
      };

      return {
        success: true,
        bpsPostId: data.postId || data.id,
        bpsPublishedUrl: data.publishedUrl || data.url,
      };
    } catch (error) {
      return {
        success: false,
        errorCode: "API_UPLOAD_ERROR",
        errorMessage:
          error instanceof Error ? error.message : "Gagal upload ke BPS API.",
      };
    }
  }
}

export interface PlaywrightBpsAdapterDeps {
  getSetting?: (key: string, defaultValue?: string) => Promise<string>;
}

/**
 * Stage 2 Adapter: Uploads curated news + JPG via Playwright headless browser.
 */
export class PlaywrightBpsUploadAdapter implements IBpsUploadAdapter {
  readonly name = "PLAYWRIGHT_BPS_UPLOADER";
  private readonly getSettingFn: (
    key: string,
    defaultValue?: string
  ) => Promise<string>;

  constructor(deps?: PlaywrightBpsAdapterDeps) {
    this.getSettingFn = deps?.getSetting ?? getSetting;
  }

  async testConnection(): Promise<{ ok: boolean; message: string }> {
    const webUrl =
      (await this.getSettingFn("bps_admin_url", "")) ||
      (await this.getSettingFn("bps_web_url", ""));
    const username = await this.getSettingFn("bps_username", "");
    const password = await this.getSettingFn("bps_password", "");

    if (!webUrl || !username || !password) {
      return {
        ok: false,
        message: "URL Web BPS, username, atau password belum dikonfigurasi.",
      };
    }

    const browser = await chromium.launch({ headless: true });
    try {
      const storageStatePath = resolveStoragePath(BPS_STORAGE_STATE_REL);
      const hasStorageState = await fs
        .access(storageStatePath)
        .then(() => true)
        .catch(() => false);

      const context = await browser.newContext({
        viewport: { width: 1366, height: 900 },
        locale: "id-ID",
        ...(hasStorageState ? { storageState: storageStatePath } : {}),
      });
      const page = await context.newPage();
      const response = await page.goto(webUrl, {
        waitUntil: "networkidle",
        timeout: 25000,
      });

      const blocker = await detectManualBlocker(page);
      if (blocker) {
        return { ok: false, message: blocker };
      }

      const userInput = page
        .locator('input[name="username"], input[name="email"], input[type="email"]')
        .first();
      const passInput = page
        .locator('input[name="password"], input[type="password"]')
        .first();

      if ((await userInput.count()) > 0 && (await passInput.count()) > 0) {
        await userInput.fill(username);
        await passInput.fill(password);
        const submitBtn = page
          .locator('button[type="submit"], input[type="submit"]')
          .first();
        await submitBtn.click();
        await page.waitForLoadState("networkidle", { timeout: 20000 });
      }

      const blockerAfterLogin = await detectManualBlocker(page);
      if (blockerAfterLogin) {
        return { ok: false, message: blockerAfterLogin };
      }

      if ((await page.locator("#judul_ind_get").count()) === 0 && !page.url().includes("/berita/create")) {
        const targetCreateUrl = new URL("/berita/create", webUrl).toString();
        await page
          .goto(targetCreateUrl, { waitUntil: "networkidle", timeout: 25000 })
          .catch(() => undefined);
      }

      const formReady =
        (await page.locator("#judul_ind_get").count()) > 0 &&
        (await page.locator("#foto").count()) > 0;

      if (formReady) {
        await fs.mkdir(path.dirname(storageStatePath), { recursive: true });
        await context.storageState({ path: storageStatePath }).catch(() => undefined);
        return {
          ok: true,
          message: "Koneksi & sesi Web BPS (/berita/create) siap digunakan.",
        };
      }

      return {
        ok: Boolean(response && response.ok()),
        message: response
          ? `Web BPS merespons HTTP ${response.status()}, namun form /berita/create belum terlihat (URL: ${page.url()}).`
          : "Tidak ada respons dari Web BPS.",
      };
    } catch (error) {
      return {
        ok: false,
        message:
          error instanceof Error ? error.message : "Gagal membuka Web BPS.",
      };
    } finally {
      await browser.close();
    }
  }

  async uploadPost(payload: BpsUploadPayload): Promise<BpsUploadResult> {
    const validated = BpsUploadPayloadSchema.safeParse(payload);
    if (!validated.success) {
      return {
        success: false,
        errorCode: "INVALID_PAYLOAD",
        errorMessage: "Payload upload Web BPS tidak valid.",
      };
    }

    const webUrl =
      (await this.getSettingFn("bps_admin_url", "")) ||
      (await this.getSettingFn("bps_web_url", ""));
    const username = await this.getSettingFn("bps_username", "");
    const password = await this.getSettingFn("bps_password", "");

    if (!webUrl || !username || !password) {
      return {
        success: false,
        needsManualAction: true,
        errorCode: "MISSING_CREDENTIALS",
        errorMessage:
          "Kredensial Web BPS (URL, username, password) belum dikonfigurasi di Pengaturan.",
      };
    }

    const browser = await chromium.launch({ headless: true });
    let tempUploadPath: string | null = null;
    try {
      const storageStatePath = resolveStoragePath(BPS_STORAGE_STATE_REL);
      const hasStorageState = await fs
        .access(storageStatePath)
        .then(() => true)
        .catch(() => false);

      const context = await browser.newContext({
        viewport: { width: 1366, height: 900 },
        locale: "id-ID",
        ...(hasStorageState ? { storageState: storageStatePath } : {}),
      });
      const page = await context.newPage();

      await page.goto(webUrl, { waitUntil: "networkidle", timeout: 30000 });

      const blockerAfterNav = await detectManualBlocker(page);
      if (blockerAfterNav) {
        const screenshot = await saveErrorScreenshot(page, validated.data.jobId);
        return {
          success: false,
          needsManualAction: true,
          errorCode: "CAPTCHA_OR_2FA_DETECTED",
          errorMessage: blockerAfterNav,
          errorScreenshotPath: screenshot,
        };
      }

      // Login form selectors if redirected to login page
      const userInput = page
        .locator('input[name="username"], input[name="email"], input[type="email"]')
        .first();
      const passInput = page
        .locator('input[name="password"], input[type="password"]')
        .first();

      if ((await userInput.count()) > 0 && (await passInput.count()) > 0) {
        await userInput.fill(username);
        await passInput.fill(password);
        const submitBtn = page
          .locator('button[type="submit"], input[type="submit"]')
          .first();
        await submitBtn.click();
        await page.waitForLoadState("networkidle", { timeout: 20000 });
      }

      const blockerAfterLogin = await detectManualBlocker(page);
      if (blockerAfterLogin) {
        const screenshot = await saveErrorScreenshot(page, validated.data.jobId);
        return {
          success: false,
          needsManualAction: true,
          errorCode: "CAPTCHA_OR_2FA_DETECTED",
          errorMessage: blockerAfterLogin,
          errorScreenshotPath: screenshot,
        };
      }

      // If configured URL was base/dashboard URL, navigate to /berita/create
      const hasBpsCreateForm = (await page.locator("#judul_ind_get").count()) > 0;
      if (!hasBpsCreateForm && !page.url().includes("/berita/create")) {
        const targetCreateUrl = new URL("/berita/create", webUrl).toString();
        await page.goto(targetCreateUrl, {
          waitUntil: "networkidle",
          timeout: 30000,
        });
      }

      // Save session state for reuse across queue jobs
      await fs.mkdir(path.dirname(storageStatePath), { recursive: true });
      await context.storageState({ path: storageStatePath }).catch(() => undefined);

      // Verify Web BPS /berita/create form elements (with generic fallback)
      const isBpsBeritaCreate =
        (await page.locator("#judul_ind_get").count()) > 0 &&
        (await page.locator("#foto").count()) > 0;

      if (!isBpsBeritaCreate) {
        const titleInput = page
          .locator('input[name="title"], input[name="judul"], #title')
          .first();
        const contentInput = page
          .locator('textarea[name="content"], textarea[name="isi"], #content')
          .first();
        const fileInput = page.locator('input[type="file"]').first();

        if (
          (await titleInput.count()) === 0 ||
          (await contentInput.count()) === 0 ||
          (await fileInput.count()) === 0
        ) {
          // Clear potentially stale session state so next attempt performs fresh login
          await clearBpsSession();
          const screenshot = await saveErrorScreenshot(page, validated.data.jobId);
          return {
            success: false,
            needsManualAction: true,
            errorCode: "SELECTOR_NOT_FOUND",
            errorMessage:
              "Selector form berita Web BPS (#judul_ind_get/#foto atau title/content/file) tidak ditemukan. Periksa sesi login atau screenshot error.",
            errorScreenshotPath: screenshot,
          };
        }

        await titleInput.fill(validated.data.title);
        await contentInput.fill(validated.data.content);
        await fileInput.setInputFiles(validated.data.primaryImagePath);

        const publishBtn = page
          .locator('button[type="submit"], button:has-text("Publish"), button:has-text("Terbitkan")')
          .first();
        await publishBtn.click();
        await page.waitForLoadState("networkidle", { timeout: 30000 });

        return {
          success: true,
          bpsPublishedUrl: page.url(),
        };
      }

      // --- Web BPS /berita/create exact form flow (note.md) ---
      const photoInfo = await ensureBpsPhotoUnderLimit(
        validated.data.primaryImagePath,
        validated.data.jobId
      );
      if (photoInfo.cleanupTemp) {
        tempUploadPath = photoInfo.uploadPath;
      }

      // 1. Jenis Kegiatan
      const normalizedCategory = normalizeBpsCategory(validated.data.category);
      const jenisSelect = page.locator("select#jenis_kegiatan");
      if ((await jenisSelect.count()) > 0) {
        await jenisSelect.selectOption(normalizedCategory);
      }

      // 2. Tanggal (#date with bootstrap-datepicker)
      const dateInput = page.locator("input#date");
      if ((await dateInput.count()) > 0) {
        const { isoDate, year, month, day } = formatDateForBpsInput(
          validated.data.publishedAt
        );
        await dateInput.fill(isoDate);
        await page
          .evaluate(
            ({ iso, y, m, d }) => {
              const el = document.getElementById("date") as HTMLInputElement | null;
              if (!el) return;
              const win = window as unknown as {
                $?: (sel: string) => {
                  datepicker?: (cmd: string, val: Date) => void;
                };
              };
              if (win.$) {
                try {
                  const jq = win.$("#date");
                  if (typeof jq.datepicker === "function") {
                    jq.datepicker("update", new Date(y, m - 1, d));
                  }
                } catch {
                  // Ignore if datepicker is not initialized
                }
              }
              if (!el.value) el.value = iso;
              el.dispatchEvent(new Event("change", { bubbles: true }));
            },
            { iso: isoDate, y: year, m: month, d: day }
          )
          .catch(() => undefined);
      }

      // 3. Foto (#foto, max 150KB)
      await page.locator("input#foto").setInputFiles(photoInfo.uploadPath);

      // 4. Tab Indonesia (#nav-indo)
      const indoTab = page.locator("#nav-indo-tab");
      if ((await indoTab.count()) > 0) {
        await indoTab.click().catch(() => undefined);
      }
      await page
        .locator("#judul_ind_get")
        .fill(validated.data.title.slice(0, 255));
      await fillQuillEditor(
        page,
        "#rincian_ind",
        "#rincian_ind_get",
        validated.data.content
      );

      // 5. Tab English (#nav-eng) - required by Web BPS form
      const engTab = page.locator("#nav-eng-tab");
      if ((await engTab.count()) > 0) {
        await engTab.click().catch(() => undefined);
      }
      // Ensure #nav-eng is visible even if Bootstrap tab JS isn't triggered by click
      await page.evaluate(() => {
        const engPane = document.getElementById("nav-eng");
        const indoPane = document.getElementById("nav-indo");
        if (engPane && !engPane.classList.contains("active")) {
          indoPane?.classList.remove("show", "active");
          engPane.classList.add("show", "active");
        }
      });

      const titleEn = (validated.data.titleEn || validated.data.title).slice(
        0,
        255
      );
      const contentEn = validated.data.contentEn || validated.data.content;
      await page.locator("#judul_eng_get").fill(titleEn);
      await fillQuillEditor(page, "#rincian_eng", "#rincian_eng_get", contentEn);

      // 6. Tags (opsional, max 100 char)
      if (validated.data.tags) {
        const tagsInput = page.locator("input#tags");
        if ((await tagsInput.count()) > 0) {
          await tagsInput.fill(validated.data.tags.slice(0, 100));
        }
      }

      // 7. Submit via button#simpan
      const initialUrl = page.url();
      const simpanBtn = page.locator("button#simpan");
      if ((await simpanBtn.count()) > 0) {
        await simpanBtn.click();
      } else {
        await page.locator('button[type="submit"]').first().click();
      }

      // Wait for AJAX response, SweetAlert2, alert container, or redirect
      await Promise.race([
        page.waitForURL((url) => url.toString() !== initialUrl, {
          timeout: 20000,
        }),
        page.waitForSelector(".swal2-popup, #ajax-alert-container .alert", {
          timeout: 20000,
        }),
        page.waitForLoadState("networkidle", { timeout: 20000 }),
      ]).catch(() => undefined);

      // Check explicit error states first
      const swalError = page.locator(".swal2-popup .swal2-icon-error");
      const ajaxError = page.locator("#ajax-alert-container .alert-danger");
      const flashError = await page
        .locator("#flashdata")
        .getAttribute("data-error")
        .catch(() => null);

      if (
        (await swalError.count()) > 0 ||
        (await ajaxError.count()) > 0 ||
        (flashError && flashError !== "null")
      ) {
        const errorText =
          (await page
            .locator(".swal2-html-container, #ajax-alert-container .alert-danger")
            .first()
            .textContent()
            .catch(() => null)) ||
          flashError ||
          "Validasi atau penyimpanan berita di Web BPS gagal.";
        const screenshot = await saveErrorScreenshot(page, validated.data.jobId);
        return {
          success: false,
          errorCode: "VALIDATION_ERROR",
          errorMessage: errorText.trim(),
          errorScreenshotPath: screenshot,
        };
      }

      // Verify success indicator or redirect away from /berita/create
      const finalUrl = page.url();
      const swalSuccess = page.locator(".swal2-popup .swal2-icon-success");
      const ajaxSuccess = page.locator("#ajax-alert-container .alert-success");
      const flashSuccess = await page
        .locator("#flashdata")
        .getAttribute("data-success")
        .catch(() => null);
      const redirectedFromCreate =
        initialUrl.includes("/berita/create") &&
        !finalUrl.includes("/berita/create");

      if (
        redirectedFromCreate ||
        (await swalSuccess.count()) > 0 ||
        (await ajaxSuccess.count()) > 0 ||
        (flashSuccess && flashSuccess !== "null")
      ) {
        return {
          success: true,
          bpsPublishedUrl: finalUrl,
        };
      }

      // Check HTML5/Bootstrap invalid feedback still visible on /berita/create
      const invalidCount = await page
        .locator(".is-invalid, .was-validated :invalid")
        .count()
        .catch(() => 0);
      if (invalidCount > 0) {
        const screenshot = await saveErrorScreenshot(page, validated.data.jobId);
        return {
          success: false,
          errorCode: "VALIDATION_ERROR",
          errorMessage:
            "Terdapat isian wajib yang belum valid pada form Web BPS.",
          errorScreenshotPath: screenshot,
        };
      }

      return {
        success: true,
        bpsPublishedUrl: finalUrl,
      };
    } catch (error) {
      return {
        success: false,
        errorCode: "PLAYWRIGHT_UPLOAD_ERROR",
        errorMessage:
          error instanceof Error
            ? error.message
            : "Terjadi kesalahan Playwright saat upload ke Web BPS.",
      };
    } finally {
      if (tempUploadPath) {
        await fs.unlink(tempUploadPath).catch(() => undefined);
      }
      await browser.close();
    }
  }
}
