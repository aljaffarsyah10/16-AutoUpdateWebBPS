# Todo Perbaikan & Pengembangan Web BPS Sitaro Sync

Daftar rencana perbaikan, bug yang ditemukan, dan fitur lanjutan yang perlu dikerjakan pada aplikasi ini (belum dieksekusi).

---

## 1. Prioritas Perbaikan Utama — Scraper & Downloader Per Bulan + Deduplikasi

> **Catatan eksekusi:** Kerjakan bagian **Pengujian (Test-First)** terlebih dahulu sebelum mengubah kode implementasi.

### 1.1 Pengujian Terlebih Dahulu (Test-First)
- [ ] **Buat unit test filter & batas bulan (`YYYY-MM`)**
  - Uji parsing dan boundary tanggal awal–akhir bulan (mis. `2026-12-01T00:00:00` s.d. `2026-12-31T23:59:59` sesuai zona waktu target) serta kondisi berhenti (*stop condition*) saat post lebih lama dari awal bulan.
- [ ] **Buat unit test deduplikasi tanggal & konten sama**
  - Uji skenario skip download jika: (a) `IgPost` berstatus `DOWNLOADED` dan file `.jpg` fisik masih ada di `storage/downloads/YYYY-MM/`, (b) sudah ada file di tanggal yang sama (`YYYYMMDD`) dengan konten/hash `SHA-256` atau fingerprint caption yang sama.
  - Uji skenario tetap download jika: (a) ada 2 post berbeda pada tanggal yang sama, (b) record DB ada tetapi file fisik di disk hilang.
- [ ] **Buat integration test `IgSyncService` mode per bulan (`src/lib/__tests__/`)**
  - Mock `IIgFetcherAdapter` dengan daftar post lintas beberapa bulan (termasuk post `IMAGE`, `CAROUSEL` multi-slide, dan duplikat), lalu verifikasi hanya seluruh gambar pada bulan target yang diproses dan duplikat dilewati (`skippedCount`).
- [ ] **Buat test validasi API `POST /api/instagram/sync`**
  - Uji request payload `{ mode: "month", month: "2026-12" }` (valid) dan format bulan tidak valid (harus mengembalikan HTTP `400`).
- [ ] **Buat test penghapusan post/file & download ulang (`DELETE` & `retry`/`force`)**
  - Uji `DELETE /api/instagram/posts/[id]` menghapus file `.jpg` di `storage/` sekaligus record `IgPost`/`IgMediaFile` di DB, serta tetap sukses jika file fisik sudah hilang (`ENOENT`).
  - Uji `retryPostDownload()` dan `syncNow({ force: true })` mengunduh ulang post yang sebelumnya `DOWNLOADED` atau file fisiknya terhapus, tanpa menyisakan file yatim.

### 1.2 Perbaikan Scraper & Adapter Instagram (`PlaywrightIgFetcher`)
- [ ] **Tambahkan opsi `month` di kontrak `IgFetchOptions` (`src/lib/adapters/types.ts`)**
  - Dukung parameter opsional `month?: string` (`YYYY-MM`) selain `limit`, sehingga caller bisa memilih mode ambil terbaru atau ambil satu bulan penuh.
- [ ] **Dukung pagination/scroll penuh per bulan di `src/lib/adapters/ig-fetcher.ts`**
  - Hapus batas keras `Math.min(options.limit, 30)` saat mode `month` aktif.
  - Lakukan auto-scroll & intercept response GraphQL/timeline secara bertahap sampai seluruh post dalam bulan `YYYY-MM` terambil (berhenti otomatis ketika timestamp post sudah melewati awal bulan target atau tidak ada halaman berikutnya).
  - Pastikan seluruh gambar (`IMAGE`, semua slide `CAROUSEL`, dan thumbnail `VIDEO` sesuai pengaturan) pada bulan tersebut ikut dikembalikan.
  - Pastikan `ig_session_cookie` disuntikkan ke `browser.newContext()` agar pagination profil tidak terblokir login wall.

### 1.3 Deduplikasi Download & Pengecekan File/Konten (`IgSyncService` & Storage)
- [ ] **Verifikasi keberadaan file fisik & tanggal di `src/lib/services/ig-sync.service.ts` dan `src/lib/storage.ts`**
  - Selain mengecek `existing.fetchStatus === "DOWNLOADED"` di DB, cek apakah file `.jpg` terkait (`resolveStoragePath(filePath)`) benar-benar ada di disk; hanya skip jika file fisik valid tersedia.
  - Tambahkan pengecekan file di tanggal yang sama (`downloads/YYYY-MM/YYYYMMDD_*`) dan perbandingan konten sebelum menyimpan/mengunduh ulang.
- [ ] **Deteksi konten gambar yang sama (Content Hash / Fingerprint)**
  - Hitung hash `SHA-256` dari buffer gambar hasil `processImageToJpg` (atau simpan `contentHash` pada model `IgMediaFile` di `prisma/schema.prisma`) untuk mendeteksi gambar/konten identik di tanggal tersebut atau post lain agar tidak diunduh/disimpan berulang kali.
  - Tetap izinkan download jika di tanggal yang sama terdapat post/berita lain dengan konten gambar yang berbeda.

### 1.4 API & UI Pemilihan Bulan (`Sync Per Bulan`)
- [ ] **Perbarui endpoint `POST /api/instagram/sync` (`src/app/api/instagram/sync/route.ts`)**
  - Terima body JSON opsional `{ mode?: "recent" | "month", month?: string }` dengan validasi Zod format `YYYY-MM`, lalu teruskan ke `igSyncService.syncNow()`.
- [ ] **Tambahkan kontrol pilihan bulan di halaman `/instagram` (`src/app/instagram/page.tsx`)**
  - Tambahkan pilihan mode sync ("Terbaru" vs "Per Bulan") beserta input bulan (`YYYY-MM`) di samping tombol Sync IG, serta tampilkan jumlah ditemukan, diunduh, dilewati (sudah ada/konten sama), dan gagal pada ringkasan hasil.

### 1.5 Penghapusan Post/File & Download Ulang (Re-download)
- [ ] **Tambahkan endpoint `DELETE /api/instagram/posts/[id]` (`src/app/api/instagram/posts/[id]/route.ts`)**
  - Hapus semua file `.jpg` terkait di `storage/downloads/` menggunakan `resolveStoragePath()` (abaikan `ENOENT` jika file sudah dihapus manual dari disk).
  - Hapus record `IgPost` dari database (cascade ke `IgMediaFile` dan `BpsPublishJob`; tambahkan guard/opsi konfirmasi jika `BpsPublishJob` berstatus `PUBLISHED`) dan catat ke `ActivityLog`.
- [ ] **Tambahkan tombol hapus & konfirmasi di halaman `/instagram` (`src/app/instagram/page.tsx`)**
  - Sediakan tombol hapus per item (dan opsional hapus per bulan / terpilih) agar user tidak perlu menghapus file di `storage/` dan DB secara manual.
- [ ] **Perbaiki alur download ulang (`retryPostDownload` & opsi `force`)**
  - Perbarui `retryPostDownload()` di `src/lib/services/ig-sync.service.ts` agar tidak terbatas pada `limit: 20` post terbaru (cari berdasarkan bulan `post.publishedAt` atau fetch langsung `post.permalink`), dan bersihkan file `.jpg` lama di disk sebelum menyimpan ulang.
  - Tambahkan opsi `force?: boolean` pada `POST /api/instagram/sync` dan `IgSyncService.syncNow()` untuk mengunduh ulang semua post pada bulan target meskipun sudah berstatus `DOWNLOADED`.
  - Pastikan pengecekan duplikat konten (`SHA-256` / tanggal) mengabaikan record yang file fisiknya sudah tidak ada di disk sehingga penghapusan file di `storage/` tidak terblokir saat sync ulang.

---

## 2. Bug Kritis & Sinkronisasi Logika (Prioritas Tinggi)

- [ ] **Perbaiki mismatch nilai `ig_video_handling` (`SKIP` vs `SKIP_VIDEO`)**
  - `src/app/api/settings/route.ts` dan `src/app/settings/page.tsx` menyimpan nilai `"SKIP"`, sedangkan `src/lib/services/ig-sync.service.ts` (`syncNow` & `retryPostDownload`) mengecek `videoHandling !== "SKIP_VIDEO"`. Akibatnya opsi skip video tidak pernah berjalan.
- [ ] **Gunakan `ig_session_cookie` di `PlaywrightIgFetcher`**
  - Pengaturan `ig_session_cookie` sudah disimpan terenkripsi melalui `/api/settings`, tetapi `src/lib/adapters/ig-fetcher.ts` belum membaca dan menyuntikkan cookie tersebut ke `browser.newContext()`, sehingga fetch Instagram masih rentan terkena login wall / rate limit.
- [ ] **Jalankan `reloadScheduler()` otomatis saat server startup**
  - Saat ini `reloadScheduler()` (`src/lib/services/scheduler.ts`) hanya dipanggil ketika `PUT /api/settings` dijalankan. Perlu ditambahkan startup hook (mis. `src/instrumentation.ts`) agar cron job otomatis aktif kembali setelah server restart.
- [ ] **Picu `bpsQueueService.processQueue()` saat sync manual dalam mode `FULL_AUTO`**
  - Di `src/lib/services/ig-sync.service.ts`, mode `FULL_AUTO` membuat job dengan status `QUEUED_FOR_UPLOAD`, tetapi `syncNow()` tidak memanggil `bpsQueueService.processQueue()` (hanya `runScheduledPipeline()` yang memanggilnya). Akibatnya sync manual membuat antrean tertahan.

---

## 3. Tahap 1 — Pengambilan & Manajemen Konten Instagram

- [ ] **Tambahkan Adapter Instagram Graph API**
  - Saat ini baru tersedia `PlaywrightIgFetcher`. Perlu implementasi adapter resmi Instagram Graph API (untuk akun bisnis/Meta token) sebagai opsi utama/alternatif yang lebih stabil.
- [ ] **Tambahkan Incremental Sync & Filter Rentang Tanggal**
  - Tambahkan opsi filter tanggal (`since` / `until`) pada sync manual dan pelacakan cursor `published_at` / `ig_post_id` terakhir agar proses sync lebih efisien.
- [ ] **Tambahkan Fitur Hapus Post & Pembersihan File `.jpg` Lokal**
  - Sediakan aksi hapus item di halaman `/instagram` beserta penghapusan file `.jpg` terkait di `storage/downloads/` agar tidak menyisakan file yatim (*orphan files*).

---

## 4. Tahap 2 — Kurasi & Auto-Upload Web BPS

- [ ] **Sesuaikan `PlaywrightBpsUploadAdapter` dengan Portal Admin Web BPS Asli**
  - Saat ini `src/lib/adapters/bps-uploader.ts` masih memakai selector HTML generik (`input[name="title"]`, `textarea[name="content"]`, dll.) dan langsung menganggap upload sukses setelah klik tombol submit tanpa memverifikasi hasil publish (pesan sukses / validasi error / URL berita terbit).
  - Tambahkan verifikasi status publish yang akurat serta konfigurasi selector/URL halaman tambah berita jika diperlukan.
- [ ] **Simpan & Gunakan Ulang Session/Cookies Login Web BPS**
  - `PlaywrightBpsUploadAdapter` saat ini membuka `newContext()` baru dan login ulang untuk setiap item upload. Simpan `storageState`/cookies agar tidak login berulang kali pada setiap job.
- [ ] **Dukungan Multi-Gambar (Carousel) saat Upload ke Web BPS**
  - `PlaywrightBpsUploadAdapter` dan `ApiBpsUploadAdapter` saat ini hanya mengunggah `primaryImagePath` dan mengabaikan `additionalImagePaths`.
- [ ] **Implementasikan Auto-Retry Otomatis dengan Exponential Backoff**
  - `BpsQueueService` (`src/lib/services/bps-queue.service.ts`) sudah memiliki `MAX_RETRIES = 3`, tetapi saat gagal status langsung diubah menjadi `FAILED_UPLOAD` sehingga tidak dicoba ulang otomatis. Tambahkan penjadwalan retry otomatis untuk error jaringan/timeout/5xx sebelum menandai gagal permanen.

---

## 5. Keamanan, Autentikasi & Manajemen Akses

- [ ] **Terapkan Role-Based Access Control (`ADMIN` vs `OPERATOR`)**
  - `requireAuth()` di `src/lib/auth.ts` baru mengecek status login. Batasi akses pengaturan kredensial & konfigurasi sistem sensitif (`/api/settings`, manajemen user) khusus untuk role `ADMIN`.
- [ ] **Tambahkan Proteksi Rute Server-Side (Proxy / Auth Guard)**
  - Saat ini halaman seperti `/dashboard`, `/instagram`, `/upload-queue`, `/logs`, dan `/settings` baru redirect ke `/login` di client-side setelah API mengembalikan `401`. Tambahkan guard di level server/proxy agar halaman terproteksi sebelum dirender.
- [ ] **Tambahkan Halaman/API Manajemen User**
  - Saat ini akun admin/operator hanya dibuat lewat `prisma/seed.ts`. Perlu UI & endpoint CRUD user (tambah user, ubah role, reset password).

---

## 6. UI/UX, Notifikasi & Operasional

- [ ] **Tampilkan Identitas User Login di `Topbar`**
  - `src/components/layout/Topbar.tsx` masih menampilkan teks statis `"Operator BPS"`. Hubungkan dengan `/api/auth/me` untuk menampilkan nama dan role user yang sedang aktif.
- [ ] **Integrasikan Notifikasi Webhook (Telegram / WhatsApp / Email)**
  - Kirim notifikasi otomatis ketika pipeline berhasil publish, gagal upload, atau berhenti karena `NEEDS_MANUAL_ACTION` (CAPTCHA/2FA/perubahan form).
- [ ] **Kebijakan Retensi & Pembersihan Storage**
  - Tambahkan mekanisme pembersihan berkala untuk file `.jpg` lama atau `storage/error-screenshots/` agar kapasitas disk server tetap terkendali.

---

## 7. Pengujian (Testing)

- [ ] **Perluas Cakupan Unit & Integration Test**
  - Test di `src/lib/__tests__/core.test.ts` saat ini baru mencakup `crypto`, `storage`, `caption-parser`, dan `image-processor`.
  - Tambahkan test untuk `IgSyncService`, `BpsQueueService`, endpoint API utama, serta test E2E Playwright untuk alur login, kurasi, dan antrean upload.
