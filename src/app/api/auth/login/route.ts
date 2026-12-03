import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { apiError, apiOk } from "@/lib/api-response";
import { setSessionCookie, verifyPassword } from "@/lib/auth";

const LoginSchema = z.object({
  email: z.string().email("Format email tidak valid."),
  password: z.string().min(1, "Password wajib diisi."),
});

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as unknown;
    const parsed = LoginSchema.safeParse(body);

    if (!parsed.success) {
      return apiError(
        "VALIDATION_ERROR",
        "Email atau password tidak valid.",
        400,
        parsed.error.flatten()
      );
    }

    const email = parsed.data.email.trim().toLowerCase();
    const user = await prisma.user.findUnique({
      where: { email },
    });

    if (!user || !verifyPassword(parsed.data.password, user.passwordHash)) {
      return apiError(
        "INVALID_CREDENTIALS",
        "Email atau password salah.",
        401
      );
    }

    const sessionUser = {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    };

    await setSessionCookie(sessionUser);

    return apiOk({ user: sessionUser });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Terjadi kesalahan saat login.";
    return apiError("INTERNAL_ERROR", message, 500);
  }
}
