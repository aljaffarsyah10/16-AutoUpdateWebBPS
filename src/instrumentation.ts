export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    try {
      const { reloadScheduler } = await import("@/lib/services/scheduler");
      await reloadScheduler();
    } catch (error) {
      console.warn("[instrumentation] Gagal memuat ulang scheduler saat startup:", error);
    }
  }
}
