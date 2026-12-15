import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "@/lib/prisma";
import {
  getBpsUploadChannelStats,
  getExtensionUploadQueue,
  translateMissingJobs,
} from "@/lib/services/bps-extension-sync.service";

describe("todo-tahap2 sec 10: batch translate, carousel slides, duplicate warning & stats", () => {
  it("translates only jobs missing editedTitleEn or editedContentEn in batch", async () => {
    const updated: Array<{ id: string; titleEn: string; contentEn: string }> =
      [];

    const fakeDb = {
      bpsPublishJob: {
        findMany: async () => [
          {
            id: "job_empty",
            editedTitle: "Judul Satu",
            editedContent: "Konten satu.",
            editedTitleEn: null,
            editedContentEn: null,
          },
          {
            id: "job_already",
            editedTitle: "Judul Dua",
            editedContent: "Konten dua.",
            editedTitleEn: "Title Two",
            editedContentEn: "Content two.",
          },
        ],
        update: async (args: {
          where: { id: string };
          data: { editedTitleEn: string; editedContentEn: string };
        }) => {
          updated.push({
            id: args.where.id,
            titleEn: args.data.editedTitleEn,
            contentEn: args.data.editedContentEn,
          });
          return {};
        },
      },
    } as unknown as typeof prisma;

    const result = await translateMissingJobs(fakeDb, async () => ({
      ok: true,
      titleEn: "Title One",
      contentEn: "Content one.",
      provider: "gemini",
    }));

    assert.equal(result.totalMissing, 1);
    assert.equal(result.translatedCount, 1);
    assert.equal(updated.length, 1);
    assert.equal(updated[0].id, "job_empty");
    assert.equal(updated[0].titleEn, "Title One");
  });

  it("includes mediaSlides and duplicateWarning in getExtensionUploadQueue", async () => {
    const fakeDb = {
      bpsPublishJob: {
        findMany: async () => [
          {
            id: "job_dup",
            igPostId: "ig_1",
            category: "Siaran Pers",
            editedTitle: "Rilis Inflasi Sitaro",
            editedContent: "Isi berita",
            editedTitleEn: "Sitaro Inflation Release",
            editedContentEn: "News body",
            tags: "bps, sitaro",
            newsDate: new Date("2026-12-10T04:00:00.000Z"),
            uploadStatus: "READY_FOR_REVIEW",
            igPost: {
              shortcode: "SC1",
              publishedAt: new Date("2026-12-10T04:00:00.000Z"),
              mediaFiles: [
                {
                  id: "mf_1",
                  slideIndex: 0,
                  fileName: "slide1.jpg",
                  filePath: "downloads/2026-12/slide1.jpg",
                  isPrimary: true,
                },
                {
                  id: "mf_2",
                  slideIndex: 1,
                  fileName: "slide2.jpg",
                  filePath: "downloads/2026-12/slide2.jpg",
                  isPrimary: false,
                },
              ],
            },
          },
        ],
        update: async () => ({}),
      },
    } as unknown as typeof prisma;

    const snapshot = {
      sourceUrl: "https://web-be.apps.bps.go.id/berita",
      latestDate: "2026-12-07",
      items: [
        {
          no: "1",
          jenisKegiatan: "Siaran Pers",
          judul: "Rilis Inflasi Sitaro",
          tanggal: "2026-12-07",
        },
      ],
      syncedAt: "2026-12-15T00:00:00.000Z",
      syncedBy: "EXTENSION" as const,
    };

    const res = await getExtensionUploadQueue(
      { providedToken: "secret" },
      { expectedToken: "secret", snapshot, db: fakeDb }
    );

    assert.equal(res.status, 200);
    if (res.status === 200) {
      assert.equal(res.items.length, 1);
      assert.equal(res.items[0].mediaSlides.length, 2);
      assert.equal(res.items[0].mediaSlides[1].id, "mf_2");
      assert.equal(res.items[0].duplicateWarning, true);
    }
  });

  it("computes Extension vs Playwright published counts", async () => {
    const fakeDb = {
      activityLog: {
        count: async () => 4,
      },
      bpsPublishJob: {
        count: async () => 10,
      },
    } as unknown as typeof prisma;

    const stats = await getBpsUploadChannelStats(fakeDb);
    assert.equal(stats.totalPublishedCount, 10);
    assert.equal(stats.extensionPublishedCount, 4);
    assert.equal(stats.playwrightOrOtherCount, 6);
  });
});
