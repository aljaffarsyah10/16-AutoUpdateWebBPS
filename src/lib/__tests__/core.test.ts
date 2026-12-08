import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { encryptSecret, decryptSecret } from "@/lib/crypto";
import {
  buildIgJpgStoragePath,
  resolveStoragePath,
} from "@/lib/storage";
import { parseCaption } from "@/lib/services/caption-parser";
import { processImageToJpg } from "@/lib/services/image-processor";

describe("crypto: encryptSecret & decryptSecret", () => {
  it("encrypts and decrypts a secret round-trip", () => {
    const prevKey = process.env.APP_ENCRYPTION_KEY;
    process.env.APP_ENCRYPTION_KEY =
      "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

    try {
      const plaintext = "rahasia-bps-sitaro-2026!";
      const encrypted = encryptSecret(plaintext);
      assert.notEqual(encrypted, plaintext);
      assert.equal(encrypted.split(":").length, 3);

      const decrypted = decryptSecret(encrypted);
      assert.equal(decrypted, plaintext);
    } finally {
      if (prevKey === undefined) {
        delete process.env.APP_ENCRYPTION_KEY;
      } else {
        process.env.APP_ENCRYPTION_KEY = prevKey;
      }
    }
  });

  it("throws on invalid encrypted payload format", () => {
    const prevKey = process.env.APP_ENCRYPTION_KEY;
    process.env.APP_ENCRYPTION_KEY =
      "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

    try {
      assert.throws(
        () => decryptSecret("invalid-payload"),
        /Invalid encrypted payload format/
      );
    } finally {
      if (prevKey === undefined) {
        delete process.env.APP_ENCRYPTION_KEY;
      } else {
        process.env.APP_ENCRYPTION_KEY = prevKey;
      }
    }
  });
});

describe("storage: resolveStoragePath & buildIgJpgStoragePath", () => {
  it("rejects path traversal attempts", () => {
    assert.throws(
      () => resolveStoragePath("../../etc/passwd"),
      /path traversal detected/i
    );
    assert.throws(
      () => resolveStoragePath("downloads/../../../secret.txt"),
      /path traversal detected/i
    );
  });

  it("builds YYYYMMDD_<shortcode>_<slide>.jpg path format", () => {
    const publishedAt = new Date(Date.UTC(2026, 2, 15, 10, 0, 0));
    const { fileName, relativePath } = buildIgJpgStoragePath(
      publishedAt,
      "C9xYz123",
      1
    );

    assert.equal(fileName, "20260315_C9xYz123_01.jpg");
    assert.equal(
      relativePath,
      path.join("downloads", "2026-03", "20260315_C9xYz123_01.jpg")
    );
  });

  it("builds DDMMYYYY_<namakegiatan>.jpg from first line of captionRaw", () => {
    const publishedAt = new Date(Date.UTC(2026, 11, 8, 10, 0, 0));
    const caption =
      "📢 Rapat Koordinasi Sensus Ekonomi 2026! #BPSSitaro\n" +
      "Dilaksanakan di Kantor BPS Kabupaten Kepulauan Sitaro.";

    const slide1 = buildIgJpgStoragePath(publishedAt, "C9xYz123", 1, caption);
    assert.equal(slide1.fileName, "08122026_rapat_koordinasi_sensus_ekonomi_2026.jpg");
    assert.equal(
      slide1.relativePath,
      path.join("downloads", "2026-12", "08122026_rapat_koordinasi_sensus_ekonomi_2026.jpg")
    );

    const slide2 = buildIgJpgStoragePath(publishedAt, "C9xYz123", 2, caption);
    assert.equal(slide2.fileName, "08122026_rapat_koordinasi_sensus_ekonomi_2026_02.jpg");
  });
});

describe("caption-parser: parseCaption", () => {
  it("extracts title, cleans hashtags by default, and enforces maxTitleLength", () => {
    const raw =
      "Rilis Berita Resmi Statistik Inflasi Kepulauan Sitaro Bulan Maret 2026\n" +
      "Perkembangan indeks harga konsumen di Kabupaten Kepulauan Sitaro.\n" +
      "#BPSSitaro #Inflasi2026 #StatistikIndonesia";

    const parsed = parseCaption(raw, { maxTitleLength: 45 });
    assert.ok(parsed.title.length <= 48); // max 45 + "..."
    assert.ok(parsed.title.endsWith("..."));
    assert.deepEqual(parsed.hashtags, [
      "#BPSSitaro",
      "#Inflasi2026",
      "#StatistikIndonesia",
    ]);
    assert.equal(parsed.content.includes("#BPSSitaro"), false);
  });

  it("preserves hashtags in content when cleanHashtags is false", () => {
    const raw =
      "Publikasi Statistik Daerah 2026\nRingkasan data ekonomi. #BPSSitaro";

    const parsed = parseCaption(raw, { cleanHashtags: false });
    assert.equal(parsed.title, "Publikasi Statistik Daerah 2026");
    assert.equal(parsed.content.includes("#BPSSitaro"), true);
    assert.deepEqual(parsed.hashtags, ["#BPSSitaro"]);
  });
});

describe("image-processor: processImageToJpg", () => {
  it("converts a PNG buffer to a valid JPG file with JPEG magic bytes and cleans up", async () => {
    const pngBuffer = await sharp({
      create: {
        width: 120,
        height: 80,
        channels: 4,
        background: { r: 24, g: 90, b: 180, alpha: 1 },
      },
    })
      .png()
      .toBuffer();

    const shortcode = `TESTUNIT_${Date.now()}`;
    const result = await processImageToJpg(pngBuffer, {
      publishedAt: new Date(Date.UTC(2026, 2, 20)),
      shortcode,
      slideIndex: 1,
    });

    try {
      assert.ok(result.fileName.endsWith(".jpg"));
      assert.ok(result.fileSize > 0);
      assert.equal(result.width, 120);
      assert.equal(result.height, 80);

      const savedBuffer = await fs.readFile(result.absolutePath);
      assert.equal(savedBuffer[0], 0xff);
      assert.equal(savedBuffer[1], 0xd8);
      assert.equal(savedBuffer[2], 0xff);
    } finally {
      await fs.rm(result.absolutePath, { force: true });
    }
  });

  it("compresses a large noisy image below 150 KB by default", async () => {
    const width = 1600;
    const height = 1600;
    const rawPixels = Buffer.alloc(width * height * 3);
    for (let i = 0; i < rawPixels.length; i++) {
      rawPixels[i] = (i * 73 + (i >> 3) * 31) & 0xff;
    }

    const noisyPng = await sharp(rawPixels, {
      raw: { width, height, channels: 3 },
    })
      .png()
      .toBuffer();

    const result = await processImageToJpg(noisyPng, {
      publishedAt: new Date(Date.UTC(2026, 11, 8)),
      shortcode: `NOISE_${Date.now()}`,
      slideIndex: 1,
      captionRaw: "Kegiatan Lapangan Sensus Pertanian\nDetail kegiatan.",
    });

    try {
      assert.equal(result.fileName, "08122026_kegiatan_lapangan_sensus_pertanian.jpg");
      assert.ok(
        result.fileSize < 150 * 1024,
        `Expected fileSize < 153600 bytes, got ${result.fileSize}`
      );
    } finally {
      await fs.rm(result.absolutePath, { force: true });
    }
  });
});
