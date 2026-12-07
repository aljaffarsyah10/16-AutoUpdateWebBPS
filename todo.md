# Todo Perbaikan & Pengembangan Web BPS Sitaro Sync

Daftar rencana perbaikan, bug yang ditemukan, dan fitur lanjutan yang perlu dikerjakan pada aplikasi ini (belum dieksekusi).

---

## 1. Bug Kritis & Sinkronisasi Logika (Prioritas Tinggi)

- [ ] **Perbaiki mismatch nilai `ig_video_handling` (`SKIP` vs `SKIP_VIDEO`)**
  - `src/app/api/settings/route.ts` dan `src/app/settings/page.tsx` menyimpan nilai `"SKIP"`, sedangkan `src/lib/services/ig-sync.service.ts` (`syncNow` & `retryPostDownload`) mengecek `videoHandling !== "SKIP_VIDEO"`. Akibatnya opsi skip video tidak pernah berjalan.
- [ ] **Gunakan `ig_session_cookie` di `PlaywrightIgFetcher`**
  - Pengaturan `ig_session_cookie` sudah disimpan terenkripsi melalui `/api/settings`, tetapi `src/lib/adapters/ig-fetcher.ts` belum membaca dan menyuntikkan cookie tersebut ke `browser.newContext()`, sehingga fetch Instagram masih rentan terkena login wall / rate limit.
- [ ] **Jalankan `reloadScheduler()` otomatis saat server startup**
  - Saat ini `reloadScheduler()` (`src/lib/services/scheduler.ts`) hanya dipanggil ketika `PUT /api/settings` dijalankan. Perlu ditambahkan startup hook (mis. `src/instrumentation.ts`) agar cron job otomatis aktif kembali setelah server restart.
- [ ] **Picu `bpsQueueService.processQueue()` saat sync manual dalam mode `FULL_AUTO`**
  - Di `src/lib/services/ig-sync.service.ts`, mode `FULL_AUTO` membuat job dengan status `QUEUED_FOR_UPLOAD`, tetapi `syncNow()` tidak memanggil `bpsQueueService.processQueue()` (hanya `runScheduledPipeline()` yang memanggilnya). Akibatnya sync manual membuat antrean tertahan.

---

## 2. Tahap 1 — Pengambilan & Manajemen Konten Instagram

- [ ] **Tambahkan Adapter Instagram Graph API**
  - Saat ini baru tersedia `PlaywrightIgFetcher`. Perlu implementasi adapter resmi Instagram Graph API (untuk akun bisnis/Meta token) sebagai opsi utama/alternatif yang lebih stabil.
- [ ] **Tambahkan Incremental Sync & Filter Rentang Tanggal**
  - Tambahkan opsi filter tanggal (`since` / `until`) pada sync manual dan pelacakan cursor `published_at` / `ig_post_id` terakhir agar proses sync lebih efisien.
- [ ] **Tambahkan Fitur Hapus Post & Pembersihan File `.jpg` Lokal**
  - Sediakan aksi hapus item di halaman `/instagram` beserta penghapusan file `.jpg` terkait di `storage/downloads/` agar tidak menyisakan file yatim (*orphan files*).

---

## 3. Tahap 2 — Kurasi & Auto-Upload Web BPS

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

## 4. Keamanan, Autentikasi & Manajemen Akses

- [ ] **Terapkan Role-Based Access Control (`ADMIN` vs `OPERATOR`)**
  - `requireAuth()` di `src/lib/auth.ts` baru mengecek status login. Batasi akses pengaturan kredensial & konfigurasi sistem sensitif (`/api/settings`, manajemen user) khusus untuk role `ADMIN`.
- [ ] **Tambahkan Proteksi Rute Server-Side (Proxy / Auth Guard)**
  - Saat ini halaman seperti `/dashboard`, `/instagram`, `/upload-queue`, `/logs`, dan `/settings` baru redirect ke `/login` di client-side setelah API mengembalikan `401`. Tambahkan guard di level server/proxy agar halaman terproteksi sebelum dirender.
- [ ] **Tambahkan Halaman/API Manajemen User**
  - Saat ini akun admin/operator hanya dibuat lewat `prisma/seed.ts`. Perlu UI & endpoint CRUD user (tambah user, ubah role, reset password).

---

## 5. UI/UX, Notifikasi & Operasional

- [ ] **Tampilkan Identitas User Login di `Topbar`**
  - `src/components/layout/Topbar.tsx` masih menampilkan teks statis `"Operator BPS"`. Hubungkan dengan `/api/auth/me` untuk menampilkan nama dan role user yang sedang aktif.
- [ ] **Integrasikan Notifikasi Webhook (Telegram / WhatsApp / Email)**
  - Kirim notifikasi otomatis ketika pipeline berhasil publish, gagal upload, atau berhenti karena `NEEDS_MANUAL_ACTION` (CAPTCHA/2FA/perubahan form).
- [ ] **Kebijakan Retensi & Pembersihan Storage**
  - Tambahkan mekanisme pembersihan berkala untuk file `.jpg` lama atau `storage/error-screenshots/` agar kapasitas disk server tetap terkendali.

---

## 6. Pengujian (Testing)

- [ ] **Perluas Cakupan Unit & Integration Test**
  - Test di `src/lib/__tests__/core.test.ts` saat ini baru mencakup `crypto`, `storage`, `caption-parser`, dan `image-processor`.
  - Tambahkan test untuk `IgSyncService`, `BpsQueueService`, endpoint API utama, serta test E2E Playwright untuk alur login, kurasi, dan antrean upload.
