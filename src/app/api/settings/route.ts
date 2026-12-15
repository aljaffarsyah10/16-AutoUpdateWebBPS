import cron from "node-cron";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { apiError, apiOk } from "@/lib/api-response";
import { encryptSecret } from "@/lib/crypto";
import { getSchedulerStatus, reloadScheduler } from "@/lib/services/scheduler";

const SettingsUpdateSchema = z.object({
  ig_target_username: z
    .string()
    .trim()
    .min(1, "Username Instagram wajib diisi.")
    .max(100),
  ig_fetch_limit: z.coerce
    .number()
    .int()
    .min(1, "Batas fetch minimal 1.")
    .max(50, "Batas fetch maksimal 50."),
  ig_video_handling: z.enum(["THUMBNAIL_ONLY", "SKIP"]),
  jpg_max_size_kb: z.coerce
    .number()
    .int()
    .min(50, "Ukuran minimal 50 KB.")
    .max(10240, "Ukuran maksimal 10240 KB."),
  publish_mode: z.enum(["SEMI_AUTO", "FULL_AUTO"]),
  auto_clean_hashtags: z.boolean(),
  bps_default_category: z.enum([
    "Siaran Pers",
    "Sensus dan Survey",
    "Statistik Lain",
  ]),
  bps_upload_adapter: z.enum(["PLAYWRIGHT", "API"]),
  bps_admin_url: z
    .string()
    .trim()
    .max(500)
    .refine(
      (val) => val === "" || /^https?:\/\//i.test(val),
      "URL admin Web BPS harus diawali http:// atau https://."
    ),
  bps_username: z.string().trim().max(200),
  bps_api_endpoint: z
    .string()
    .trim()
    .max(500)
    .refine(
      (val) => val === "" || /^https?:\/\//i.test(val),
      "Endpoint API BPS harus diawali http:// atau https://"
    ),
  scheduler_enabled: z.boolean(),
  scheduler_cron: z
    .string()
    .trim()
    .min(5, "Ekspresi cron tidak boleh kosong.")
    .max(100)
    .refine((val) => cron.validate(val), "Ekspresi cron tidak valid."),
  bps_password: z.string().optional(),
  bps_api_token: z.string().optional(),
  ig_session_cookie: z.string().optional(),
  gemini_api_key: z.string().optional(),
  openai_api_key: z.string().optional(),
});

function buildSettingsResponse(rows: Array<{ key: string; value: string }>) {
  const map = new Map(rows.map((row) => [row.key, row.value]));

  return {
    settings: {
      ig_target_username: map.get("ig_target_username") || "bps_sitaro",
      ig_fetch_limit: Number(map.get("ig_fetch_limit") || "10") || 10,
      ig_video_handling:
        map.get("ig_video_handling") === "SKIP" ||
        map.get("ig_video_handling") === "SKIP_VIDEO"
          ? "SKIP"
          : "THUMBNAIL_ONLY",
      jpg_max_size_kb: Number(map.get("jpg_max_size_kb") || "149") || 149,
      publish_mode:
        map.get("publish_mode") === "FULL_AUTO" ? "FULL_AUTO" : "SEMI_AUTO",
      auto_clean_hashtags: map.get("auto_clean_hashtags") !== "false",
      bps_default_category: (() => {
        const raw = map.get("bps_default_category");
        if (
          raw === "Siaran Pers" ||
          raw === "Sensus dan Survey" ||
          raw === "Statistik Lain"
        ) {
          return raw;
        }
        return "Statistik Lain";
      })(),
      bps_upload_adapter:
        map.get("bps_upload_adapter") === "API" ? "API" : "PLAYWRIGHT",
      bps_admin_url:
        map.get("bps_admin_url") || map.get("bps_web_url") || "",
      bps_username: map.get("bps_username") || "",
      bps_api_endpoint: map.get("bps_api_endpoint") || "",
      scheduler_enabled: map.get("scheduler_enabled") === "true",
      scheduler_cron: map.get("scheduler_cron") || "0 */6 * * *",
    },
    secrets: {
      hasBpsPassword: Boolean(map.get("bps_password")),
      hasBpsApiToken: Boolean(map.get("bps_api_token")),
      hasIgSessionCookie: Boolean(map.get("ig_session_cookie")),
      hasGeminiApiKey: Boolean(map.get("gemini_api_key")),
      hasOpenAiApiKey: Boolean(map.get("openai_api_key")),
    },
  };
}

export async function GET() {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const rows = await prisma.systemSetting.findMany({
      select: { key: true, value: true },
    });

    const payload = buildSettingsResponse(rows);
    return apiOk({
      ...payload,
      scheduler: getSchedulerStatus(),
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Gagal memuat pengaturan.";
    return apiError("INTERNAL_ERROR", message, 500);
  }
}

export async function PUT(request: Request) {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const body = await request.json().catch(() => null);
    const parsed = SettingsUpdateSchema.safeParse(body);

    if (!parsed.success) {
      return apiError(
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message || "Data pengaturan tidak valid.",
        400,
        parsed.error.flatten()
      );
    }

    const data = parsed.data;

    const existingSchedulerRows = await prisma.systemSetting.findMany({
      where: {
        key: { in: ["scheduler_enabled", "scheduler_cron"] },
      },
      select: { key: true, value: true },
    });
    const prevMap = new Map(
      existingSchedulerRows.map((row) => [row.key, row.value])
    );
    const prevEnabled = prevMap.get("scheduler_enabled") === "true";
    const prevCron = prevMap.get("scheduler_cron") || "0 */6 * * *";

    const nonSensitiveEntries: Array<{ key: string; value: string }> = [
      { key: "ig_target_username", value: data.ig_target_username },
      { key: "ig_fetch_limit", value: String(data.ig_fetch_limit) },
      { key: "ig_video_handling", value: data.ig_video_handling },
      { key: "jpg_max_size_kb", value: String(data.jpg_max_size_kb) },
      { key: "publish_mode", value: data.publish_mode },
      { key: "auto_clean_hashtags", value: String(data.auto_clean_hashtags) },
      { key: "bps_default_category", value: data.bps_default_category },
      { key: "bps_upload_adapter", value: data.bps_upload_adapter },
      { key: "bps_admin_url", value: data.bps_admin_url },
      { key: "bps_username", value: data.bps_username },
      { key: "bps_api_endpoint", value: data.bps_api_endpoint },
      { key: "scheduler_enabled", value: String(data.scheduler_enabled) },
      { key: "scheduler_cron", value: data.scheduler_cron },
    ];

    const secretEntries: Array<{ key: string; raw: string | undefined }> = [
      { key: "bps_password", raw: data.bps_password },
      { key: "bps_api_token", raw: data.bps_api_token },
      { key: "ig_session_cookie", raw: data.ig_session_cookie },
      { key: "gemini_api_key", raw: data.gemini_api_key },
      { key: "openai_api_key", raw: data.openai_api_key },
    ];

    await prisma.$transaction(async (tx) => {
      for (const entry of nonSensitiveEntries) {
        await tx.systemSetting.upsert({
          where: { key: entry.key },
          update: { value: entry.value, isEncrypted: false },
          create: { key: entry.key, value: entry.value, isEncrypted: false },
        });
      }

      for (const secret of secretEntries) {
        if (typeof secret.raw === "string" && secret.raw.trim().length > 0) {
          const encrypted = encryptSecret(secret.raw.trim());
          await tx.systemSetting.upsert({
            where: { key: secret.key },
            update: { value: encrypted, isEncrypted: true },
            create: { key: secret.key, value: encrypted, isEncrypted: true },
          });
        }
      }

      await tx.activityLog.create({
        data: {
          stage: "SYSTEM",
          action: "SETTINGS_UPDATED",
          status: "SUCCESS",
          message: `Pengaturan sistem diperbarui oleh ${auth.user.name}.`,
        },
      });
    });

    if (
      prevEnabled !== data.scheduler_enabled ||
      prevCron !== data.scheduler_cron
    ) {
      await reloadScheduler();
    }

    const updatedRows = await prisma.systemSetting.findMany({
      select: { key: true, value: true },
    });

    const payload = buildSettingsResponse(updatedRows);
    return apiOk({
      ...payload,
      scheduler: getSchedulerStatus(),
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Gagal menyimpan pengaturan.";
    return apiError("INTERNAL_ERROR", message, 500);
  }
}
