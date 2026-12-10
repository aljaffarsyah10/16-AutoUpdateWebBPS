import { requireAdmin } from "@/lib/auth";
import { apiError, apiOk } from "@/lib/api-response";
import { PlaywrightIgFetcher } from "@/lib/adapters/ig-fetcher";
import type { IgFetchDiagnostics } from "@/lib/adapters/types";
import { getSetting } from "@/lib/services/settings.service";

export async function POST() {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const username = await getSetting(
      "ig_target_username",
      process.env.DEFAULT_IG_USERNAME || "bps_sitaro"
    );
    const sessionCookie = (await getSetting("ig_session_cookie", "")).trim();

    if (!sessionCookie) {
      return apiOk({
        ok: false,
        hasSessionCookie: false,
        message:
          "ig_session_cookie belum diisi. Simpan cookie sessionid Instagram terlebih dahulu.",
      });
    }

    const fetcher = new PlaywrightIgFetcher();
    let diag: IgFetchDiagnostics | undefined;
    const posts = await fetcher.fetchRecentPosts({
      username,
      limit: 15,
      includeVideoThumbnail: true,
      sessionCookie,
      onDiagnostics: (d) => {
        diag = d;
      },
    });

    const ok = posts.length > 12 || diag?.stopReason === "REACHED_LIMIT";
    return apiOk({
      ok,
      hasSessionCookie: true,
      fetchedCount: posts.length,
      stopReason: diag?.stopReason ?? null,
      message: ok
        ? `Sesi IG aktif: berhasil memuat ${posts.length} post dari @${username}.`
        : `Sesi IG hanya memuat ${posts.length} post (${diag?.stopReason ?? "UNKNOWN"}). Cookie mungkin sudah kedaluwarsa, silakan perbarui sessionid.`,
    });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Gagal menguji sesi Instagram.";
    return apiError("IG_SESSION_TEST_ERROR", message, 500);
  }
}
