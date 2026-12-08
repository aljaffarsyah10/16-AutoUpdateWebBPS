# Todo Perbaikan & Pengembangan Web BPS Sitaro Sync

Daftar rencana perbaikan, bug yang ditemukan, dan fitur lanjutan yang perlu dikerjakan pada aplikasi ini (belum dieksekusi).

---

## 0. Investigasi & Perbaikan Bug Download Bulk 1 Bulan (Prioritas Mendesak)

Temuan hasil pengecekan pada `src/lib/adapters/ig-fetcher.ts`, `src/lib/services/ig-sync.service.ts`, `src/lib/services/month-filter.ts`, dan `src/app/api/instagram/sync/route.ts` yang menyebabkan download bulk 1 bulan tidak berjalan / tidak mengunduh gambar:

### 0.1 Pengujian Terlebih Dahulu (Test-First)
- [x] **Buat unit test kasus *pinned post* & post tidak urut (*out-of-order*) saat scroll bulanan**
  - Uji bahwa keberadaan 1 post lama (mis. *pinned post* dari bulan/tahun sebelumnya di bagian atas grid) tidak langsung menghentikan pagination sebelum seluruh post bulan target terkumpul.
- [x] **Buat unit test `extractPostsFromIgPayload` & `mergePosts` untuk node tanpa `taken_at`**
  - Uji agar node parsial tanpa `taken_at`/`taken_at_timestamp` tidak otomatis dianggap tanggal hari ini (`new Date()`), dan `mergePosts` memperbarui data post jika node berikutnya memiliki `taken_at` atau resolusi gambar lebih lengkap.
- [x] **Buat unit test deteksi login wall / sesi IG kedaluwarsa & batas zona waktu WITA (`UTC+8`)**
  - Uji deteksi redirect `/accounts/login/` atau modal login agar mengembalikan pesan error yang jelas (`NEEDS_LOGIN_COOKIE`), serta uji batas bulan untuk post di awal/akhir bulan pada zona waktu `Asia/Makassar (UTC+8)`.

### 0.2 Perbaikan Scraper & Pagination Bulanan (`src/lib/adapters/ig-fetcher.ts`)
- [x] **Perbaiki kondisi berhenti scroll (*stop condition*) agar tidak terhenti oleh *pinned post***
  - Saat ini `hasOlderThanMonthStart` memakai `interceptedPosts.some((p) => p.publishedAt < monthRange.start)` dan DOM fallback langsung `break` pada post pertama yang `< monthRange.start`.
  - Ubah logika agar hanya berhenti jika **batch terbaru / beberapa post kronologis berturut-turut di bagian bawah** sudah lebih lama dari `monthRange.start` (abaikan *pinned post* di awal grid).
- [x] **Jangan fallback `publishedAt` ke `new Date()` saat `taken_at` hilang & perbaiki `mergePosts`**
  - Di `extractPublishedAt()`, jangan samakan timestamp kosong dengan `new Date()` untuk node GraphQL/script yang tidak lengkap; abaikan atau tandai tidak bertanggal agar tidak salah masuk ke bulan berjalan.
  - Perbarui `mergePosts()` agar menggabungkan/mengganti entry yang sudah ada jika payload berikutnya membawa `publishedAt` yang valid atau `mediaUrls` lebih lengkap/tidak ter-crop.
- [x] **Tambahkan deteksi Login Wall, perbaiki mekanisme scroll & dukung link `/reel/`**
  - Deteksi jika Instagram mengarahkan ke `/accounts/login/` atau memunculkan modal login saat scroll (tampilkan pesan diagnostik jelas agar user memperbarui `ig_session_cookie` di Settings).
  - Perbaiki pemicu lazy-load saat scroll (mis. `scrollIntoView` pada item grid terakhir + tunggu response GraphQL `graphql/query` / `/api/v1/` selain `window.scrollTo`), serta naikkan toleransi `MAX_STAGNANT_SCROLLS` / `MAX_MONTH_SCROLL_ITERATIONS` jika perlu.
  - Sertakan selector `a[href*="/reel/"]` pada fallback DOM scraping (saat ini hanya `a[href*="/p/"]`).

### 0.3 Sinkronisasi Zona Waktu, Eksekusi Background & Diagnostik (`month-filter.ts`, `ig-sync.service.ts`, `/api/instagram/sync`)
- [x] **Sesuaikan batas bulan (`parseMonthRange`) dengan zona waktu `Asia/Makassar` (`UTC+8`)**
  - Saat ini `parseMonthRange` memakai `Date.UTC(...)`, sehingga post tanggal 1 pukul `00:00–07:59 WITA` masuk ke bulan sebelumnya. Gunakan offset `UTC+8` (atau helper zona waktu konsisten) untuk filter bulan dan `formatDateKey`.
- [x] **Hindari HTTP timeout pada sync bulk 1 bulan (`POST /api/instagram/sync`)**
  - Saat ini `POST /api/instagram/sync` menunggu seluruh proses Playwright scroll + download puluhan gambar selesai dalam 1 request HTTP sinkron, sehingga rentan timeout di browser/server.
  - Jalankan `syncNow()` di background (atau kembalikan status `started: true` segera) dan biarkan UI `/instagram` melakukan polling status `syncRunning` + progres download dari `/api/instagram/posts` / `/api/logs`.
- [x] **Tambahkan log diagnostik detail pada `ActivityLog` & ringkasan UI saat 0 post terunduh**
  - Catat jumlah total post ter-intercept, rentang tanggal tertua–termuda yang ditemukan, apakah terkena login wall, dan alasan post dilewati/tidak cocok bulan target agar mudah ditelusuri jika hasil download kosong.

---

## 1. Prioritas Perbaikan Utama — Scraper & Downloader Per Bulan + Deduplikasi

> **Catatan eksekusi:** Kerjakan bagian **Pengujian (Test-First)** terlebih dahulu sebelum mengubah kode implementasi.

### 1.1 Pengujian Terlebih Dahulu (Test-First)
- [x] **Buat unit test filter & batas bulan (`YYYY-MM`)**
  - Uji parsing dan boundary tanggal awal–akhir bulan (mis. `2026-12-01T00:00:00` s.d. `2026-12-31T23:59:59` sesuai zona waktu target) serta kondisi berhenti (*stop condition*) saat post lebih lama dari awal bulan.
- [x] **Buat unit test deduplikasi tanggal & konten sama**
  - Uji skenario skip download jika: (a) `IgPost` berstatus `DOWNLOADED` dan file `.jpg` fisik masih ada di `storage/downloads/YYYY-MM/`, (b) sudah ada file di tanggal yang sama (`YYYYMMDD`) dengan konten/hash `SHA-256` atau fingerprint caption yang sama.
  - Uji skenario tetap download jika: (a) ada 2 post berbeda pada tanggal yang sama, (b) record DB ada tetapi file fisik di disk hilang.
- [x] **Buat integration test `IgSyncService` mode per bulan (`src/lib/__tests__/`)**
  - Mock `IIgFetcherAdapter` dengan daftar post lintas beberapa bulan (termasuk post `IMAGE`, `CAROUSEL` multi-slide, dan duplikat), lalu verifikasi hanya seluruh gambar pada bulan target yang diproses dan duplikat dilewati (`skippedCount`).
- [x] **Buat test validasi API `POST /api/instagram/sync`**
  - Uji request payload `{ mode: "month", month: "2026-12" }` (valid) dan format bulan tidak valid (harus mengembalikan HTTP `400`).
- [x] **Buat test penghapusan post/file & download ulang (`DELETE` & `retry`/`force`)**
  - Uji `DELETE /api/instagram/posts/[id]` menghapus file `.jpg` di `storage/` sekaligus record `IgPost`/`IgMediaFile` di DB, serta tetap sukses jika file fisik sudah hilang (`ENOENT`).
  - Uji `retryPostDownload()` dan `syncNow({ force: true })` mengunduh ulang post yang sebelumnya `DOWNLOADED` atau file fisiknya terhapus, tanpa menyisakan file yatim.

### 1.2 Perbaikan Scraper & Adapter Instagram (`PlaywrightIgFetcher`)
- [x] **Tambahkan opsi `month` di kontrak `IgFetchOptions` (`src/lib/adapters/types.ts`)**
  - Dukung parameter opsional `month?: string` (`YYYY-MM`) selain `limit`, sehingga caller bisa memilih mode ambil terbaru atau ambil satu bulan penuh.
- [x] **Dukung pagination/scroll penuh per bulan di `src/lib/adapters/ig-fetcher.ts`**
  - Hapus batas keras `Math.min(options.limit, 30)` saat mode `month` aktif.
  - Lakukan auto-scroll & intercept response GraphQL/timeline secara bertahap sampai seluruh post dalam bulan `YYYY-MM` terambil (berhenti otomatis ketika timestamp post sudah melewati awal bulan target atau tidak ada halaman berikutnya).
  - Pastikan seluruh gambar (`IMAGE`, semua slide `CAROUSEL`, dan thumbnail `VIDEO` sesuai pengaturan) pada bulan tersebut ikut dikembalikan.
  - Pastikan `ig_session_cookie` disuntikkan ke `browser.newContext()` agar pagination profil tidak terblokir login wall.

### 1.3 Deduplikasi Download & Pengecekan File/Konten (`IgSyncService` & Storage)
- [x] **Verifikasi keberadaan file fisik & tanggal di `src/lib/services/ig-sync.service.ts` dan `src/lib/storage.ts`**
  - Selain mengecek `existing.fetchStatus === "DOWNLOADED"` di DB, cek apakah file `.jpg` terkait (`resolveStoragePath(filePath)`) benar-benar ada di disk; hanya skip jika file fisik valid tersedia.
  - Tambahkan pengecekan file di tanggal yang sama (`downloads/YYYY-MM/YYYYMMDD_*`) dan perbandingan konten sebelum menyimpan/mengunduh ulang.
- [x] **Deteksi konten gambar yang sama (Content Hash / Fingerprint)**
  - Hitung hash `SHA-256` dari buffer gambar hasil `processImageToJpg` (atau simpan `contentHash` pada model `IgMediaFile` di `prisma/schema.prisma`) untuk mendeteksi gambar/konten identik di tanggal tersebut atau post lain agar tidak diunduh/disimpan berulang kali.
  - Tetap izinkan download jika di tanggal yang sama terdapat post/berita lain dengan konten gambar yang berbeda.

### 1.4 API & UI Pemilihan Bulan (`Sync Per Bulan`)
- [x] **Perbarui endpoint `POST /api/instagram/sync` (`src/app/api/instagram/sync/route.ts`)**
  - Terima body JSON opsional `{ mode?: "recent" | "month", month?: string }` dengan validasi Zod format `YYYY-MM`, lalu teruskan ke `igSyncService.syncNow()`.
- [x] **Tambahkan kontrol pilihan bulan di halaman `/instagram` (`src/app/instagram/page.tsx`)**
  - Tambahkan pilihan mode sync ("Terbaru" vs "Per Bulan") beserta input bulan (`YYYY-MM`) di samping tombol Sync IG, serta tampilkan jumlah ditemukan, diunduh, dilewati (sudah ada/konten sama), dan gagal pada ringkasan hasil.

### 1.5 Penghapusan Post/File & Download Ulang (Re-download)
- [x] **Tambahkan endpoint `DELETE /api/instagram/posts/[id]` (`src/app/api/instagram/posts/[id]/route.ts`)**
  - Hapus semua file `.jpg` terkait di `storage/downloads/` menggunakan `resolveStoragePath()` (abaikan `ENOENT` jika file sudah dihapus manual dari disk).
  - Hapus record `IgPost` dari database (cascade ke `IgMediaFile` dan `BpsPublishJob`; tambahkan guard/opsi konfirmasi jika `BpsPublishJob` berstatus `PUBLISHED`) dan catat ke `ActivityLog`.
- [x] **Tambahkan tombol hapus & konfirmasi di halaman `/instagram` (`src/app/instagram/page.tsx`)**
  - Sediakan tombol hapus per item (dan opsional hapus per bulan / terpilih) agar user tidak perlu menghapus file di `storage/` dan DB secara manual.
- [x] **Perbaiki alur download ulang (`retryPostDownload` & opsi `force`)**
  - Perbarui `retryPostDownload()` di `src/lib/services/ig-sync.service.ts` agar tidak terbatas pada `limit: 20` post terbaru (cari berdasarkan bulan `post.publishedAt` atau fetch langsung `post.permalink`), dan bersihkan file `.jpg` lama di disk sebelum menyimpan ulang.
  - Tambahkan opsi `force?: boolean` pada `POST /api/instagram/sync` dan `IgSyncService.syncNow()` untuk mengunduh ulang semua post pada bulan target meskipun sudah berstatus `DOWNLOADED`.
  - Pastikan pengecekan duplikat konten (`SHA-256` / tanggal) mengabaikan record yang file fisiknya sudah tidak ada di disk sehingga penghapusan file di `storage/` tidak terblokir saat sync ulang.

---

## 2. Bug Kritis & Sinkronisasi Logika (Prioritas Tinggi)

- [x] **Perbaiki hasil download gambar Instagram yang ter-crop (`640×640`) agar mengunduh gambar penuh (*full-resolution*)**
  - **Root cause**: Saat ini seluruh file di `storage/downloads/` tercatat berukuran `640×640` karena `PlaywrightIgFetcher` (`src/lib/adapters/ig-fetcher.ts`) jatuh ke fallback DOM scraping dan mengambil `meta[property="og:image"]` (yang oleh Instagram selalu disajikan sebagai thumbnail kotak ter-crop `640×640`) atau `article img[src]` resolusi rendah.
  - **Perbarui intersepsi API/GraphQL modern di `src/lib/adapters/ig-fetcher.ts`**: Tambahkan parsing struktur respons Instagram terbaru (`xdt_api__v1__feed__user_timeline_graphql_connection`, `xdt_api__v1__media__shortcode__web_info`, `image_versions2.candidates`, `carousel_media`, dan JSON tertanam di `<script type="application/json">`) untuk mengambil URL gambar dengan resolusi terbesar (*original aspect ratio*, bukan `thumbnail_src` / `s640x640`).
  - **Perbaiki fallback DOM scraping di `PlaywrightIgFetcher`**:
    - Jangan prioritaskan `meta[property="og:image"]` jika gambar konten asli tersedia; tunggu elemen media post termuat penuh.
    - Ambil kandidat URL resolusi tertinggi dari atribut `srcset` pada `img` konten utama (saring avatar/ikon kecil serta thumbnail kotak `s640x640`/`c0.` bila versi penuh tersedia).
    - Untuk post `CAROUSEL`, ambil seluruh slide penuh (dari data JSON respons/script atau navigasi slide carousel), bukan hanya 1 thumbnail.
  - **Tambahkan verifikasi & tes di `src/lib/__tests__/`**: Pastikan parser URL gambar memilih kandidat dengan dimensi terbesar / tidak ter-crop saat tersedia `image_versions2.candidates` atau `srcset`.
  - **Sediakan alur download ulang untuk file lama yang terlanjur `640×640`**: Setelah perbaikan diterapkan, jalankan sync ulang dengan `force: true` (atau tombol hapus/unduh ulang) agar file `640×640` di `storage/downloads/` dan `IgMediaFile` tergantikan dengan versi penuh.
- [x] **Perbaiki mismatch nilai `ig_video_handling` (`SKIP` vs `SKIP_VIDEO`)**
  - `src/app/api/settings/route.ts` dan `src/app/settings/page.tsx` menyimpan nilai `"SKIP"`, sedangkan `src/lib/services/ig-sync.service.ts` (`syncNow` & `retryPostDownload`) mengecek `videoHandling !== "SKIP_VIDEO"`. Akibatnya opsi skip video tidak pernah berjalan.
- [x] **Gunakan `ig_session_cookie` di `PlaywrightIgFetcher`**
  - Pengaturan `ig_session_cookie` sudah disimpan terenkripsi melalui `/api/settings`, tetapi `src/lib/adapters/ig-fetcher.ts` belum membaca dan menyuntikkan cookie tersebut ke `browser.newContext()`, sehingga fetch Instagram masih rentan terkena login wall / rate limit.
- [x] **Jalankan `reloadScheduler()` otomatis saat server startup**
  - Saat ini `reloadScheduler()` (`src/lib/services/scheduler.ts`) hanya dipanggil ketika `PUT /api/settings` dijalankan. Perlu ditambahkan startup hook (mis. `src/instrumentation.ts`) agar cron job otomatis aktif kembali setelah server restart.
- [x] **Picu `bpsQueueService.processQueue()` saat sync manual dalam mode `FULL_AUTO`**
  - Di `src/lib/services/ig-sync.service.ts`, mode `FULL_AUTO` membuat job dengan status `QUEUED_FOR_UPLOAD`, tetapi `syncNow()` tidak memanggil `bpsQueueService.processQueue()` (hanya `runScheduledPipeline()` yang memanggilnya). Akibatnya sync manual membuat antrean tertahan.

---

## 3. Tahap 1 — Pengambilan & Manajemen Konten Instagram

- [ ] **Tambahkan Adapter Instagram Graph API**
  - Saat ini baru tersedia `PlaywrightIgFetcher`. Perlu implementasi adapter resmi Instagram Graph API (untuk akun bisnis/Meta token) sebagai opsi utama/alternatif yang lebih stabil.
- [ ] **Tambahkan Incremental Sync & Filter Rentang Tanggal**
  - Tambahkan opsi filter tanggal (`since` / `until`) pada sync manual dan pelacakan cursor `published_at` / `ig_post_id` terakhir agar proses sync lebih efisien.
- [x] **Tambahkan Fitur Hapus Post & Pembersihan File `.jpg` Lokal**
  - Sediakan aksi hapus item di halaman `/instagram` beserta penghapusan file `.jpg` terkait di `storage/downloads/` agar tidak menyisakan file yatim (*orphan files*).
- [x] **Tambahkan Fitur Hapus Massal (Bulk Delete & Hapus Semua) untuk File yang Sudah Di-download**
  - Sediakan endpoint API (misal `POST /api/instagram/posts/bulk-delete` atau `DELETE /api/instagram/posts`) yang mendukung penghapusan berdasarkan daftar `ids` terpilih, per bulan (`YYYY-MM`), maupun **hapus semua** seluruh post & file `.jpg` yang sudah diunduh di `storage/downloads/` (beserta record `IgPost`/`IgMediaFile` dan guard/opsi konfirmasi untuk post yang sudah `PUBLISHED`).
  - Di halaman `/instagram` (`src/app/instagram/page.tsx`), tambahkan checkbox seleksi multi-item + tombol **"Pilih Semua"**, **"Hapus Terpilih"**, dan **"Hapus Semua"** dengan dialog konfirmasi yang jelas serta ringkasan jumlah file/post yang terhapus.
  - Tambahkan unit/integration test di `src/lib/__tests__/` untuk memastikan seluruh file fisik di `storage/downloads/` dan record DB terhapus bersih tanpa error jika ada file fisik yang sudah hilang (`ENOENT`).

---

## 4. Tahap 2 — Kurasi & Auto-Upload Web BPS

- [ ] **Sesuaikan `PlaywrightBpsUploadAdapter` dengan Portal Admin Web BPS Asli**
  - Saat ini `src/lib/adapters/bps-uploader.ts` masih memakai selector HTML generik (`input[name="title"]`, `textarea[name="content"]`, dll.) dan langsung menganggap upload sukses setelah klik tombol submit tanpa memverifikasi hasil publish (pesan sukses / validasi error / URL berita terbit).
  - Tambahkan verifikasi status publish yang akurat serta konfigurasi selector/URL halaman tambah berita jika diperlukan.
- [ ] **Simpan & Gunakan Ulang Session/Cookies Login Web BPS**
  - `PlaywrightBpsUploadAdapter` saat ini membuka `newContext()` baru dan login ulang untuk setiap item upload. Simpan `storageState`/cookies agar tidak login berulang kali pada setiap job.
- [ ] **Dukungan Multi-Gambar (Carousel) saat Upload ke Web BPS**
  - `PlaywrightBpsUploadAdapter` dan `ApiBpsUploadAdapter` saat ini hanya mengunggah `primaryImagePath` dan mengabaikan `additionalImagePaths`.
- [x] **Implementasikan Auto-Retry Otomatis dengan Exponential Backoff**
  - `BpsQueueService` (`src/lib/services/bps-queue.service.ts`) sudah memiliki `MAX_RETRIES = 3`, tetapi saat gagal status langsung diubah menjadi `FAILED_UPLOAD` sehingga tidak dicoba ulang otomatis. Tambahkan penjadwalan retry otomatis untuk error jaringan/timeout/5xx sebelum menandai gagal permanen.

---

## 5. Keamanan, Autentikasi & Manajemen Akses

- [x] **Terapkan Role-Based Access Control (`ADMIN` vs `OPERATOR`)**
  - `requireAuth()` di `src/lib/auth.ts` baru mengecek status login. Batasi akses pengaturan kredensial & konfigurasi sistem sensitif (`/api/settings`, manajemen user) khusus untuk role `ADMIN`.
- [x] **Tambahkan Proteksi Rute Server-Side (Proxy / Auth Guard)**
  - Saat ini halaman seperti `/dashboard`, `/instagram`, `/upload-queue`, `/logs`, dan `/settings` baru redirect ke `/login` di client-side setelah API mengembalikan `401`. Tambahkan guard di level server/proxy agar halaman terproteksi sebelum dirender.
- [ ] **Tambahkan Halaman/API Manajemen User**
  - Saat ini akun admin/operator hanya dibuat lewat `prisma/seed.ts`. Perlu UI & endpoint CRUD user (tambah user, ubah role, reset password).

---

## 6. UI/UX, Notifikasi & Operasional

- [x] **Tampilkan Identitas User Login di `Topbar`**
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
