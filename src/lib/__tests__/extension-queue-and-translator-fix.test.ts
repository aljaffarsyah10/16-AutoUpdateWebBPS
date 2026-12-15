import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "@/lib/prisma";
import { getExtensionUploadQueue } from "@/lib/services/bps-extension-sync.service";
import { translateIdToEn } from "@/lib/services/translator.service";

describe("Extension queue & translator fixes", () => {
  it("supports includePublished and ignoreCutoff options in getExtensionUploadQueue", async () => {
    let capturedStatuses: string[] = [];
    const fakeDb = {
      bpsPublishJob: {
        findMany: async (args: {
          where: { uploadStatus: { in: string[] } };
        }) => {
          capturedStatuses = args.where.uploadStatus.in;
          return [
            {
              id: "job_pub_after",
              igPostId: "ig_1",
              category: "Statistik Lain",
              editedTitle: "Pengumuman Magang Nasional",
              editedContent: "Konten magang",
              editedTitleEn: "National Internship Announcement",
              editedContentEn: "Internship content",
              tags: "bps",
              newsDate: null,
              uploadStatus: "PUBLISHED",
              igPost: {
                shortcode: "SC1",
                publishedAt: new Date("2026-12-11T04:00:00.000Z"),
                mediaFiles: [
                  {
                    id: "mf_1",
                    fileName: "1.jpg",
                    filePath: "downloads/2026-12/1.jpg",
                    isPrimary: true,
                  },
                ],
              },
            },
            {
              id: "job_ready_before",
              igPostId: "ig_2",
              category: "Siaran Pers",
              editedTitle: "Berita Sebelum Cutoff",
              editedContent: "Konten lama",
              editedTitleEn: "Before Cutoff News",
              editedContentEn: "Old content",
              tags: "bps",
              newsDate: null,
              uploadStatus: "READY_FOR_REVIEW",
              igPost: {
                shortcode: "SC2",
                publishedAt: new Date("2026-09-01T04:00:00.000Z"),
                mediaFiles: [
                  {
                    id: "mf_2",
                    fileName: "2.jpg",
                    filePath: "downloads/2026-09/2.jpg",
                    isPrimary: true,
                  },
                ],
              },
            },
          ];
        },
        update: async () => ({}),
      },
    } as unknown as typeof prisma;

    const snapshot = {
      sourceUrl: "https://web-be.apps.bps.go.id/berita",
      latestDate: "2026-12-07",
      items: [],
      syncedAt: "2026-12-15T00:00:00.000Z",
      syncedBy: "EXTENSION" as const,
    };

    const withPublished = await getExtensionUploadQueue(
      { providedToken: "secret", includePublished: true },
      { expectedToken: "secret", snapshot, db: fakeDb }
    );
    assert.equal(withPublished.status, 200);
    assert.ok(capturedStatuses.includes("PUBLISHED"));
    if (withPublished.status === 200) {
      assert.deepEqual(
        withPublished.items.map((i) => i.jobId),
        ["job_pub_after"]
      );
    }

    const withAll = await getExtensionUploadQueue(
      { providedToken: "secret", includePublished: true, ignoreCutoff: true },
      { expectedToken: "secret", snapshot, db: fakeDb }
    );
    assert.equal(withAll.status, 200);
    if (withAll.status === 200) {
      assert.deepEqual(
        withAll.items.map((i) => i.jobId),
        ["job_ready_before", "job_pub_after"]
      );
    }
  });

  it("uses GEMINI_API_KEY when configured and falls back cleanly when GTX/MyMemory return 429", async () => {
    const geminiRes = await translateIdToEn(
      {
        title: "Rilis Inflasi Sitaro",
        content: "BPS merilis data inflasi bulan Desember 2026.",
      },
      {
        env: { NODE_ENV: "test", GEMINI_API_KEY: "gem-key" },
        fetchFn: async () =>
          new Response(
            JSON.stringify({
              candidates: [
                {
                  content: {
                    parts: [
                      {
                        text: JSON.stringify({
                          titleEn: "Sitaro Inflation Release",
                          contentEn: "BPS released December 2026 inflation data.",
                        }),
                      },
                    ],
                  },
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          ),
      }
    );

    assert.equal(geminiRes.ok, true);
    assert.equal(geminiRes.provider, "gemini");
    assert.equal(geminiRes.titleEn, "Sitaro Inflation Release");

    // When all online providers return 429, offline BPS fallback still produces ok: true
    const offlineRes = await translateIdToEn(
      {
        title: "Perkembangan Indeks Harga Konsumen Desember 2026",
        content:
          "Badan Pusat Statistik Kabupaten Kepulauan Sitaro merilis Berita Resmi Statistik.",
      },
      {
        env: { NODE_ENV: "test" },
        fetchFn: async () => new Response("Too Many Requests", { status: 429 }),
      }
    );

    assert.equal(offlineRes.ok, true);
    assert.equal(offlineRes.provider, "offline_fallback");
    assert.match(offlineRes.titleEn ?? "", /Consumer Price Index/);
    assert.match(offlineRes.titleEn ?? "", /December 2026/);
    assert.match(offlineRes.contentEn ?? "", /Official Statistical News/);
  });
});
