# BPS Sitaro Content Sync

Aplikasi sinkronisasi konten otomatis dua tahap untuk **BPS Kabupaten Kepulauan Siau Tagulandang Biaro (Sitaro)**: mengambil postingan resmi Instagram `@bps_sitaro`, mengonversi media ke format `.jpg` terstandardisasi, menyediakan antarmuka kurasi redaksi, dan mempublikasikan berita secara otomatis ke portal Web BPS.

---

## 1. Ringkasan Arsitektur

Sistem ini dirancang dengan arsitektur **Two-Stage Pipeline** yang terpisah agar proses pengambilan konten dan publikasi tetap idempoten, aman, dan mudah diaudit:

### Tahap 1 — Fetch `@bps_sitaro` & Konversi `.jpg`
- **Adapter Pengambilan (`src/lib/adapters/ig-fetcher.ts`)**: Mengambil metadata postingan terbaru dari akun target `@bps_sitaro` (`IMAGE`, `CAROUSEL`, maupun `VIDEO` thumbnail).
- **Idempotency**: Setiap postingan diperiksa berdasarkan `ig_post_id` di database sehingga tidak pernah diunduh ulang secara duplikat.
- **Pemrosesan Gambar (`src/lib/services/image-processor.ts`)**: Menggunakan `sharp` untuk mengonversi seluruh gambar/slide/thumbnail ke format `.jpg` (sRGB, kualitas terkompresi sesuai batas `jpg_max_size_kb`) dan menyimpannya ke `storage/downloads/YYYY-MM/YYYYMMDD_<shortcode>_<slide_index>.jpg`.
- **Parser Caption (`src/lib/services/caption-parser.ts`)**: Membersihkan hashtag (opsional), mengekstrak judul berita otomatis dari baris pertama caption, dan menyiapkan ringkasan konten.

### Tahap 2 — Kurasi & Auto-Upload ke Web BPS
- **Mode Publikasi**:
  - **Semi-Auto (`SEMI_AUTO`)**: Postingan berstatus `READY_FOR_REVIEW` dikurasi terlebih dahulu oleh admin/operator di halaman **Antrian Upload (`/upload-queue`)** (edit judul, isi berita, kategori, dan pilih gambar utama `.jpg`), lalu diantrekan (`QUEUED_FOR_UPLOAD`).
  - **Full-Auto (`FULL_AUTO`)**: Postingan yang berhasil diunduh langsung dijadwalkan untuk diunggah ke Web BPS oleh scheduler (`node-cron` di `src/lib/services/scheduler.ts`).
- **Adapter Upload (`src/lib/adapters/bps-uploader.ts`)**:
  - `PlaywrightBpsUploadAdapter`: Otomatisasi browser headless Chromium untuk login ke CMS/Web BPS, mengisi form berita, mengunggah file `.jpg`, dan menerbitkan berita.
  - `ApiBpsUploadAdapter`: Alternatif upload via REST API Web BPS menggunakan Bearer Token.
- **Audit & Observabilitas**: Seluruh aktivitas Tahap 1 dan Tahap 2 dicatat di tabel `activity_logs` dan dapat dipantau melalui halaman **Log Aktivitas (`/logs`)**, termasuk screenshot otomatis jika terjadi kegagalan Playwright.

---

## 2. Prasyarat & Instalasi Lokal

### Prasyarat
- **Node.js** versi `20.x` atau `22.x` (disarankan Node 22 LTS)
- **npm** versi `10.x`+
- Browser **Chromium** untuk Playwright (`npx playwright install chromium`)

### Langkah Instalasi

1. **Clone repositori dan masuk ke direktori proyek:**
   ```bash
   git clone <url-repositori>
   cd 16-AutoUpdateBeritaWebBPS
   ```

2. **Install dependensi:**
   ```bash
   npm install
   npx playwright install chromium
   ```

3. **Konfigurasi file environment (`.env`):**
   Salin `.env.example` menjadi `.env`:
   ```bash
   cp .env.example .env
   ```
   Sesuaikan nilai variabel di `.env`:
   ```env
   DATABASE_URL="file:./dev.db"
   AUTH_SECRET="ganti-dengan-string-acak-minimal-32-karakter"
   APP_ENCRYPTION_KEY="ganti-dengan-64-karakter-hex-aes256"
   STORAGE_ROOT="./storage"
   DEFAULT_IG_USERNAME="bps_sitaro"
   ```
   > **Tips membuat kunci acak yang aman:**
   > ```bash
   > node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   > ```
   > Gunakan output 64 karakter hex tersebut untuk `APP_ENCRYPTION_KEY` (wajib tepat 64 karakter hex / 32 byte untuk AES-256-GCM) dan string acak lainnya untuk `AUTH_SECRET`.

4. **Generate Prisma Client, jalankan migrasi database, dan isi data awal (seed):**
   ```bash
   npx prisma generate --config prisma7.config.ts
   npx prisma migrate deploy --config prisma7.config.ts
   npm run db:seed
   ```

---

## 3. Akun Admin Default & Keamanan

Setelah menjalankan `npm run db:seed`, akun admin default berikut akan dibuat di database:

- **Email**: `admin@bpssitaro.go.id`
- **Password**: `BpsSitaro2026!`
- **Role**: `ADMIN`

> **Penting:** Segera ubah password admin atau buat akun operator baru setelah login pertama kali di lingkungan produksi.

### Keamanan Kredensial (AES-256-GCM)
- Seluruh kredensial sensitif yang disimpan melalui halaman **Pengaturan (`/settings`)** — seperti `bps_password`, `bps_api_token`, dan `ig_session_cookie` — dienkripsi di sisi server menggunakan algoritma **AES-256-GCM** (`src/lib/crypto.ts`) dengan kunci dari `APP_ENCRYPTION_KEY`.
- Nilai terenkripsi disimpan dalam format `<iv_hex>:<authTag_hex>:<ciphertext_hex>` di tabel `system_settings`.
- Kredensial tidak pernah dikirim dalam bentuk plaintext ke browser/client; proses dekripsi hanya dilakukan di server-side adapter saat menjalankan sinkronisasi atau upload.
- Jangan pernah mengubah `APP_ENCRYPTION_KEY` setelah menyimpan kredensial di database, karena data terenkripsi sebelumnya tidak akan dapat didekripsi.

---

## 4. Cara Menjalankan

```bash
# Menjalankan server development (http://localhost:3000)
npm run dev

# Menjalankan unit test
npm test

# Memeriksa tipe TypeScript
npm run typecheck

# Memeriksa aturan ESLint
npm run lint

# Membangun aplikasi untuk produksi
npm run build

# Menjalankan aplikasi hasil build
npm run start
```

---

## 5. Deployment Produksi Menggunakan Docker Compose

Proyek ini menyediakan `Dockerfile`, `.dockerignore`, dan `docker-compose.yml` untuk deployment di VPS atau server lokal berbasis container.

### Langkah Deployment

1. **Siapkan file `.env` produksi** di server (di direktori yang sama dengan `docker-compose.yml`).
   Pastikan `DATABASE_URL` mengarah ke folder yang dipetakan ke volume persisten, misalnya:
   ```env
   DATABASE_URL="file:/app/prisma/dev.db"
   AUTH_SECRET="<isi-secret-aman>"
   APP_ENCRYPTION_KEY="<isi-64-hex-char>"
   STORAGE_ROOT="/app/storage"
   DEFAULT_IG_USERNAME="bps_sitaro"
   ```

2. **Build dan jalankan container:**
   ```bash
   docker compose up -d --build
   ```

3. **Jalankan migrasi & seed database di dalam container (saat instalasi pertama):**
   ```bash
   docker compose exec bps-sitaro-sync npx prisma migrate deploy --config prisma7.config.ts
   docker compose exec bps-sitaro-sync npm run db:seed
   ```

4. **Verifikasi layanan berjalan:**
   - Buka `http://<ip-server>:3000`
   - Periksa log container jika diperlukan:
     ```bash
     docker compose logs -f bps-sitaro-sync
     ```

### Volume Persisten
`docker-compose.yml` memetakan dua volume utama agar data tidak hilang saat container di-rebuild:
- `./storage:/app/storage` — menyimpan seluruh file `.jpg` hasil unduhan (`storage/downloads/`) dan screenshot error (`storage/error-screenshots/`).
- `./prisma:/app/prisma` — menyimpan file database SQLite (`dev.db`) dan riwayat migrasi.

---

## 6. Pemeliharaan Selector Web BPS & Troubleshooting

### A. Pemeliharaan Selector Web BPS (`src/lib/adapters/bps-uploader.ts`)
Portal Web BPS dapat mengalami pembaruan tampilan/HTML sewaktu-waktu. Jika proses auto-upload Playwright gagal dengan kode error `SELECTOR_NOT_FOUND`, perbarui selector CSS pada class `PlaywrightBpsUploadAdapter` di file `src/lib/adapters/bps-uploader.ts`:

- **Form Login** (sekitar baris 258–271):
  - Input username/email: `'input[name="username"], input[name="email"], input[type="email"]'`
  - Input password: `'input[name="password"], input[type="password"]'`
  - Tombol submit: `'button[type="submit"], input[type="submit"]'`
- **Form Berita** (sekitar baris 287–328):
  - Input judul: `'input[name="title"], input[name="judul"], #title'`
  - Input konten/isi berita: `'textarea[name="content"], textarea[name="isi"], #content'`
  - Dropdown kategori: `'select[name="category"], select[name="kategori"]'`
  - Input upload gambar `.jpg`: `'input[type="file"]'`
  - Tombol terbitkan: `'button[type="submit"], button:has-text("Publish"), button:has-text("Terbitkan")'`

Setelah mengubah selector, jalankan `npm run typecheck`, `npm run build`, lalu uji koneksi melalui menu **Pengaturan -> Tes Koneksi Web BPS**.

### B. Troubleshooting Screenshot Error di `/logs`
Apabila `PlaywrightBpsUploadAdapter` mendeteksi CAPTCHA, verifikasi 2FA/OTP, atau selector form yang tidak ditemukan:
1. Status item pada antrian akan berubah menjadi `NEEDS_MANUAL_ACTION` atau `FAILED_UPLOAD`.
2. Playwright secara otomatis menyimpan tangkapan layar penuh halaman Web BPS saat error terjadi ke folder `storage/error-screenshots/<job_id>.png`.
3. Buka halaman **Log Aktivitas (`/logs`)** di dashboard aplikasi untuk melihat detail pesan error dan meninjau screenshot error yang tersimpan.
4. Jika muncul blocker CAPTCHA atau 2FA (`CAPTCHA_OR_2FA_DETECTED`), selesaikan publikasi secara manual di Web BPS menggunakan file `.jpg` yang dapat diunduh langsung (atau batch ZIP) dari halaman **Konten Instagram (`/instagram`)** atau **Antrian Upload (`/upload-queue`)**.
