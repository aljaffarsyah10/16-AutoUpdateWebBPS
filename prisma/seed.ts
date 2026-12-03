import "dotenv/config";
import crypto from "node:crypto";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "../src/generated/prisma/client";

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

async function main() {
  const url = process.env.DATABASE_URL || "file:./dev.db";
  const adapter = new PrismaBetterSqlite3({ url });
  const prisma = new PrismaClient({ adapter });

  try {
    const adminEmail = "admin@bpssitaro.go.id";
    const existingAdmin = await prisma.user.findUnique({
      where: { email: adminEmail },
    });

    if (!existingAdmin) {
      await prisma.user.create({
        data: {
          email: adminEmail,
          name: "Admin BPS Sitaro",
          passwordHash: hashPassword("BpsSitaro2026!"),
          role: "ADMIN",
        },
      });
    }

    const defaultSettings: Array<{ key: string; value: string; isEncrypted: boolean }> = [
      { key: "ig_target_username", value: "bps_sitaro", isEncrypted: false },
      { key: "ig_fetch_limit", value: "10", isEncrypted: false },
      { key: "ig_video_handling", value: "THUMBNAIL_ONLY", isEncrypted: false },
      { key: "publish_mode", value: "SEMI_AUTO", isEncrypted: false },
      { key: "bps_upload_adapter", value: "PLAYWRIGHT", isEncrypted: false },
      { key: "bps_default_category", value: "Berita", isEncrypted: false },
      { key: "scheduler_enabled", value: "false", isEncrypted: false },
      { key: "scheduler_cron", value: "0 */6 * * *", isEncrypted: false },
      { key: "auto_clean_hashtags", value: "true", isEncrypted: false },
      { key: "jpg_max_size_kb", value: "2048", isEncrypted: false },
    ];

    for (const setting of defaultSettings) {
      await prisma.systemSetting.upsert({
        where: { key: setting.key },
        update: {},
        create: setting,
      });
    }

    console.log("Seed completed: default admin and system settings ready.");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error("Seed failed:", error);
  process.exit(1);
});
