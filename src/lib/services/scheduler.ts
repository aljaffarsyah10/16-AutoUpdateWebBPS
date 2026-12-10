import cron, { type ScheduledTask } from "node-cron";
import { prisma } from "@/lib/prisma";
import { igSyncService } from "@/lib/services/ig-sync.service";
import { bpsQueueService } from "@/lib/services/bps-queue.service";
import { cleanupOldStorageFiles } from "@/lib/services/storage-retention.service";
import { getSetting, getSettingBoolean } from "@/lib/services/settings.service";

const globalForScheduler = globalThis as unknown as {
  bpsCronTask?: ScheduledTask;
  bpsCronExpression?: string;
};

export async function runScheduledPipeline(): Promise<void> {
  await prisma.activityLog.create({
    data: {
      stage: "SYSTEM",
      action: "CRON_TRIGGER",
      status: "INFO",
      message: "Menjalankan pipeline terjadwal (Stage 1 & Stage 2).",
    },
  });

  await igSyncService.syncNow({ skipQueueTrigger: true });

  const publishMode = await getSetting("publish_mode", "SEMI_AUTO");
  if (publishMode === "FULL_AUTO") {
    await bpsQueueService.processQueue();
  }

  await cleanupOldStorageFiles({ maxAgeDays: 30 }).catch(() => undefined);
}

export async function reloadScheduler(): Promise<{
  enabled: boolean;
  cronExpression: string;
}> {
  if (globalForScheduler.bpsCronTask) {
    globalForScheduler.bpsCronTask.stop();
    globalForScheduler.bpsCronTask = undefined;
  }

  const enabled = await getSettingBoolean("scheduler_enabled", false);
  const cronExpression = await getSetting("scheduler_cron", "0 */6 * * *");

  if (!enabled) {
    globalForScheduler.bpsCronExpression = cronExpression;
    return { enabled: false, cronExpression };
  }

  if (!cron.validate(cronExpression)) {
    throw new Error(`Ekspresi cron tidak valid: ${cronExpression}`);
  }

  globalForScheduler.bpsCronTask = cron.schedule(cronExpression, () => {
    void runScheduledPipeline().catch((error) => {
      console.error("[scheduler] Gagal menjalankan pipeline terjadwal:", error);
    });
  });
  globalForScheduler.bpsCronExpression = cronExpression;

  return { enabled: true, cronExpression };
}

export function stopScheduler(): void {
  if (globalForScheduler.bpsCronTask) {
    globalForScheduler.bpsCronTask.stop();
    globalForScheduler.bpsCronTask = undefined;
  }
}

export function getSchedulerStatus(): {
  active: boolean;
  cronExpression: string | null;
} {
  return {
    active: Boolean(globalForScheduler.bpsCronTask),
    cronExpression: globalForScheduler.bpsCronExpression ?? null,
  };
}
