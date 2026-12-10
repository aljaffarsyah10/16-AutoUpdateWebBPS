import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { cleanupOldStorageFiles } from "@/lib/services/storage-retention.service";

const tempDirs: string[] = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  }
});

describe("todo-tahap1: Kebijakan Retensi & Pembersihan Storage", () => {
  it("deletes error-screenshots older than maxAgeDays while preserving .gitkeep and recent files", async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "bps-retention-"));
    tempDirs.push(tmpDir);

    const screenshotsDir = path.join(tmpDir, "error-screenshots");
    await fs.mkdir(screenshotsDir, { recursive: true });

    const gitkeepPath = path.join(screenshotsDir, ".gitkeep");
    const oldFilePath = path.join(screenshotsDir, "old-job.png");
    const newFilePath = path.join(screenshotsDir, "recent-job.png");

    await fs.writeFile(gitkeepPath, "");
    await fs.writeFile(oldFilePath, "old-png-bytes");
    await fs.writeFile(newFilePath, "new-png-bytes");

    const now = new Date("2026-12-10T06:00:00.000Z");
    const oldTime = new Date("2026-10-01T00:00:00.000Z"); // 70 days old
    const newTime = new Date("2026-12-08T00:00:00.000Z"); // 2 days old

    await fs.utimes(gitkeepPath, oldTime, oldTime);
    await fs.utimes(oldFilePath, oldTime, oldTime);
    await fs.utimes(newFilePath, newTime, newTime);

    const activityLogs: Array<Record<string, unknown>> = [];
    const fakeDb = {
      activityLog: {
        create: async (args: { data: Record<string, unknown> }) => {
          activityLogs.push(args.data);
          return { id: "log_1", ...args.data };
        },
      },
    } as unknown as typeof prisma;

    const result = await cleanupOldStorageFiles({
      maxAgeDays: 30,
      now,
      errorScreenshotsDir: screenshotsDir,
      db: fakeDb,
    });

    assert.equal(result.deletedCount, 1);
    assert.ok(result.freedBytes > 0);
    assert.equal(activityLogs.length, 1);
    assert.equal(activityLogs[0].action, "STORAGE_CLEANUP");

    const remaining = await fs.readdir(screenshotsDir);
    assert.deepEqual(remaining.sort(), [".gitkeep", "recent-job.png"]);
  });
});
