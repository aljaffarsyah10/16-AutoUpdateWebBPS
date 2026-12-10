# Todo Tahap 1 — Pengambilan Konten Instagram, Keamanan & Operasional

Daftar pekerjaan **Tahap 1** (scraper/downloader Instagram, manajemen file lokal, keamanan/RBAC, operasional, dan pengujian umum).
Untuk pekerjaan **Tahap 2** (kurasi bilingual, antrean, dan auto-upload ke portal Web BPS `web-be.apps.bps.go.id/berita/create`), lihat [`todo-tahap2.md`](todo-tahap2.md).

---

## 0B. Audit Lanjutan Sync IG (>10 & Per Bulan) + Perbaikan Warning LCP Image (Prioritas Mendesak)

### Analisis Tambahan
1. **Endpoint GraphQL modern Instagram (`/api/graphql`) & banner/modal login saat scroll (`src/lib/adapters/ig-fetcher.ts`)**:
   - Intersepsi response saat ini baru mencocokkan `web_profile_info`, `graphql/query`, dan `/api/v1/`. Pada beberapa versi web Instagram (Polaris/XDT), pagination profil dikirim ke `/api/graphql` sehingga batch halaman ke-2 dst. terlewat oleh `page.on("response")` maupun `waitForScrollPagination()`.
   - Saat scroll tanpa login (atau cookie kedaluwarsa), Instagram sering memunculkan modal/banner login (`div[role="dialog"]` dengan tombol close) atau menghentikan pagination di ~12 post awal (~10 post non-video jika `ig_video_handling = SKIP`).
   - Pengambilan `script[type="application/json"]` saat ini hanya dijalankan jika `interceptedPosts.length === 0`; menggabungkannya via `mergePosts()` secara konsisten membantu memastikan post yang hanya tersedia di SSR `<script>` ikut terambil.
2. **Warning LCP Next.js `<Image>` di `/instagram` (`src/app/instagram/page.tsx`)**:
   - Terminal/browser menampilkan peringatan: `Image with src "/api/media/..." was detected as the Largest Contentful Paint (LCP). Please add the loading="eager" property if this image is above the fold.`
   - Komponen `<Image>` pada kartu galeri di `src/app/instagram/page.tsx` (baris `980`) belum menyertakan `loading="eager"` untuk gambar *above the fold* (mis. 4–8 item pertama di grid).

### Rencana Detail Pekerjaan

#### 0B.1 Pengujian Terlebih Dahulu (Test-First)
- [x] **Buat unit test pencocokan URL API/GraphQL Instagram (`isIgTimelineResponseUrl`)**
  - Uji bahwa URL `web_profile_info`, `graphql/query`, `/api/graphql`, dan `/api/v1/` semuanya terdeteksi sebagai payload timeline IG yang harus di-intercept dan ditunggu saat scroll.
- [x] **Buat unit test penanganan modal/overlay non-blocking vs login wall penuh**
  - Uji bahwa halaman profil dengan post yang masih termuat tidak langsung gagal oleh teks footer/banner `"Log in"`, sementara redirect `/accounts/login/` atau form login penuh tetap terdeteksi sebagai `NEEDS_LOGIN_COOKIE`.

#### 0B.2 Perbaikan Intersepsi & Scroll Pagination IG (`src/lib/adapters/ig-fetcher.ts`)
- [x] **Dukung `/api/graphql` pada `page.on("response")` dan `waitForScrollPagination()`**
  - Ekstrak helper `isIgTimelineResponseUrl(url)` agar seluruh varian endpoint pagination Instagram (`/graphql/query`, `/api/graphql`, `/api/v1/`, `web_profile_info`) ikut di-intercept dan ditunggu.
- [x] **Gabungkan SSR `<script type="application/json">` dan perkuat mekanisme scroll**
  - Selalu cek & `mergePosts()` dari `script[type="application/json"]` setelah halaman profil dimuat (tidak hanya saat `interceptedPosts.length === 0`).
  - Pada `scrollProfileGrid()`, tambahkan upaya menutup modal popup opsional (`div[role="dialog"] button[aria-label="Close"]` / `Tutup`) bila menutupi viewport, lalu jalankan `scrollIntoView`, `window.scrollTo`, `page.keyboard.press("End")`, dan `page.mouse.wheel(0, 1400)`.
  - Pastikan logika `recent` dan `month` mengembalikan hasil terurut kronologis terbaru (`publishedAt` desc) saat memotong `slice(0, limit)` agar tidak ada post penting yang terpotong bila response datang tidak berurutan.

#### 0B.3 Perbaikan Warning LCP `<Image>` (`src/app/instagram/page.tsx`)
- [x] **Tambahkan `loading="eager"` pada gambar *above the fold* di galeri `/instagram`**
  - Pada `src/app/instagram/page.tsx` (`filteredPosts.map((post, index) => ...)`), set `loading={index < 8 ? "eager" : "lazy"}` pada `<Image>` kartu galeri agar gambar LCP di atas lipatan (*above the fold*) tidak memicu warning Next.js.
  - Cek juga `<Image>` di `src/components/instagram/CarouselPreviewModal.tsx`, `src/components/upload-queue/ArticleCuratorDrawer.tsx`, dan `src/app/logs/page.tsx` apakah ada gambar *above the fold* lain yang membutuhkan `loading="eager"`.

#### 0B.4 Verifikasi
- [x] **Jalankan `npm run typecheck` dan `npm test`**
- [ ] **Uji manual di browser**: pastikan warning LCP hilang di terminal saat membuka `/instagram`, dan cek hasil `ActivityLog` / ringkasan sync untuk mode `Terbaru` (>10 konten) serta mode `Per Bulan`.

---

## 0A. Perbaikan Limit Konten Terbaru (Stuck di 10–12 Saat Setting 50) & Download Bulk 1 Bulan (Prioritas Mendesak)

### Analisis Penyebab (Root Cause)
1. **Mode `recent` tidak pernah melakukan scroll & di-cap maksimal 30 (`src/lib/adapters/ig-fetcher.ts`)**:
   - Baris `800-802` membatasi `limit` dengan `Math.min(options.limit, 30)`, padahal Settings (`src/app/api/settings/route.ts`) mengizinkan `ig_fetch_limit` hingga `50`.
   - Baris `868-915` dan `918-960` hanya menjalankan loop scroll ketika `monthRange` aktif (`mode === "month"`). Pada mode `recent`, setelah halaman profil awal dimuat (~10–12 post pertama dari `web_profile_info` / `<script>` / DOM awal), scraper langsung mengembalikan `interceptedPosts.slice(0, limit)` tanpa pernah scroll untuk mengambil post ke-13 s.d. ke-50. Akibatnya, jika 10–12 post awal sudah pernah diunduh, tidak ada post baru yang terambil meskipun setting sudah diubah ke `50`.
2. **Download bulk 1 bulan (`mode === "month"`) berhenti terlalu cepat / gagal memuat halaman berikutnya**:
   - **Race condition parsing response**: `page.on("response", ...)` memanggil `await response.json()` secara asinkron sementara loop scroll hanya menunggu `waitForTimeout(SCROLL_WAIT_MS)` (2000ms), sehingga `interceptedPosts.length` dan `newBatchPosts` sering dicek sebelum payload GraphQL selesai diparse.
   - **Stop condition terlalu agresif (`slice(3)`)**: Baris `890-893` menghentikan scroll jika `interceptedPosts.slice(3).filter((p) => p.publishedAt < monthRange.start).length >= 3` tanpa mengurutkan atau memvalidasi urutan kronologis batch terbaru, sehingga berisiko berhenti prematur saat ada post tidak urut/pinned atau saat memilih bulan tertentu.
   - **Pemicu lazy-load & deteksi mentok tanpa login**: Scroll hanya mengandalkan `scrollIntoView` + `window.scrollTo` dengan `MAX_STAGNANT_SCROLLS = 4`. Tanpa `ig_session_cookie` yang valid, Instagram sering memutus pagination setelah ~12 post pertama tanpa memunculkan halaman `/accounts/login/`, sehingga scroll mentok dan hasil bulan target kosong (`0` post).
3. **Batas tampilan API `/api/instagram/posts` default 50 (`src/app/api/instagram/posts/route.ts`) & timezone `selectedMonth`**:
   - `src/app/instagram/page.tsx` memanggil `/api/instagram/posts` tanpa parameter `limit` sehingga hanya menampilkan 50 post terbaru, dan `selectedMonth` memakai `new Date().toISOString().slice(0, 7)` (UTC, bukan WITA `UTC+8`).

### Rencana Detail Pekerjaan

#### 0A.1 Pengujian Terlebih Dahulu (Test-First)
- [x] **Buat unit test pagination mode `recent` hingga limit 50**
  - Uji helper/alur scroll mode `recent` agar tidak berhenti di ~10–12 post awal dan tidak membatasi `limit` ke `30` saat `ig_fetch_limit` bernilai `50`.
- [x] **Buat unit test sinkronisasi parsing response asinkron & kondisi berhenti mode `month`**
  - Uji bahwa loop scroll menunggu seluruh response GraphQL/API yang sedang diproses selesai sebelum mengevaluasi kondisi berhenti, serta tidak berhenti prematur oleh *pinned post* atau urutan node non-kronologis.
- [x] **Buat test `GET /api/instagram/posts` dengan `limit` > 50 / pagination**
  - Uji bahwa endpoint dapat mengembalikan lebih dari 50 post saat diminta UI untuk kebutuhan hasil bulk 1 bulan atau setting 50.

#### 0A.2 Perbaikan Scraper Mode `recent` (`src/lib/adapters/ig-fetcher.ts`)
- [x] **Hapus batas keras `Math.min(options.limit, 30)`**
  - Gunakan `Math.max(1, Math.min(options.limit, 50))` (atau sesuai batas maksimal Settings) pada `PlaywrightIgFetcher.fetchRecentPosts()`.
- [x] **Tambahkan loop scroll untuk mode `recent` (jalur API interception & DOM fallback)**
  - Saat `!monthRange` dan `interceptedPosts.length < limit`, lakukan scroll bertahap hingga `interceptedPosts.length >= limit`, mencapai `MAX_STAGNANT_SCROLLS`, atau terkena login wall.
  - Terapkan hal yang sama pada jalur fallback DOM scraping (`postLinks.length < limit`) sebelum melakukan `postLinks.slice(0, limit)`.

#### 0A.3 Perbaikan Scraper Mode `month` / Download Sebulan (`src/lib/adapters/ig-fetcher.ts`)
- [x] **Sinkronkan `page.on("response")` dengan loop scroll**
  - Simpan daftar promise dari handler `page.on("response")` (`pendingResponses`) dan tunggu (`Promise.allSettled`) setelah setiap aksi scroll + tunggu response jaringan (`waitForResponse` untuk `graphql/query` atau `/api/v1/` dengan fallback timeout), agar `interceptedPosts` sudah ter-update sebelum evaluasi stop condition.
- [x] **Perbaiki kondisi berhenti scroll bulanan (`shouldStopMonthScroll`)**
  - Hapus pengecekan `interceptedPosts.slice(3).filter(...) >= 3` yang rentan berhenti prematur pada array tidak terurut; andalkan evaluasi `newBatchPosts` yang masuk setelah scroll atau batch kronologis terbaru di bagian bawah feed.
- [x] **Perkuat mekanisme scroll & diagnostik pagination terhenti**
  - Kombinasikan `scrollIntoView`, `window.scrollTo`, dan `page.mouse.wheel(0, 1200)` agar memicu IntersectionObserver / lazy-load Instagram dengan lebih andal.
  - Catat alasan berhenti (`stopReason`, ada/tidaknya `ig_session_cookie`, total scroll, jumlah post ter-intercept) ke `IgFetchDiagnostics` agar jika Instagram memutus pagination di ~12 post karena sesi belum login, pesan error/log di UI langsung menjelaskan penyebabnya.

#### 0A.4 Sinkronisasi Service, API & UI (`/instagram`)
- [x] **Tampilkan diagnostik detail `IgSyncService` (`src/lib/services/ig-sync.service.ts`)**
  - Sertakan `stopReason` dan status ketersediaan `ig_session_cookie` pada pesan `ActivityLog` / ringkasan sync ketika jumlah post ter-intercept lebih sedikit dari `limit` atau `0` post cocok untuk bulan target.
- [x] **Dukung tampilan >50 konten di `/api/instagram/posts` & `/instagram` (`src/app/instagram/page.tsx`)**
  - Tingkatkan batas maksimum/pagination di `GET /api/instagram/posts` dan `fetchPosts()` (mis. dukung `limit=100` atau `page`/`limit` selector) agar seluruh konten hasil download 50 terbaru maupun 1 bulan penuh terlihat di UI.
- [x] **Perbaiki default `selectedMonth` ke zona waktu WITA (`UTC+8`) di `src/app/instagram/page.tsx`**
  - Hitung default `YYYY-MM` berdasarkan offset `Asia/Makassar (UTC+8)` agar konsisten dengan `month-filter.ts`.

#### 0A.5 Verifikasi Akhir
- [x] **Jalankan unit & integration test** (`npm test` & `npm run typecheck`)
- [ ] **Uji sync langsung di browser/runtime terhadap akun IG target**
  - Uji skenario: (a) setting `ig_fetch_limit = 50` mode `Terbaru`, dan (b) mode `Per Bulan` pada bulan berjalan & bulan sebelumnya (pastikan `ig_session_cookie` aktif di Settings jika akun/pagination IG dibatasi).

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

> Seluruh daftar pekerjaan Tahap 2 (pemetaan form `web-be.apps.bps.go.id/berita/create`, kurasi bilingual ID/EN, `storageState` session reuse, `PlaywrightBpsUploadAdapter`, dan auto-retry `BpsQueueService`) dipusatkan di [`todo-tahap2.md`](todo-tahap2.md).
> *(Catatan: item lama "Dukungan Multi-Gambar (Carousel) saat Upload ke Web BPS" dihapus karena form `input#foto` di portal target hanya menerima 1 file foto dan UI kurasi sudah mendukung pemilihan 1 slide utama.)*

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
- [x] **Kebijakan Retensi & Pembersihan Storage**
  - Ditambahkan `cleanupOldStorageFiles()` (`src/lib/services/storage-retention.service.ts`), endpoint `POST /api/settings/cleanup-storage` (`ADMIN`), dan unit test `storage-retention.test.ts` untuk membersihkan `storage/error-screenshots/` lama.

---

## 7. Pengujian (Testing)

- [x] **Unit & Integration Test Inti (`src/lib/__tests__/`)**
  - Sudah tersedia 14 file test (`123` test lolos) yang mencakup `crypto`, `storage`, `caption-parser`, `image-processor`, `IgSyncService`, `BpsQueueService`, `PlaywrightBpsUploadAdapter`, `ig-fetcher`, `bps-berita-checker`, `bps-extension-sync`, `storage-retention`, `auth` RBAC, `proxy`, dan `bulk-delete`.
- [ ] **Tambahkan E2E Playwright Test untuk Alur UI**
  - Tambahkan test E2E Playwright untuk alur login, sinkronisasi di `/instagram`, kurasi di `/upload-queue`, dan pengaturan di `/settings`.

---

## 8. Peningkatan Lanjutan Tahap 1 (Kualitas, Keandalan & UX)

- [ ] **Persistensi mode tampilan `/instagram` (`localStorage`) & navigasi cepat per bulan**
  - Simpan pilihan saklar **Standar** vs **Per Bulan (Ringkas)** di `localStorage` agar tetap bertahan saat reload, dan tambahkan bar lompat cepat (*month jump chips*) ke setiap section bulan (`Desember 2026`, `November 2026`, dst.).
- [ ] **Tombol "Tes Sesi IG" & indikator kesehatan `ig_session_cookie`**
  - Tambahkan tombol uji di `/settings` (memeriksa apakah `ig_session_cookie` masih aktif dan mampu memuat >12 post tanpa login wall) serta tampilkan indikator status cookie IG di halaman `/instagram`.
- [ ] **UI "Bersihkan Storage Lama" di `/settings` & jadwal retensi otomatis**
  - Hubungkan endpoint `POST /api/settings/cleanup-storage` ke tombol aksi di halaman `/settings` (dengan input jumlah hari retensi) serta jalankan pembersihan otomatis secara berkala melalui `src/lib/services/scheduler.ts`.
- [ ] **Filter pencarian & badge tipe media (`IMAGE`, `CAROUSEL`, `VIDEO/REELS`) di `/instagram`**
  - Tambahkan filter cepat berdasarkan tipe media serta badge khusus `REELS/VIDEO` agar operator mudah membedakan konten foto vs cover video.
- [ ] **Sinkronisasi inkremental berbasis rentang tanggal (`since` / `until`)**
  - Tambahkan mode rentang tanggal spesifik (`YYYY-MM-DD` s.d. `YYYY-MM-DD`) pada `POST /api/instagram/sync` dan UI `/instagram` agar penarikan konten tidak selalu harus satu bulan penuh.
