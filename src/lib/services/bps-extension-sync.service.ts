import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { encryptSecret } from "@/lib/crypto";
import { getSetting } from "@/lib/services/settings.service";
import { resolveStoragePath } from "@/lib/storage";
import type { BpsBeritaRow } from "@/lib/adapters/bps-berita-checker";

const EXTENSION_TOKEN_KEY = "bps_extension_token";
const SNAPSHOT_REL_PATH = "sessions/bps-berita-snapshot.json";

export const ExtensionBeritaItemSchema = z.object({
  no: z.string().trim().min(1).max(20),
  jenisKegiatan: z.string().trim().min(1).max(100),
  judul: z.string().trim().min(1).max(500),
  tanggal: z.string().trim().min(1).max(40),
});

export const ExtensionSyncPayloadSchema = z.object({
  sourceUrl: z
    .string()
    .trim()
    .url()
    .default("https://web-be.apps.bps.go.id/berita"),
  latestDate: z.string().trim().max(40).optional().nullable(),
  items: z.array(ExtensionBeritaItemSchema).min(1).max(10),
});

export type ExtensionSyncPayload = z.infer<typeof ExtensionSyncPayloadSchema>;

export interface BpsBeritaSnapshot {
  sourceUrl: string;
  latestDate: string | null;
  items: BpsBeritaRow[];
  syncedAt: string;
  syncedBy: "EXTENSION";
}

export function getDefaultSnapshotPath(): string {
  return resolveStoragePath(SNAPSHOT_REL_PATH);
}

export async function getOrCreateExtensionToken(
  db: typeof prisma = prisma
): Promise<string> {
  const existing = await getSetting(EXTENSION_TOKEN_KEY, "");
  if (existing.trim().length >= 16) {
    return existing.trim();
  }

  return regenerateExtensionToken(db);
}

export async function regenerateExtensionToken(
  db: typeof prisma = prisma
): Promise<string> {
  const token = crypto.randomBytes(24).toString("hex");
  await db.systemSetting.upsert({
    where: { key: EXTENSION_TOKEN_KEY },
    update: {
      value: encryptSecret(token),
      isEncrypted: true,
    },
    create: {
      key: EXTENSION_TOKEN_KEY,
      value: encryptSecret(token),
      isEncrypted: true,
    },
  });
  return token;
}

export function verifyExtensionTokenValue(
  provided: string,
  expected: string
): boolean {
  const a = Buffer.from(provided.trim(), "utf8");
  const b = Buffer.from(expected.trim(), "utf8");
  if (a.length === 0 || b.length === 0 || a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

export async function saveBpsBeritaSnapshot(
  snapshot: BpsBeritaSnapshot,
  snapshotPath: string = getDefaultSnapshotPath()
): Promise<void> {
  await fs.mkdir(path.dirname(snapshotPath), { recursive: true });
  await fs.writeFile(snapshotPath, JSON.stringify(snapshot, null, 2), "utf8");
}

export async function readBpsBeritaSnapshot(
  snapshotPath: string = getDefaultSnapshotPath()
): Promise<BpsBeritaSnapshot | null> {
  try {
    const raw = await fs.readFile(snapshotPath, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return null;
    const record = parsed as Record<string, unknown>;
    if (!Array.isArray(record.items)) return null;
    return {
      sourceUrl:
        typeof record.sourceUrl === "string"
          ? record.sourceUrl
          : "https://web-be.apps.bps.go.id/berita",
      latestDate:
        typeof record.latestDate === "string" ? record.latestDate : null,
      items: record.items.slice(0, 3) as BpsBeritaRow[],
      syncedAt:
        typeof record.syncedAt === "string"
          ? record.syncedAt
          : new Date().toISOString(),
      syncedBy: "EXTENSION",
    };
  } catch {
    return null;
  }
}

export async function handleExtensionSync(
  input: {
    providedToken: string;
    body: unknown;
  },
  deps?: {
    expectedToken?: string;
    snapshotPath?: string;
    db?: typeof prisma;
  }
): Promise<
  | { status: 200; snapshot: BpsBeritaSnapshot; message: string }
  | { status: 400 | 401; code: string; message: string; details?: unknown }
> {
  const db = deps?.db ?? prisma;
  const expectedToken =
    deps?.expectedToken ?? (await getOrCreateExtensionToken(db));

  if (!verifyExtensionTokenValue(input.providedToken, expectedToken)) {
    return {
      status: 401,
      code: "UNAUTHORIZED_EXTENSION",
      message: "Token extension tidak valid atau tidak cocok.",
    };
  }

  const parsed = ExtensionSyncPayloadSchema.safeParse(input.body);
  if (!parsed.success) {
    return {
      status: 400,
      code: "VALIDATION_ERROR",
      message: "Payload data berita dari extension tidak valid.",
      details: parsed.error.flatten(),
    };
  }

  const top3 = parsed.data.items.slice(0, 3);
  const latestDate = parsed.data.latestDate || top3[0]?.tanggal || null;
  const snapshot: BpsBeritaSnapshot = {
    sourceUrl: parsed.data.sourceUrl,
    latestDate,
    items: top3,
    syncedAt: new Date().toISOString(),
    syncedBy: "EXTENSION",
  };

  await saveBpsBeritaSnapshot(snapshot, deps?.snapshotPath);

  await db.activityLog.create({
    data: {
      stage: "STAGE_2",
      action: "SYNC_BPS_BERITA_EXTENSION",
      status: "SUCCESS",
      message: `Extension mengirim ${top3.length} berita terakhir Web BPS (tanggal terbaru: ${latestDate ?? "-"}).`,
      metadataJson: JSON.stringify({
        sourceUrl: snapshot.sourceUrl,
        latestDate: snapshot.latestDate,
        count: top3.length,
        syncedAt: snapshot.syncedAt,
      }),
    },
  });

  return {
    status: 200,
    snapshot,
    message: `Berhasil menyimpan ${top3.length} berita terakhir dari Browser Extension.`,
  };
}
