import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import sharp from "sharp";
import { PlaywrightBpsUploadAdapter } from "../adapters/bps-uploader";
import { BpsUploadPayloadSchema } from "../adapters/types";
import { formatHashtagsToTags, parseCaption } from "../services/caption-parser";
import { translateIdToEn } from "../services/translator.service";

describe("Stage 2 caption-parser & payload schema", () => {
  it("extracts comma-separated tags without # and respects 100-char limit", () => {
    const tags = formatHashtagsToTags([
      "#BPS",
      "#bps",
      "#Sitaro",
      "#StatistikIndonesia",
      "#SensusEkonomi2026",
      "#SulawesiUtara",
      "#TagSangatPanjangYangHarusDipotongJikaMelebihiBatasSeratusKarakterSekaligus",
    ]);

    assert.ok(tags.length <= 100);
    assert.equal(tags.includes("#"), false);
    assert.equal(tags, "BPS, Sitaro, StatistikIndonesia, SensusEkonomi2026, SulawesiUtara");
  });

  it("parseCaption populates tags alongside title and content", () => {
    const parsed = parseCaption(
      "Rilis Berita Resmi Statistik\n\nInflasi Sitaro terkendali.\n#BPS #Sitaro #Inflasi"
    );

    assert.equal(parsed.title, "Rilis Berita Resmi Statistik");
    assert.equal(parsed.tags, "BPS, Sitaro, Inflasi");
    assert.equal(parsed.content, "Rilis Berita Resmi Statistik\n\nInflasi Sitaro terkendali.");
  });

  it("BpsUploadPayloadSchema validates bilingual fields up to 255 chars and tags up to 100 chars", () => {
    const valid = BpsUploadPayloadSchema.safeParse({
      jobId: "job-1",
      title: "A".repeat(255),
      content: "Isi berita Indonesia",
      titleEn: "B".repeat(255),
      contentEn: "English news content",
      tags: "bps, sitaro",
      category: "Siaran Pers",
      publishedAt: new Date("2026-12-08T02:00:00.000Z"),
      primaryImagePath: "storage/downloads/2026-12/test.jpg",
    });
    assert.equal(valid.success, true);

    const invalidTags = BpsUploadPayloadSchema.safeParse({
      jobId: "job-1",
      title: "Judul",
      content: "Isi",
      tags: "x".repeat(101),
      category: "Siaran Pers",
      publishedAt: new Date(),
      primaryImagePath: "test.jpg",
    });
    assert.equal(invalidTags.success, false);
  });
});

describe("PlaywrightBpsUploadAdapter against note.md form structure", () => {
  const tempFiles: string[] = [];

  after(async () => {
    for (const f of tempFiles) {
      await fs.unlink(f).catch(() => undefined);
    }
  });

  it("fills all Web BPS /berita/create fields (ID, EN, Quill, date, foto, tags) and verifies redirect", async () => {
    const tmpImg = path.join(os.tmpdir(), `bps-test-${Date.now()}.jpg`);
    tempFiles.push(tmpImg);
    const imgBuf = await sharp({
      create: {
        width: 400,
        height: 400,
        channels: 3,
        background: { r: 10, g: 90, b: 160 },
      },
    })
      .jpeg({ quality: 80 })
      .toBuffer();
    await fs.writeFile(tmpImg, imgBuf);

    let capturedBody = "";

    const server = http.createServer((req, res) => {
      if (req.method === "GET" && req.url === "/berita/create") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(`<!doctype html>
<html>
<body>
  <div id="ajax-alert-container"></div>
  <form id="myForm" action="/berita/create" enctype="multipart/form-data" method="post" novalidate>
    <input type="hidden" name="csrf_test_name" value="mock_csrf">
    <select id="jenis_kegiatan" name="jenis_kegiatan" required>
      <option value="">- Pilih -</option>
      <option value="Siaran Pers">Siaran Pers</option>
      <option value="Sensus dan Survey">Sensus dan Survey</option>
      <option value="Statistik Lain">Statistik Lain</option>
    </select>
    <input type="text" id="date" name="date" required>
    <input type="file" id="foto" name="foto" accept=".jpg,.jpeg,.gif,.png" required>
    <div class="nav nav-tabs" id="nav-tab">
      <button type="button" class="nav-link active" id="nav-indo-tab">Indonesia</button>
      <button type="button" class="nav-link" id="nav-eng-tab">English</button>
    </div>
    <div class="tab-content">
      <div class="tab-pane show active" id="nav-indo">
        <input id="judul_ind_get" name="judul_ind_get" required>
        <input id="rincian_ind_get" name="rincian_ind_get" hidden required>
        <div id="rincian_ind"><div class="ql-editor" contenteditable="true"></div></div>
      </div>
      <div class="tab-pane" id="nav-eng" style="display:none">
        <input id="judul_eng_get" name="judul_eng_get" required>
        <input id="rincian_eng_get" name="rincian_eng_get" hidden required>
        <div id="rincian_eng"><div class="ql-editor" contenteditable="true"></div></div>
      </div>
    </div>
    <input id="tags" name="tags">
    <button type="button" id="simpan">Simpan</button>
  </form>
  <script>
    document.getElementById('nav-eng-tab').addEventListener('click', () => {
      document.getElementById('nav-indo').style.display = 'none';
      document.getElementById('nav-eng').style.display = 'block';
    });
    document.getElementById('simpan').addEventListener('click', async () => {
      const form = document.getElementById('myForm');
      const fd = new FormData(form);
      const res = await fetch('/berita/create', { method: 'POST', body: fd });
      if (res.ok) {
        window.location.href = '/berita';
      }
    });
  </script>
</body>
</html>`);
        return;
      }

      if (req.method === "POST" && req.url === "/berita/create") {
        const chunks: Buffer[] = [];
        req.on("data", (c: Buffer) => chunks.push(c));
        req.on("end", () => {
          capturedBody = Buffer.concat(chunks).toString("latin1");
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: true }));
        });
        return;
      }

      if (req.method === "GET" && req.url === "/berita") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end("<html><body><h1>Daftar Berita</h1></body></html>");
        return;
      }

      res.writeHead(404);
      res.end("Not Found");
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr === "object");
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const adapter = new PlaywrightBpsUploadAdapter({
        getSetting: async (key) => {
          if (key === "bps_admin_url") return `${baseUrl}/berita/create`;
          if (key === "bps_username") return "admin";
          if (key === "bps_password") return "secret";
          return "";
        },
      });

      const result = await adapter.uploadPost({
        jobId: "test-job-mock-1",
        title: "Rilis Inflasi Sitaro Desember 2026",
        content: "Paragraf satu berita.\n\nParagraf dua berita.",
        titleEn: "Sitaro Inflation Release December 2026",
        contentEn: "First paragraph.\n\nSecond paragraph.",
        tags: "bps, sitaro, inflasi",
        category: "Siaran Pers",
        publishedAt: new Date("2026-12-08T02:00:00.000Z"),
        primaryImagePath: tmpImg,
        additionalImagePaths: [],
      });

      assert.equal(result.success, true, result.errorMessage);
      assert.equal(result.bpsPublishedUrl, `${baseUrl}/berita`);
      assert.ok(capturedBody.includes("Siaran Pers"));
      assert.ok(capturedBody.includes("2026-12-08"));
      assert.ok(capturedBody.includes("Rilis Inflasi Sitaro Desember 2026"));
      assert.ok(capturedBody.includes("Sitaro Inflation Release December 2026"));
      assert.ok(capturedBody.includes("bps, sitaro, inflasi"));
      assert.ok(capturedBody.includes("Paragraf satu berita."));
      assert.ok(capturedBody.includes("First paragraph."));
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("testConnection verifies /berita/create form readiness", async () => {
    const server = http.createServer((req, res) => {
      if (req.method === "GET" && req.url === "/berita/create") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(`<!doctype html><html><body><input id="judul_ind_get"><input type="file" id="foto"></body></html>`);
        return;
      }
      res.writeHead(404);
      res.end("Not Found");
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr === "object");
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const adapter = new PlaywrightBpsUploadAdapter({
        getSetting: async (key) => {
          if (key === "bps_admin_url") return `${baseUrl}/berita/create`;
          if (key === "bps_username") return "admin";
          if (key === "bps_password") return "secret";
          return "";
        },
      });

      const res = await adapter.testConnection();
      assert.equal(res.ok, true, res.message);
      assert.match(res.message, /\/berita\/create/);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe("Stage 2 translator service (ID -> EN)", () => {
  it("uses OpenAI-compatible endpoint when OPENAI_API_KEY is configured", async () => {
    const result = await translateIdToEn(
      {
        title: "Rilis Inflasi Sitaro",
        content: "BPS Kabupaten Kepulauan Sitaro merilis berita resmi statistik.",
      },
      {
        env: {
          NODE_ENV: "test",
          OPENAI_API_KEY: "test-key",
        },
        fetchFn: async () =>
          new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      titleEn: "Sitaro Inflation Release",
                      contentEn: "BPS Sitaro Islands Regency released official statistics news.",
                    }),
                  },
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          ),
      }
    );

    assert.equal(result.ok, true);
    assert.equal(result.provider, "openai");
    assert.equal(result.titleEn, "Sitaro Inflation Release");
    assert.equal(
      result.contentEn,
      "BPS Sitaro Islands Regency released official statistics news."
    );
  });

  it("falls back to gtx endpoint when OPENAI_API_KEY is absent", async () => {
    const result = await translateIdToEn(
      {
        title: "Kegiatan Sensus",
        content: "Pelaksanaan sensus berjalan lancar.",
      },
      {
        env: { NODE_ENV: "test" },
        fetchFn: async (input) => {
          const url = String(input);
          const text = url.includes("Kegiatan")
            ? "Census Activity"
            : "Census implementation ran smoothly.";
          return new Response(JSON.stringify([[[text]]]), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        },
      }
    );

    assert.equal(result.ok, true);
    assert.equal(result.provider, "gtx");
    assert.equal(result.titleEn, "Census Activity");
    assert.equal(result.contentEn, "Census implementation ran smoothly.");
  });
});
