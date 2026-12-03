import fs from "node:fs/promises";
import path from "node:path";
import { chromium, type Page } from "playwright";
import {
  BpsUploadPayloadSchema,
  type BpsUploadPayload,
  type BpsUploadResult,
  type IBpsUploadAdapter,
} from "@/lib/adapters/types";
import { buildErrorScreenshotPath, resolveStoragePath } from "@/lib/storage";
import { getSetting } from "@/lib/services/settings.service";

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

/**
 * Stage 2 Adapter: Uploads curated news + JPG via Playwright headless browser.
 */
export class PlaywrightBpsUploadAdapter implements IBpsUploadAdapter {
  readonly name = "PLAYWRIGHT_BPS_UPLOADER";

  async testConnection(): Promise<{ ok: boolean; message: string }> {
    const webUrl =
      (await getSetting("bps_admin_url", "")) ||
      (await getSetting("bps_web_url", ""));
    const username = await getSetting("bps_username", "");
    const password = await getSetting("bps_password", "");

    if (!webUrl || !username || !password) {
      return {
        ok: false,
        message: "URL Web BPS, username, atau password belum dikonfigurasi.",
      };
    }

    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage();
      const response = await page.goto(webUrl, {
        waitUntil: "domcontentloaded",
        timeout: 20000,
      });
      return {
        ok: Boolean(response && response.ok()),
        message: response
          ? `Web BPS merespons HTTP ${response.status()}.`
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
      (await getSetting("bps_admin_url", "")) ||
      (await getSetting("bps_web_url", ""));
    const username = await getSetting("bps_username", "");
    const password = await getSetting("bps_password", "");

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
    try {
      const context = await browser.newContext({
        viewport: { width: 1366, height: 900 },
        locale: "id-ID",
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

      // Login form selectors (configurable CMS / standard form fallback)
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
        const screenshot = await saveErrorScreenshot(page, validated.data.jobId);
        return {
          success: false,
          needsManualAction: true,
          errorCode: "SELECTOR_NOT_FOUND",
          errorMessage:
            "Selector form berita Web BPS (title/content/file) tidak ditemukan. Periksa UI Web BPS atau screenshot error.",
          errorScreenshotPath: screenshot,
        };
      }

      await titleInput.fill(validated.data.title);
      await contentInput.fill(validated.data.content);

      const categorySelect = page
        .locator('select[name="category"], select[name="kategori"]')
        .first();
      if ((await categorySelect.count()) > 0) {
        await categorySelect
          .selectOption({ label: validated.data.category })
          .catch(() => undefined);
      }

      await fileInput.setInputFiles(validated.data.primaryImagePath);

      const publishBtn = page
        .locator('button[type="submit"], button:has-text("Publish"), button:has-text("Terbitkan")')
        .first();
      await publishBtn.click();
      await page.waitForLoadState("networkidle", { timeout: 30000 });

      const finalUrl = page.url();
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
      await browser.close();
    }
  }
}
