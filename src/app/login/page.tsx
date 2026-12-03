"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { DatabaseZap } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";

const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, "Email wajib diisi")
    .email("Format email tidak valid"),
  password: z
    .string()
    .min(6, "Kata sandi minimal 6 karakter"),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export default function LoginPage() {
  const router = useRouter();
  const [submitError, setSubmitError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: "",
      password: "",
    },
  });

  async function onSubmit(values: LoginFormValues) {
    setSubmitError(null);

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(values),
      });

      const data = (await response.json().catch(() => null)) as
        | {
            success?: boolean;
            error?: { message?: string } | string | null;
            message?: string;
          }
        | null;

      if (response.ok && data?.success) {
        router.push("/dashboard");
        router.refresh();
        return;
      }

      const errorMessage =
        typeof data?.error === "string"
          ? data.error
          : data?.error?.message ?? data?.message;

      setSubmitError(errorMessage ?? "Email atau kata sandi tidak sesuai");
    } catch {
      setSubmitError("Gagal terhubung ke server. Periksa koneksi Anda dan coba lagi.");
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4 py-12">
      <div className="w-full max-w-[400px] space-y-6">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <DatabaseZap className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
          </span>
          <div className="flex flex-col">
            <span className="text-sm font-medium leading-tight text-foreground">
              BPS Sitaro Content Sync
            </span>
            <span className="text-xs leading-tight text-muted-foreground">
              Portal internal operator
            </span>
          </div>
        </div>

        <Card className="border border-border shadow-none ring-0">
          <CardHeader className="space-y-1">
            <CardTitle className="text-lg font-medium text-foreground">
              Masuk ke sistem
            </CardTitle>
            <CardDescription className="text-sm text-text-secondary">
              Gunakan akun operator BPS Kabupaten Kepulauan Sitaro untuk mengelola sinkronisasi konten.
            </CardDescription>
          </CardHeader>

          <CardContent>
            <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
              {submitError ? (
                <div
                  role="alert"
                  className="rounded-lg border border-status-danger-border bg-status-danger-bg px-3 py-2 text-xs font-medium text-status-danger"
                >
                  {submitError}
                </div>
              ) : null}

              <div className="space-y-1.5">
                <label
                  htmlFor="email"
                  className="block text-sm font-medium text-foreground"
                >
                  Email
                </label>
                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  placeholder="operator@bps.go.id"
                  aria-invalid={Boolean(errors.email)}
                  className="h-9"
                  {...register("email")}
                />
                {errors.email ? (
                  <p className="text-xs text-status-danger">
                    {errors.email.message}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="password"
                  className="block text-sm font-medium text-foreground"
                >
                  Kata sandi
                </label>
                <Input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  placeholder="Masukkan kata sandi"
                  aria-invalid={Boolean(errors.password)}
                  className="h-9"
                  {...register("password")}
                />
                {errors.password ? (
                  <p className="text-xs text-status-danger">
                    {errors.password.message}
                  </p>
                ) : null}
              </div>

              <Button
                type="submit"
                disabled={isSubmitting}
                className="h-9 w-full transition-colors duration-150"
              >
                {isSubmitting ? "Memproses..." : "Masuk"}
              </Button>
            </form>
          </CardContent>
        </Card>

        <p className="text-center text-xs text-muted-foreground">
          Badan Pusat Statistik Kabupaten Kepulauan Sitaro
        </p>
      </div>
    </div>
  );
}
