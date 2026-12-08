import { afterEach, beforeEach, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { prisma } from "@/lib/prisma";
import {
  formatUtcDateKey,
  IgSyncRequestSchema,
  isDateBeforeMonth,
  isDateInMonth,
  parseMonthRange,
} from "@/lib/services/month-filter";
import {
  buildIgJpgStoragePath,
  computeBufferSha256,
  findSameDateFilesInStorage,
  hasFileOnDisk,
  resolveStoragePath,
} from "@/lib/storage";
import type { IIgFetcherAdapter, IgFetchedPost } from "@/lib/adapters/types";
import { IgSyncService } from "@/lib/services/ig-sync.service";

async function createSolidPng(r: number, g: number, b: number): Promise<Buffer> {
  return sharp({
    create: {
      width: 64,
      height: 64,
      channels: 4,
      background: { r, g, b, alpha: 1 },
    },
  })
    .png()
    .toBuffer();
}

interface FakeIgMediaFile {
  id: string;
  igPostId: string;
  slideIndex: number;
  fileName: string;
  filePath: string;
  fileSize: number;
  width: number;
  height: number;
  isPrimary: boolean;
  contentHash?: string | null;
  createdAt: Date;
}

interface FakeIgPost {
  id: string;
  igPostId: string;
  shortcode: string;
  permalink: string;
  captionRaw: string;
  mediaType: "IMAGE" | "CAROUSEL" | "VIDEO";
  mediaCount: number;
  publishedAt: Date;
  fetchStatus: "DISCOVERED" | "DOWNLOADING" | "DOWNLOADED" | "FAILED_DOWNLOAD";
  errorMessage: string | null;
  createdAt: Date;
  updatedAt: Date;
}

function setupFakePrisma() {
  const posts: FakeIgPost[] = [];
  const mediaFiles: FakeIgMediaFile[] = [];
  const publishJobs: Array<Record<string, unknown>> = [];
  const activityLogs: Array<Record<string, unknown>> = [];
  let seq = 1;

  const db = {
    igPost: {
      findUnique: async (args: {
        where: { id?: string; igPostId?: string };
        include?: { mediaFiles?: boolean };
      }) => {
        const found = posts.find((p) =>
          args.where.id
            ? p.id === args.where.id
            : p.igPostId === args.where.igPostId
        );
        if (!found) return null;
        if (args.include?.mediaFiles) {
          return {
            ...found,
            mediaFiles: mediaFiles.filter((m) => m.igPostId === found.id),
          };
        }
        return { ...found };
      },
      upsert: async (args: {
        where: { igPostId: string };
        update: Partial<FakeIgPost>;
        create: Omit<
          FakeIgPost,
          "id" | "createdAt" | "updatedAt" | "errorMessage"
        >;
      }) => {
        const existing = posts.find((p) => p.igPostId === args.where.igPostId);
        const now = new Date();
        if (existing) {
          Object.assign(existing, args.update, { updatedAt: now });
          return { ...existing };
        }
        const created: FakeIgPost = {
          id: `post_${seq++}`,
          errorMessage: null,
          createdAt: now,
          updatedAt: now,
          ...args.create,
        };
        posts.push(created);
        return { ...created };
      },
      update: async (args: {
        where: { id: string };
        data: Partial<FakeIgPost>;
      }) => {
        const found = posts.find((p) => p.id === args.where.id);
        if (!found) throw new Error(`IgPost ${args.where.id} not found`);
        Object.assign(found, args.data, { updatedAt: new Date() });
        return { ...found };
      },
      delete: async (args: { where: { id: string } }) => {
        const idx = posts.findIndex((p) => p.id === args.where.id);
        if (idx === -1) throw new Error(`IgPost ${args.where.id} not found`);
        const [removed] = posts.splice(idx, 1);
        for (let i = mediaFiles.length - 1; i >= 0; i -= 1) {
          if (mediaFiles[i].igPostId === removed.id) {
            mediaFiles.splice(i, 1);
          }
        }
        for (let i = publishJobs.length - 1; i >= 0; i -= 1) {
          if (publishJobs[i].igPostId === removed.id) {
            publishJobs.splice(i, 1);
          }
        }
        return removed;
      },
    },
    igMediaFile: {
      deleteMany: async (args: { where: { igPostId: string } }) => {
        let count = 0;
        for (let i = mediaFiles.length - 1; i >= 0; i -= 1) {
          if (mediaFiles[i].igPostId === args.where.igPostId) {
            mediaFiles.splice(i, 1);
            count += 1;
          }
        }
        return { count };
      },
      create: async (args: {
        data: Omit<FakeIgMediaFile, "id" | "createdAt">;
      }) => {
        const created: FakeIgMediaFile = {
          id: `media_${seq++}`,
          createdAt: new Date(),
          ...args.data,
        };
        mediaFiles.push(created);
        return { ...created };
      },
      findMany: async () => mediaFiles.map((m) => ({ ...m })),
    },
    bpsPublishJob: {
      findUnique: async (args: { where: { igPostId: string } }) =>
        publishJobs.find((j) => j.igPostId === args.where.igPostId) ?? null,
      create: async (args: { data: Record<string, unknown> }) => {
        const created = { id: `job_${seq++}`, ...args.data };
        publishJobs.push(created);
        return created;
      },
    },
    activityLog: {
      create: async (args: { data: Record<string, unknown> }) => {
        const created = { id: `log_${seq++}`, ...args.data };
        activityLogs.push(created);
        return created;
      },
    },
  } as unknown as typeof prisma;

  const settings = {
    getSetting: async (_key: string, defaultValue = "") => defaultValue,
    getSettingNumber: async (_key: string, defaultValue: number) =>
      defaultValue,
    getSettingBoolean: async (_key: string, defaultValue: boolean) =>
      defaultValue,
  };

  return {
    deps: { db, settings },
    posts,
    mediaFiles,
    publishJobs,
    activityLogs,
  };
}

describe("month-filter: parsing, boundaries & stop condition", () => {
  it("parseMonthRange returns exact WITA (UTC+8) start and end of month", () => {
    const range = parseMonthRange("2026-12");
    assert.equal(range.month, "2026-12");
    assert.equal(range.start.toISOString(), "2026-11-30T16:00:00.000Z");
    assert.equal(range.end.toISOString(), "2026-12-31T15:59:59.999Z");
  });

  it("parseMonthRange throws on invalid month formats", () => {
    for (const invalid of ["2026-13", "2026-00", "26-12", "invalid"]) {
      assert.throws(() => parseMonthRange(invalid));
    }
  });

  it("isDateInMonth checks inclusive WITA (UTC+8) month boundaries", () => {
    assert.equal(
      isDateInMonth(new Date("2026-11-30T16:00:00.000Z"), "2026-12"),
      true
    );
    assert.equal(
      isDateInMonth(new Date("2026-12-31T15:59:59.999Z"), "2026-12"),
      true
    );
    assert.equal(
      isDateInMonth(new Date("2026-11-30T15:59:59.999Z"), "2026-12"),
      false
    );
    assert.equal(
      isDateInMonth(new Date("2026-12-31T16:00:00.000Z"), "2026-12"),
      false
    );
  });

  it("isDateBeforeMonth detects pagination stop condition in WITA (UTC+8)", () => {
    assert.equal(
      isDateBeforeMonth(new Date("2026-11-30T15:59:59.999Z"), "2026-12"),
      true
    );
    assert.equal(
      isDateBeforeMonth(new Date("2026-11-30T16:00:00.000Z"), "2026-12"),
      false
    );
    assert.equal(
      isDateBeforeMonth(new Date("2026-12-31T16:00:00.000Z"), "2026-12"),
      false
    );
  });

  it("formatUtcDateKey formats date as YYYYMMDD", () => {
    assert.equal(
      formatUtcDateKey(new Date("2026-12-07T18:45:00.000Z")),
      "20261207"
    );
  });
});

describe("IgSyncRequestSchema: sync payload validation", () => {
  it("accepts empty object and recent mode", () => {
    assert.equal(IgSyncRequestSchema.safeParse({}).success, true);
    assert.equal(
      IgSyncRequestSchema.safeParse({ mode: "recent" }).success,
      true
    );
  });

  it("accepts month mode with valid YYYY-MM and force flag", () => {
    const parsed = IgSyncRequestSchema.safeParse({
      mode: "month",
      month: "2026-12",
      force: true,
    });
    assert.equal(parsed.success, true);
    if (parsed.success) {
      assert.equal(parsed.data.mode, "month");
      assert.equal(parsed.data.month, "2026-12");
      assert.equal(parsed.data.force, true);
    }
  });

  it("rejects month mode without month or with invalid month", () => {
    assert.equal(
      IgSyncRequestSchema.safeParse({ mode: "month" }).success,
      false
    );
    assert.equal(
      IgSyncRequestSchema.safeParse({ mode: "month", month: "2026-13" })
        .success,
      false
    );
  });
});

describe("storage: deduplication & physical file helpers", () => {
  let tmpDir: string;
  let prevStorageRoot: string | undefined;

  beforeEach(async () => {
    prevStorageRoot = process.env.STORAGE_ROOT;
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "bps-storage-test-"));
    process.env.STORAGE_ROOT = tmpDir;
  });

  afterEach(async () => {
    if (prevStorageRoot === undefined) {
      delete process.env.STORAGE_ROOT;
    } else {
      process.env.STORAGE_ROOT = prevStorageRoot;
    }
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it("computeBufferSha256 returns deterministic 64-char hex digest", () => {
    const bufA = Buffer.from("bps-sitaro-image-content");
    const bufB = Buffer.from("bps-sitaro-other-content");

    const hash1 = computeBufferSha256(bufA);
    const hash2 = computeBufferSha256(bufA);
    const hashB = computeBufferSha256(bufB);

    assert.equal(hash1.length, 64);
    assert.match(hash1, /^[a-f0-9]{64}$/);
    assert.equal(hash1, hash2);
    assert.notEqual(hash1, hashB);
  });

  it("hasFileOnDisk returns true when file exists and false when ENOENT", async () => {
    const publishedAt = new Date("2026-12-07T10:00:00.000Z");
    const { relativePath } = buildIgJpgStoragePath(publishedAt, "ABC123", 1);

    assert.equal(await hasFileOnDisk(relativePath), false);

    const abs = resolveStoragePath(relativePath);
    await fs.mkdir(path.dirname(abs), { recursive: true });
    await fs.writeFile(abs, Buffer.from("jpg-data"));

    assert.equal(await hasFileOnDisk(relativePath), true);
  });

  it("findSameDateFilesInStorage returns matching YYYYMMDD_*.jpg relative paths", async () => {
    const targetDate = new Date("2026-12-07T08:00:00.000Z");
    const otherDate = new Date("2026-12-08T08:00:00.000Z");

    const file1 = buildIgJpgStoragePath(targetDate, "POST1", 1).relativePath;
    const file2 = buildIgJpgStoragePath(targetDate, "POST2", 1).relativePath;
    const fileOther = buildIgJpgStoragePath(otherDate, "POST3", 1).relativePath;

    for (const rel of [file1, file2, fileOther]) {
      const abs = resolveStoragePath(rel);
      await fs.mkdir(path.dirname(abs), { recursive: true });
      await fs.writeFile(abs, Buffer.from("data"));
    }

    const found = await findSameDateFilesInStorage(targetDate);
    assert.deepEqual(found.sort(), [file1, file2].sort());
  });
});

describe("IgSyncService: monthly sync, deduplication, force & deletePost", () => {
  let tmpDir: string;
  let prevStorageRoot: string | undefined;

  beforeEach(async () => {
    prevStorageRoot = process.env.STORAGE_ROOT;
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "bps-sync-test-"));
    process.env.STORAGE_ROOT = tmpDir;
  });

  afterEach(async () => {
    mock.restoreAll();
    if (prevStorageRoot === undefined) {
      delete process.env.STORAGE_ROOT;
    } else {
      process.env.STORAGE_ROOT = prevStorageRoot;
    }
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  function mockImageFetch(urlToBuffer: Record<string, Buffer>) {
    mock.method(globalThis, "fetch", async (input: string | URL | Request) => {
      const url = typeof input === "string" ? input : input.toString();
      const buf = urlToBuffer[url];
      if (!buf) {
        return new Response("Not Found", { status: 404 });
      }
      return new Response(new Uint8Array(buf), {
        status: 200,
        headers: { "Content-Type": "image/png" },
      });
    });
  }

  it("filters posts by target month and downloads all slides of CAROUSEL", async () => {
    const store = setupFakePrisma();
    const img1 = await createSolidPng(10, 20, 30);
    const img2 = await createSolidPng(40, 50, 60);
    const img3 = await createSolidPng(70, 80, 90);
    const img4 = await createSolidPng(100, 110, 120);

    mockImageFetch({
      "https://cdn.example.com/nov.png": img1,
      "https://cdn.example.com/dec-single.png": img1,
      "https://cdn.example.com/dec-c1.png": img2,
      "https://cdn.example.com/dec-c2.png": img3,
      "https://cdn.example.com/dec-c3.png": img4,
      "https://cdn.example.com/jan.png": img1,
    });

    const posts: IgFetchedPost[] = [
      {
        igPostId: "ig_jan",
        shortcode: "JAN01",
        permalink: "https://instagram.com/p/JAN01/",
        captionRaw: "Januari 2027",
        mediaType: "IMAGE",
        publishedAt: new Date("2027-01-02T10:00:00.000Z"),
        mediaUrls: ["https://cdn.example.com/jan.png"],
      },
      {
        igPostId: "ig_dec_1",
        shortcode: "DEC01",
        permalink: "https://instagram.com/p/DEC01/",
        captionRaw: "Berita Desember 1",
        mediaType: "IMAGE",
        publishedAt: new Date("2026-12-15T10:00:00.000Z"),
        mediaUrls: ["https://cdn.example.com/dec-single.png"],
      },
      {
        igPostId: "ig_dec_2",
        shortcode: "DEC02",
        permalink: "https://instagram.com/p/DEC02/",
        captionRaw: "Carousel Desember 2",
        mediaType: "CAROUSEL",
        publishedAt: new Date("2026-12-05T10:00:00.000Z"),
        mediaUrls: [
          "https://cdn.example.com/dec-c1.png",
          "https://cdn.example.com/dec-c2.png",
          "https://cdn.example.com/dec-c3.png",
        ],
      },
      {
        igPostId: "ig_nov",
        shortcode: "NOV01",
        permalink: "https://instagram.com/p/NOV01/",
        captionRaw: "November 2026",
        mediaType: "IMAGE",
        publishedAt: new Date("2026-11-28T10:00:00.000Z"),
        mediaUrls: ["https://cdn.example.com/nov.png"],
      },
    ];

    const adapter: IIgFetcherAdapter = {
      name: "MockAdapter",
      fetchRecentPosts: async () => posts,
    };

    const service = new IgSyncService(adapter, store.deps);
    const summary = await service.syncNow({ mode: "month", month: "2026-12" });

    assert.equal(summary.started, true);
    assert.equal(summary.discoveredCount, 2);
    assert.equal(summary.downloadedCount, 2);
    assert.equal(summary.skippedCount, 0);
    assert.equal(summary.failedCount, 0);
    assert.equal(store.mediaFiles.length, 4);

    for (const mf of store.mediaFiles) {
      assert.equal(await hasFileOnDisk(mf.filePath), true);
    }
  });

  it("skips when DB record and physical file exist, and re-downloads when physical file is missing", async () => {
    const store = setupFakePrisma();
    const img = await createSolidPng(15, 120, 200);
    mockImageFetch({ "https://cdn.example.com/p1.png": img });

    const adapter: IIgFetcherAdapter = {
      name: "MockAdapter",
      fetchRecentPosts: async () => [
        {
          igPostId: "ig_1",
          shortcode: "POST1",
          permalink: "https://instagram.com/p/POST1/",
          captionRaw: "Post 1",
          mediaType: "IMAGE",
          publishedAt: new Date("2026-12-10T09:00:00.000Z"),
          mediaUrls: ["https://cdn.example.com/p1.png"],
        },
      ],
    };

    const service = new IgSyncService(adapter, store.deps);

    const first = await service.syncNow({ mode: "month", month: "2026-12" });
    assert.equal(first.downloadedCount, 1);
    assert.equal(first.skippedCount, 0);

    const second = await service.syncNow({ mode: "month", month: "2026-12" });
    assert.equal(second.downloadedCount, 0);
    assert.equal(second.skippedCount, 1);

    // Delete physical file from disk while DB record remains DOWNLOADED
    const savedPath = resolveStoragePath(store.mediaFiles[0].filePath);
    await fs.rm(savedPath, { force: true });
    assert.equal(await hasFileOnDisk(store.mediaFiles[0].filePath), false);

    const third = await service.syncNow({ mode: "month", month: "2026-12" });
    assert.equal(third.downloadedCount, 1);
    assert.equal(third.skippedCount, 0);
    assert.equal(await hasFileOnDisk(store.mediaFiles[0].filePath), true);
  });

  it("skips duplicate SHA-256 content on same date, but allows different content on same date", async () => {
    const store = setupFakePrisma();
    const imgSame = await createSolidPng(200, 30, 30);
    const imgDifferent = await createSolidPng(30, 200, 30);

    mockImageFetch({
      "https://cdn.example.com/a.png": imgSame,
      "https://cdn.example.com/a-dup.png": imgSame,
      "https://cdn.example.com/b.png": imgDifferent,
    });

    const sameDate = new Date("2026-12-12T10:00:00.000Z");
    const adapter: IIgFetcherAdapter = {
      name: "MockAdapter",
      fetchRecentPosts: async () => [
        {
          igPostId: "ig_a",
          shortcode: "SAMEA",
          permalink: "https://instagram.com/p/SAMEA/",
          captionRaw: "Berita A",
          mediaType: "IMAGE",
          publishedAt: sameDate,
          mediaUrls: ["https://cdn.example.com/a.png"],
        },
        {
          igPostId: "ig_a_dup",
          shortcode: "SAMEDUP",
          permalink: "https://instagram.com/p/SAMEDUP/",
          captionRaw: "Berita A Duplikat",
          mediaType: "IMAGE",
          publishedAt: sameDate,
          mediaUrls: ["https://cdn.example.com/a-dup.png"],
        },
        {
          igPostId: "ig_b",
          shortcode: "DIFFB",
          permalink: "https://instagram.com/p/DIFFB/",
          captionRaw: "Berita B Berbeda",
          mediaType: "IMAGE",
          publishedAt: sameDate,
          mediaUrls: ["https://cdn.example.com/b.png"],
        },
      ],
    };

    const service = new IgSyncService(adapter, store.deps);
    const summary = await service.syncNow({ mode: "month", month: "2026-12" });

    assert.equal(summary.discoveredCount, 3);
    assert.equal(summary.downloadedCount, 2);
    assert.equal(summary.skippedCount, 1);
    assert.equal(summary.failedCount, 0);
  });

  it("force: true re-downloads even when DB record and physical file exist", async () => {
    const store = setupFakePrisma();
    const img = await createSolidPng(90, 90, 210);
    mockImageFetch({ "https://cdn.example.com/f1.png": img });

    const adapter: IIgFetcherAdapter = {
      name: "MockAdapter",
      fetchRecentPosts: async () => [
        {
          igPostId: "ig_force",
          shortcode: "FORCE1",
          permalink: "https://instagram.com/p/FORCE1/",
          captionRaw: "Force post",
          mediaType: "IMAGE",
          publishedAt: new Date("2026-12-18T10:00:00.000Z"),
          mediaUrls: ["https://cdn.example.com/f1.png"],
        },
      ],
    };

    const service = new IgSyncService(adapter, store.deps);
    await service.syncNow({ mode: "month", month: "2026-12" });

    const forced = await service.syncNow({
      mode: "month",
      month: "2026-12",
      force: true,
    });
    assert.equal(forced.downloadedCount, 1);
    assert.equal(forced.skippedCount, 0);
  });

  it("deletePost removes physical files & DB record and handles ENOENT gracefully", async () => {
    const store = setupFakePrisma();
    const img1 = await createSolidPng(11, 22, 33);
    const img2 = await createSolidPng(44, 55, 66);

    mockImageFetch({
      "https://cdn.example.com/d1.png": img1,
      "https://cdn.example.com/d2.png": img2,
    });

    const adapter: IIgFetcherAdapter = {
      name: "MockAdapter",
      fetchRecentPosts: async () => [
        {
          igPostId: "ig_del_1",
          shortcode: "DEL01",
          permalink: "https://instagram.com/p/DEL01/",
          captionRaw: "Delete carousel",
          mediaType: "CAROUSEL",
          publishedAt: new Date("2026-12-20T10:00:00.000Z"),
          mediaUrls: [
            "https://cdn.example.com/d1.png",
            "https://cdn.example.com/d2.png",
          ],
        },
        {
          igPostId: "ig_del_2",
          shortcode: "DEL02",
          permalink: "https://instagram.com/p/DEL02/",
          captionRaw: "Delete missing file",
          mediaType: "IMAGE",
          publishedAt: new Date("2026-12-21T10:00:00.000Z"),
          mediaUrls: ["https://cdn.example.com/d1.png"],
        },
      ],
    };

    const service = new IgSyncService(adapter, store.deps);
    await service.syncNow({ mode: "month", month: "2026-12" });

    assert.equal(store.posts.length, 2);
    const firstPost = store.posts[0];
    const firstPostFiles = store.mediaFiles
      .filter((m) => m.igPostId === firstPost.id)
      .map((m) => m.filePath);
    assert.equal(firstPostFiles.length, 2);

    const del1 = await service.deletePost(firstPost.id);
    assert.equal(del1.ok, true);
    for (const rel of firstPostFiles) {
      assert.equal(await hasFileOnDisk(rel), false);
    }

    // Remove physical file for second post manually, then deletePost should still succeed (ENOENT ignored)
    const secondPost = store.posts[0];
    const secondFile = store.mediaFiles.find(
      (m) => m.igPostId === secondPost.id
    )!;
    await fs.rm(resolveStoragePath(secondFile.filePath), { force: true });

    const del2 = await service.deletePost(secondPost.id);
    assert.equal(del2.ok, true);
    assert.equal(store.posts.length, 0);
  });

  it("deletePost guards PUBLISHED jobs unless force=true and returns 404 for unknown id", async () => {
    const store = setupFakePrisma();
    const img = await createSolidPng(55, 66, 77);
    mockImageFetch({ "https://cdn.example.com/pub.png": img });

    const adapter: IIgFetcherAdapter = {
      name: "MockAdapter",
      fetchRecentPosts: async () => [
        {
          igPostId: "ig_pub_1",
          shortcode: "PUB01",
          permalink: "https://instagram.com/p/PUB01/",
          captionRaw: "Published post",
          mediaType: "IMAGE",
          publishedAt: new Date("2026-12-22T10:00:00.000Z"),
          mediaUrls: ["https://cdn.example.com/pub.png"],
        },
      ],
    };

    const service = new IgSyncService(adapter, store.deps);
    await service.syncNow({ mode: "month", month: "2026-12" });

    const post = store.posts[0];
    const job = store.publishJobs.find((j) => j.igPostId === post.id)!;
    job.uploadStatus = "PUBLISHED";

    const notFound = await service.deletePost("nonexistent_id");
    assert.equal(notFound.ok, false);
    assert.equal(notFound.statusCode, 404);

    const blocked = await service.deletePost(post.id);
    assert.equal(blocked.ok, false);
    assert.equal(blocked.statusCode, 409);
    assert.equal(store.posts.length, 1);

    const forced = await service.deletePost(post.id, { force: true });
    assert.equal(forced.ok, true);
    assert.equal(forced.statusCode, 200);
    assert.equal(store.posts.length, 0);
  });

  it("retryPostDownload fetches target month for older posts and cleans old files", async () => {
    const store = setupFakePrisma();
    const imgOld = await createSolidPng(12, 34, 56);
    const imgNew = await createSolidPng(78, 90, 12);
    mockImageFetch({
      "https://cdn.example.com/old.png": imgOld,
      "https://cdn.example.com/new.png": imgNew,
    });

    const receivedOptions: Array<{ month?: string }> = [];
    let currentUrl = "https://cdn.example.com/old.png";

    const adapter: IIgFetcherAdapter = {
      name: "MockAdapter",
      fetchRecentPosts: async (opts) => {
        receivedOptions.push({ month: opts.month });
        return [
          {
            igPostId: "ig_old_1",
            shortcode: "OLD01",
            permalink: "https://instagram.com/p/OLD01/",
            captionRaw: "Old post",
            mediaType: "IMAGE",
            publishedAt: new Date("2026-06-15T10:00:00.000Z"),
            mediaUrls: [currentUrl],
          },
        ];
      },
    };

    const service = new IgSyncService(adapter, store.deps);
    await service.syncNow({ mode: "month", month: "2026-06" });

    const post = store.posts[0];
    const oldFilePath = store.mediaFiles[0].filePath;
    const oldHash = store.mediaFiles[0].contentHash;

    currentUrl = "https://cdn.example.com/new.png";
    const retryRes = await service.retryPostDownload(post.id);

    assert.equal(retryRes.ok, true);
    assert.equal(receivedOptions[1]?.month, "2026-06");
    assert.equal(await hasFileOnDisk(oldFilePath), true);
    assert.notEqual(store.mediaFiles[0].contentHash, oldHash);
  });

  it("logs informative date-range message when month sync has 0 matches but adapter intercepted posts outside month", async () => {
    const store = setupFakePrisma();
    const adapter: IIgFetcherAdapter = {
      name: "MockAdapter",
      fetchRecentPosts: async (opts) => {
        opts.onDiagnostics?.({
          totalInterceptedCount: 12,
          oldestFetchedAt: new Date("2026-05-10T04:00:00.000Z"),
          newestFetchedAt: new Date("2026-12-07T08:00:00.000Z"),
        });
        return [];
      },
    };

    const service = new IgSyncService(adapter, store.deps);
    const summary = await service.syncNow({ mode: "month", month: "2026-08" });

    assert.equal(summary.discoveredCount, 0);
    assert.equal(
      summary.message,
      "Sync @bps_sitaro (2026-08): 0 post ditemukan pada bulan 2026-08 (12 post ter-intercept berada di rentang 2026-05-10 s.d. 2026-12-07)."
    );
    const meta = JSON.parse(String(store.activityLogs[0]?.metadataJson));
    assert.equal(meta.totalInterceptedCount, 12);
    assert.equal(meta.filteredOutCount, 12);
    assert.equal(meta.oldestFetchedAt, "2026-05-10T04:00:00.000Z");
    assert.equal(meta.newestFetchedAt, "2026-12-07T08:00:00.000Z");
  });

  it("logs connection/cookie warning only when totalInterceptedCount is 0 in month sync", async () => {
    const store = setupFakePrisma();
    const adapter: IIgFetcherAdapter = {
      name: "MockAdapter",
      fetchRecentPosts: async (opts) => {
        opts.onDiagnostics?.({
          totalInterceptedCount: 0,
          oldestFetchedAt: null,
          newestFetchedAt: null,
        });
        return [];
      },
    };

    const service = new IgSyncService(adapter, store.deps);
    const summary = await service.syncNow({ mode: "month", month: "2026-08" });

    assert.equal(summary.discoveredCount, 0);
    assert.match(
      summary.message,
      /0 post ter-intercept\)\. Periksa koneksi atau ig_session_cookie di Settings\./
    );
  });
});
