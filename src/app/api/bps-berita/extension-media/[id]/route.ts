import { NextResponse } from "next/server";
import { apiError } from "@/lib/api-response";
import {
  buildExtensionCorsHeaders,
  readExtensionMediaBuffer,
} from "@/lib/services/bps-extension-sync.service";

export async function OPTIONS(request: Request) {
  return new NextResponse(null, {
    status: 204,
    headers: buildExtensionCorsHeaders(
      request.headers.get("origin"),
      "GET, OPTIONS"
    ),
  });
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const corsHeaders = buildExtensionCorsHeaders(
    request.headers.get("origin"),
    "GET, OPTIONS"
  );

  try {
    const { id } = await context.params;
    const providedToken = request.headers.get("x-extension-token") ?? "";
    const result = await readExtensionMediaBuffer({
      providedToken,
      mediaFileId: id,
    });

    if (result.status !== 200) {
      return NextResponse.json(
        {
          success: false,
          error: { code: result.code, message: result.message },
        },
        { status: result.status, headers: corsHeaders }
      );
    }

    return new NextResponse(new Uint8Array(result.buffer), {
      status: 200,
      headers: {
        ...corsHeaders,
        "Content-Type": "image/jpeg",
        "Content-Disposition": `inline; filename="${result.fileName}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Gagal membaca media untuk extension.";
    const res = apiError("EXTENSION_MEDIA_ERROR", message, 500);
    for (const [k, v] of Object.entries(corsHeaders)) {
      res.headers.set(k, v);
    }
    return res;
  }
}
