import { prisma } from "@/lib/prisma";
import { decryptSecret } from "@/lib/crypto";

export async function getSetting(
  key: string,
  defaultValue = ""
): Promise<string> {
  const row = await prisma.systemSetting.findUnique({ where: { key } });
  if (!row) return defaultValue;
  if (row.isEncrypted && row.value) {
    try {
      return decryptSecret(row.value);
    } catch {
      return defaultValue;
    }
  }
  return row.value;
}

export async function getSettingNumber(
  key: string,
  defaultValue: number
): Promise<number> {
  const raw = await getSetting(key, String(defaultValue));
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : defaultValue;
}

export async function getSettingBoolean(
  key: string,
  defaultValue: boolean
): Promise<boolean> {
  const raw = await getSetting(key, String(defaultValue));
  if (raw === "true") return true;
  if (raw === "false") return false;
  return defaultValue;
}
