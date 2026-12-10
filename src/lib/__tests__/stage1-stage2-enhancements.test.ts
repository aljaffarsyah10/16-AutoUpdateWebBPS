import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import {
  IgSyncRequestSchema,
  isDateInWitaRange,
} from "@/lib/services/month-filter";
import { parseCaption } from "@/lib/services/caption-parser";
import { applyBpsGlossary } from "@/lib/services/translator.service";
import { handleExtensionSync } from "@/lib/services/bps-extension-sync.service";

describe("Stage 1 enhancements: date-range sync (since/until)", () => {
  it("validates mode=range with since and until in IgSyncRequestSchema", () => {
    const valid = IgSyncRequestSchema.safeParse({
      mode: "range",
      since: "2026-12-01",
      until: "2026-12-10",
    });
    assert.equal(valid.success, true);

    const missingDates = IgSyncRequestSchema.safeParse({
      mode: "range",
    });
    assert.equal(missingDates.success, false);

    const inverted = IgSyncRequestSchema.safeParse({
      mode: "range",
      since: "2026-12-15",
      until: "2026-12-01",
    });
    assert.equal(inverted.success, false);
  });

  it("checks WITA inclusive date range with isDateInWitaRange", () => {
    // 2026-11-30T16:30Z is 2026-12-01 00:30 WITA -> inside 2026-12-01..2026-12-10
    assert.equal(
      isDateInWitaRange(
        new Date("2026-11-30T16:30:00.000Z"),
        "2026-12-01",
        "2026-12-10"
      ),
      true
    );
    // 2026-12-10T16:30Z is 2026-12-11 00:30 WITA -> outside
    assert.equal(
      isDateInWitaRange(
        new Date("2026-12-10T16:30:00.000Z"),
        "2026-12-01",
        "2026-12-10"
      ),
      false
    );
  });
});

describe("Stage 2 enhancements: caption cleanup, BPS glossary & auto-reconciliation", () => {
  it("strips decorative emojis, @mentions, and IG CTA phrases from caption", () => {
    const parsed = parseCaption(
      "📊 Rilis Inflasi Sitaro Desember 2026\n\nHalo Sobat Data @bps_sitaro, cek link di bio untuk info lengkap!\n#bps #sitaro",
      { cleanHashtags: true }
    );

    assert.equal(parsed.title, "Rilis Inflasi Sitaro Desember 2026");
    assert.ok(!parsed.content.includes("@bps_sitaro"));
    assert.ok(!parsed.content.toLowerCase().includes("link di bio"));
    assert.ok(!parsed.content.includes("📊"));
  });

  it("applies official BPS glossary terms to English translations", () => {
    const out = applyBpsGlossary(
      "Official Statistical Release: Berita Resmi Statistik Indeks Harga Konsumen and Nilai Tukar Petani in Sitaro."
    );
    assert.match(out, /Official Statistical News/);
    assert.match(out, /Consumer Price Index/);
    assert.match(out, /Farmer's Terms of Trade/);
  });

  it("auto-reconciles matching local jobs to PUBLISHED when extension syncs /berita", async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "bps-reconcile-"));
    const snapshotPath = path.join(tmpDir, "snapshot.json");
    const updatedIds: string[] = [];

    const fakeDb = {
      bpsPublishJob: {
        findMany: async () => [
          {
            id: "job_match",
            editedTitle: "Rilis Inflasi Sitaro Desember 2026",
            newsDate: new Date("2026-12-08T04:00:00.000Z"),
            igPost: { publishedAt: new Date("2026-12-08T04:00:00.000Z") },
          },
          {
            id: "job_other",
            editedTitle: "Berita Lain yang Belum Tayang",
            newsDate: new Date("2026-12-09T04:00:00.000Z"),
            igPost: { publishedAt: new Date("2026-12-09T04:00:00.000Z") },
          },
        ],
        update: async (args: { where: { id: string } }) => {
          updatedIds.push(args.where.id);
          return {};
        },
      },
      activityLog: {
        create: async () => ({ id: "log_1" }),
      },
    } as unknown as typeof prisma;

    try {
      const res = await handleExtensionSync(
        {
          providedToken: "secret",
          body: {
            sourceUrl: "https://web-be.apps.bps.go.id/berita",
            items: [
              {
                no: "1",
                jenisKegiatan: "Siaran Pers",
                judul: "Rilis Inflasi Sitaro Desember 2026",
                tanggal: "2026-12-08",
              },
            ],
          },
        },
        { expectedToken: "secret", snapshotPath, db: fakeDb }
      );

      assert.equal(res.status, 200);
      if (res.status === 200) {
        assert.equal(res.reconciledCount, 1);
      }
      assert.deepEqual(updatedIds, ["job_match"]);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
    }
  });
});
