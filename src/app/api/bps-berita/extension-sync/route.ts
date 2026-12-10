import { NextResponse } from "next/server";
import { apiError } from "@/lib/api-response";
import {
  buildExtensionCorsHeaders,
  handleExtensionSync,
} from "@/lib/services/bps-extension-sync.service";

export async function OPTIONS(request: Request) {
  const origin = request.headers.get("origin");
  return new NextResponse(null, {
    status: 204,
    headers: buildExtensionCorsHeaders(origin, "POST, OPTIONS"),
  });
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const corsHeaders = buildExtensionCorsHeaders(origin, "POST, OPTIONS");

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      {
        success: false,
        error: { code: "INVALID_JSON", message: "Body JSON tidak valid." },
      },
      { status: 400, headers: corsHeaders }
    );
  }

  try {
    const providedToken = request.headers.get("x-extension-token") ?? "";
    const result = await handleExtensionSync({
      providedToken,
      body,
    });

    if (result.status !== 200) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: result.code,
            message: result.message,
            ...(result.details ? { details: result.details } : {}),
          },
        },
        { status: result.status, headers: corsHeaders }
      );
    }

    return NextResponse.json(
      {
        success: true,
        data: {
          snapshot: result.snapshot,
          message: result.message,
        },
      },
      { status: 200, headers: corsHeaders }
    );
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Gagal menyimpan data berita dari extension.";
    const res = apiError("EXTENSION_SYNC_ERROR", message, 500);
    for (const [k, v] of Object.entries(corsHeaders)) {
      res.headers.set(k, v);
    }
    return res;
  }
}
