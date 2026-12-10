import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import {
  ExtensionSyncPayloadSchema,
  handleExtensionSync,
  readBpsBeritaSnapshot,
  verifyExtensionTokenValue,
} from "@/lib/services/bps-extension-sync.service";
import {
  parseAjaxListPayload,
  parseSortableTableRows,
} from "../../../extension/berita-parser.js";

const tempDirs: string[] = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  }
});

describe("todo-tahap2-ext: extension sync backend & snapshot", () => {
  it("validates ExtensionSyncPayloadSchema and rejects empty items", () => {
    const valid = ExtensionSyncPayloadSchema.safeParse({
      sourceUrl: "https://web-be.apps.bps.go.id/berita",
      items: [
        {
          no: "1",
          jenisKegiatan: "Siaran Pers",
          judul: "Rilis Inflasi Sitaro Desember 2026",
          tanggal: "2026-12-08",
        },
      ],
    });
    assert.equal(valid.success, true);

    const invalid = ExtensionSyncPayloadSchema.safeParse({
      sourceUrl: "https://web-be.apps.bps.go.id/berita",
      items: [],
    });
    assert.equal(invalid.success, false);
  });

  it("verifies extension token using timing-safe comparison", () => {
    assert.equal(verifyExtensionTokenValue("abc123", "abc123"), true);
    assert.equal(verifyExtensionTokenValue("abc123", "abc124"), false);
    assert.equal(verifyExtensionTokenValue("", "abc123"), false);
  });

  it("rejects unauthorized token (401), invalid body (400), and persists top 3 snapshot + ActivityLog", async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "bps-ext-sync-"));
    tempDirs.push(tmpDir);
    const snapshotPath = path.join(tmpDir, "bps-berita-snapshot.json");
    const activityLogs: Array<Record<string, unknown>> = [];

    const fakeDb = {
      activityLog: {
        create: async (args: { data: Record<string, unknown> }) => {
          activityLogs.push(args.data);
          return { id: "log_1", ...args.data };
        },
      },
    } as unknown as typeof prisma;

    const unauth = await handleExtensionSync(
      {
        providedToken: "wrong-token",
        body: { items: [] },
      },
      {
        expectedToken: "valid-secret-token",
        snapshotPath,
        db: fakeDb,
      }
    );
    assert.equal(unauth.status, 401);

    const badBody = await handleExtensionSync(
      {
        providedToken: "valid-secret-token",
        body: { sourceUrl: "not-a-url", items: [] },
      },
      {
        expectedToken: "valid-secret-token",
        snapshotPath,
        db: fakeDb,
      }
    );
    assert.equal(badBody.status, 400);

    const okRes = await handleExtensionSync(
      {
        providedToken: "valid-secret-token",
        body: {
          sourceUrl: "https://web-be.apps.bps.go.id/berita",
          items: [
            {
              no: "1",
              jenisKegiatan: "Siaran Pers",
              judul: "Berita 1",
              tanggal: "2026-12-09",
            },
            {
              no: "2",
              jenisKegiatan: "Sensus dan Survey",
              judul: "Berita 2",
              tanggal: "2026-12-05",
            },
            {
              no: "3",
              jenisKegiatan: "Statistik Lain",
              judul: "Berita 3",
              tanggal: "2026-11-30",
            },
            {
              no: "4",
              jenisKegiatan: "Statistik Lain",
              judul: "Berita 4 (terpotong)",
              tanggal: "2026-11-20",
            },
          ],
        },
      },
      {
        expectedToken: "valid-secret-token",
        snapshotPath,
        db: fakeDb,
      }
    );

    assert.equal(okRes.status, 200);
    assert.equal(activityLogs.length, 1);
    assert.equal(activityLogs[0].action, "SYNC_BPS_BERITA_EXTENSION");

    const saved = await readBpsBeritaSnapshot(snapshotPath);
    assert.ok(saved);
    assert.equal(saved.items.length, 3);
    assert.equal(saved.latestDate, "2026-12-09");
    assert.equal(saved.syncedBy, "EXTENSION");
  });
});

describe("todo-tahap2-ext: extension/berita-parser.js", () => {
  it("parses #sortableTable rows and /berita/ajax-list JSON up to 3 rows", () => {
    const domRows = parseSortableTableRows(
      [
        ["No data available in table"],
        ["1", "Siaran Pers", "Judul Satu", "2026-12-09", "Aksi"],
        ["2", "Statistik Lain", "Judul Dua", "2026-12-04", "Aksi"],
        ["3", "Sensus dan Survey", "Judul Tiga", "2026-11-28", "Aksi"],
        ["4", "Statistik Lain", "Judul Empat", "2026-11-10", "Aksi"],
      ],
      3
    );
    assert.equal(domRows.length, 3);
    assert.equal(domRows[0].judul, "Judul Satu");
    assert.equal(domRows[2].tanggal, "2026-11-28");

    const ajaxRows = parseAjaxListPayload(
      {
        data: [
          ["1", "<span>Siaran Pers</span>", "<b>Inflasi</b>", "2026-12-09", ""],
          ["2", "Statistik Lain", "Rakor", "2026-12-01", ""],
        ],
      },
      3
    );
    assert.equal(ajaxRows.length, 2);
    assert.equal(ajaxRows[0].jenisKegiatan, "Siaran Pers");
    assert.equal(ajaxRows[0].judul, "Inflasi");
  });
});
