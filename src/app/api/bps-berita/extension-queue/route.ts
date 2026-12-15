import { NextResponse } from "next/server";
import { apiError } from "@/lib/api-response";
import {
  buildExtensionCorsHeaders,
  getExtensionUploadQueue,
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

export async function GET(request: Request) {
  const corsHeaders = buildExtensionCorsHeaders(
    request.headers.get("origin"),
    "GET, OPTIONS"
  );

  try {
    const url = new URL(request.url);
    const includePublished = url.searchParams.get("includePublished") === "1";
    const ignoreCutoff = url.searchParams.get("ignoreCutoff") === "1";
    const providedToken = request.headers.get("x-extension-token") ?? "";
    const result = await getExtensionUploadQueue({
      providedToken,
      includePublished,
      ignoreCutoff,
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

    return NextResponse.json(
      {
        success: true,
        data: {
          cutoffDate: result.cutoffDate,
          items: result.items,
        },
      },
      { status: 200, headers: corsHeaders }
    );
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Gagal mengambil antrean upload extension.";
    const res = apiError("EXTENSION_QUEUE_ERROR", message, 500);
    for (const [k, v] of Object.entries(corsHeaders)) {
      res.headers.set(k, v);
    }
    return res;
  }
}
