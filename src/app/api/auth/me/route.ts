import { apiError, apiOk } from "@/lib/api-response";
import { getSessionUser } from "@/lib/auth";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return apiError(
      "UNAUTHORIZED",
      "Sesi tidak ditemukan atau sudah berakhir.",
      401
    );
  }
  return apiOk({ user });
}
