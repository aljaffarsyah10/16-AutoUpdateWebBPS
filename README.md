# BPS Sitaro Content Sync (Auto-Update Berita Web BPS)

![Next.js](https://img.shields.io/badge/Next.js-16.5-black?logo=next.js)
![React](https://img.shields.io/badge/React-19.3-149eca?logo=react)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6?logo=typescript)
![Prisma](https://img.shields.io/badge/Prisma-7.10-2d3748?logo=prisma)
![Playwright](https://img.shields.io/badge/Playwright-1.65-2ead33?logo=playwright)

Aplikasi sinkronisasi konten otomatis dua tahap untuk **BPS Kabupaten Kepulauan Siau Tagulandang Biaro (Sitaro)**: mengambil postingan resmi Instagram `@bps_sitaro`, mengonversi media ke format `.jpg` terstandardisasi, menyediakan antarmuka kurasi redaksi, dan mempublikasikan berita secara otomatis ke portal Web BPS.

![Arsitektur Pipeline BPS Sitaro Content Sync](docs/images/pipeline-overview.jpg)

---

## 1. Ringkasan Arsitektur & Alur Kerja

Sistem ini dirancang dengan arsitektur **Two-Stage Pipeline** yang terpisah agar proses pengambilan konten dan publikasi tetap idempoten, aman, dan mudah diaudit:

```mermaid
flowchart LR
    IG["Instagram @bps_sitaro"] --> S1["Tahap 1: PlaywrightIgFetcher"]
    S1 --> IMG["Sharp (.jpg <= max KB)"]
    IMG --> PARSE["Caption Parser"]
    PARSE --> DB[("SQLite + Prisma")]
    DB --> MODE{"Mode Publikasi"}
    MODE -->|"SEMI_AUTO"| CUR["Kurasi (/upload-queue)"]
    MODE -->|"FULL_AUTO"| Q["Antrean Upload"]
    CUR -->|"Approve"| Q
    Q --> S2{"Upload Adapter"}
    S2 -->|"PLAYWRIGHT"| PW["PlaywrightBpsUploadAdapter"]
    S2 -->|"API"| API["ApiBpsUploadAdapter"]
    PW --> WEB["Portal Web BPS"]
    API --> WEB
```

### Tahap 1 — Fetch `@bps_sitaro` & Konversi `.jpg`
- **Adapter Pengambilan (`src/lib/adapters/ig-fetcher.ts`)**: Mengambil postingan dari akun target `@bps_sitaro` (`IMAGE`, `CAROUSEL`, maupun thumbnail `VIDEO`) dalam mode **Terbaru** (hingga `50` post via scroll pagination) maupun mode **Per Bulan** (`YYYY-MM`, zona waktu WITA `UTC+8`), dengan dukungan `ig_session_cookie` (format cookie header, JSON, maupun nilai `sessionid` mentah).
- **Idempotency & Deduplikasi**: Memeriksa keberadaan file fisik `.jpg` di disk dan hash konten `SHA-256` (`src/lib/storage.ts`) agar konten identik tidak diunduh ulang, sekaligus mendukung unduh ulang paksa (`force`) dan hapus satuan/massal.
- **Pemrosesan Gambar (`src/lib/services/image-processor.ts`)**: Menggunakan `sharp` untuk mengonversi seluruh gambar/slide/thumbnail ke format `.jpg` (sRGB, lebar maks 1600px, kualitas adaptif `<= jpg_max_size_kb`, maks `149 KB` untuk upload Web BPS) dan menyimpannya ke `storage/downloads/YYYY-MM/`.
- **Parser Caption (`src/lib/services/caption-parser.ts`)**: Mengekstrak judul berita, isi paragraf, dan `tags` (dipisah koma tanpa `#`, maks 100 karakter), serta dukungan auto-translate draf bilingual `ID → EN` (`src/lib/services/translator.service.ts`).

### Tahap 2 — Kurasi, Cek Berita Web BPS & Auto-Upload
- **Mode Publikasi**:
  - **Semi-Auto (`SEMI_AUTO`)**: Postingan berstatus `READY_FOR_REVIEW` dikurasi di **Antrean Web BPS (`/upload-queue`)** (edit judul & rincian Indonesia/English, kategori resmi `Siaran Pers` / `Sensus dan Survey` / `Statistik Lain`, tanggal berita, tags, dan slide utama `.jpg`), lalu diantrekan (`QUEUED_FOR_UPLOAD`).
  - **Full-Auto (`FULL_AUTO`)**: Postingan yang berhasil diunduh langsung masuk antrean `QUEUED_FOR_UPLOAD` untuk diproses scheduler (`node-cron` di `src/lib/services/scheduler.ts`).
- **Adapter Upload (`src/lib/adapters/bps-uploader.ts`) & Auto-Retry (`src/lib/services/bps-queue.service.ts`)**:
  - `PlaywrightBpsUploadAdapter`: Mengisi form asli `web-be.apps.bps.go.id/berita/create` (termasuk tab English, editor Quill.js `#rincian_ind` & `#rincian_eng`, `#date`, `#foto <= 150 KB`, `#tags`, dan `#simpan`) serta menyimpan ulang `storageState` sesi.
  - `ApiBpsUploadAdapter`: Alternatif upload via REST API Web BPS menggunakan Bearer Token.
  - Auto-retry otomatis dengan exponential backoff (`MAX_RETRIES = 3`) untuk error jaringan/timeout/5xx.
- **Cek Berita Web BPS & Browser Extension (`extension/` + `/bps-berita`)**:
  - Halaman **Berita Web BPS (`/bps-berita`)** menampilkan **3 berita terakhir** dari `https://web-be.apps.bps.go.id/berita` beserta tanggal berita terakhir sebagai pembanding dengan konten IG lokal.
  - Dilengkapi **Chrome/Edge Extension (`extension/`)** (Manifest V3) untuk mengambil 3 berita terakhir langsung dari tab browser yang sudah login manual tanpa perlu auto-auth Playwright.
- **Audit & Observabilitas**: Seluruh aktivitas Tahap 1, Tahap 2, dan Extension dicatat di tabel `activity_logs` dan dapat dipantau melalui halaman **Log Aktivitas (`/logs`)**, termasuk screenshot otomatis jika terjadi kegagalan Playwright.

---

## 2. Tech Stack & Halaman Aplikasi

| Komponen | Teknologi |
| :--- | :--- |
| **Framework & UI** | Next.js `16.5` (App Router, Turbopack), React `19.3`, TypeScript `5`, Tailwind CSS `4`, shadcn/ui |
| **Database & ORM** | SQLite (`better-sqlite3`) + Prisma ORM `7.10` (`prisma7.config.ts`) |
| **Image Processing** | `sharp` (konversi & kompresi `.jpg`) + `jszip` (unduh batch carousel `.zip`) |
| **Automation & Scheduler** | `playwright` (Chromium headless) + `node-cron` |
| **Validasi & Keamanan** | `zod`, HMAC-SHA256 Session Cookie (`bps_session`), AES-256-GCM (`src/lib/crypto.ts`) |

### Daftar Halaman Web
| Rute | Fungsi |
| :--- | :--- |
| `/login` | Halaman login admin/operator |
| `/dashboard` | Ringkasan metrik pipeline (post IG, file `.jpg`, antrean, published, log terbaru) |
| `/instagram` | Manajemen Tahap 1: sync mode *Terbaru* (hingga 50) & *Per Bulan*, tampilan *Standar* vs *Per Bulan (Ringkas)*, preview carousel, unduh `.jpg`/`.zip`, dan hapus satuan/massal |
| `/upload-queue` | Manajemen Tahap 2: kurasi bilingual (ID/EN), kategori resmi Web BPS, tanggal, tags, gambar utama `.jpg`, approve, skip, retry, dan riwayat tayang |
| `/bps-berita` | Cek 3 berita terakhir di `web-be.apps.bps.go.id/berita`, pembanding tanggal IG lokal, serta token & panduan *Browser Extension* |
| `/logs` | Log eksekusi Tahap 1, Tahap 2, & Sistem beserta preview screenshot error Playwright |
| `/settings` | Pengaturan target IG, `ig_fetch_limit` (maks 50), `ig_session_cookie`, mode publikasi, jadwal cron, serta kredensial Web BPS terenkripsi & tes koneksi |

---

## 3. Cara Menjalankan Program (Lokal)

### Prasyarat
- **Node.js** versi `20.x` atau `22.x` (disarankan Node 22 LTS)
- **npm** versi `10.x`+
- Browser **Chromium** untuk Playwright

### Langkah Instalasi & Menjalankan

1. **Clone repositori dan masuk ke direktori proyek:**
   ```bash
   git clone https://github.com/aljaffarsyah10/16-AutoUpdateWebBPS.git
   cd 16-AutoUpdateWebBPS
   ```

2. **Install dependensi & browser Chromium:**
   ```bash
   npm install
   npx playwright install chromium
   ```

3. **Siapkan file environment (`.env`):**
   - **Windows (PowerShell):**
     ```powershell
     Copy-Item .env.example .env
     ```
   - **Linux / macOS (Bash):**
     ```bash
     cp .env.example .env
     ```

   Generate kunci acak yang aman dengan Node.js:
   ```bash
   node -e "console.log('AUTH_SECRET=' + require('crypto').randomBytes(24).toString('hex')); console.log('APP_ENCRYPTION_KEY=' + require('crypto').randomBytes(32).toString('hex'))"
   ```
   Lalu sesuaikan isi `.env`:
   ```env
   DATABASE_URL="file:./dev.db"
   AUTH_SECRET="ganti-dengan-string-acak-minimal-16-karakter"
   APP_ENCRYPTION_KEY="ganti-dengan-tepat-64-karakter-hex-aes256"
   STORAGE_ROOT="./storage"
   DEFAULT_IG_USERNAME="bps_sitaro"
   ```
   > **Catatan:** `APP_ENCRYPTION_KEY` wajib tepat **64 karakter hex** (32 byte untuk AES-256-GCM).

4. **Generate Prisma Client, jalankan migrasi database, dan seed data awal:**
   ```bash
   npx prisma generate --config prisma7.config.ts
   npx prisma migrate deploy --config prisma7.config.ts
   npm run db:seed
   ```

5. **Jalankan aplikasi:**
   ```bash
   # Mode development (buka http://localhost:3000)
   npm run dev
   ```
   Atau untuk menjalankan mode produksi lokal:
   ```bash
   npm run build
   npm run start
   ```

6. **Perintah Verifikasi (Test, Typecheck, Lint):**
   ```bash
   npm test          # Menjalankan unit & integration test (38 suites / 118 test)
   npm run typecheck # Memeriksa tipe TypeScript
   npm run lint      # Memeriksa aturan ESLint
   ```

---

## 4. Deployment Produksi Menggunakan Docker Compose

Proyek ini menyediakan `Dockerfile`, `.dockerignore`, dan `docker-compose.yml` untuk deployment di VPS atau server lokal berbasis container.

1. **Siapkan file `.env` produksi** di direktori yang sama dengan `docker-compose.yml`:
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

3. **Jalankan migrasi & seed database di dalam container (instalasi pertama):**
   ```bash
   docker compose exec bps-sitaro-sync npx prisma migrate deploy --config prisma7.config.ts
   docker compose exec bps-sitaro-sync npm run db:seed
   ```

4. **Verifikasi layanan berjalan:**
   - Buka `http://<ip-server>:3000`
   - Pantau log container:
     ```bash
     docker compose logs -f bps-sitaro-sync
     ```

### Volume Persisten
`docker-compose.yml` memetakan dua volume agar data tetap aman saat container di-rebuild:
- `./storage:/app/storage` — menyimpan seluruh file `.jpg` (`storage/downloads/`) dan screenshot error (`storage/error-screenshots/`).
- `./prisma:/app/prisma` — menyimpan database SQLite (`dev.db`) dan riwayat migrasi.

---

## 5. Akun Admin Default & Keamanan

Setelah menjalankan `npm run db:seed`, akun admin default berikut akan dibuat di database:

- **Email**: `admin@bpssitaro.go.id`
- **Password**: `BpsSitaro2026!`
- **Role**: `ADMIN`

> **Penting:** Segera ubah password admin default setelah login pertama kali di lingkungan produksi.

### Keamanan Kredensial (AES-256-GCM)
- Seluruh kredensial sensitif yang disimpan melalui halaman **Pengaturan (`/settings`)** — seperti `bps_password`, `bps_api_token`, dan `ig_session_cookie` — dienkripsi di sisi server menggunakan **AES-256-GCM** (`src/lib/crypto.ts`) dengan kunci `APP_ENCRYPTION_KEY`.
- Nilai terenkripsi disimpan dalam format `<iv_hex>:<authTag_hex>:<ciphertext_hex>` di tabel `system_settings` dan tidak pernah dikirim dalam bentuk plaintext ke browser/client.
- Jangan mengubah `APP_ENCRYPTION_KEY` setelah menyimpan kredensial di database, karena data terenkripsi sebelumnya tidak akan dapat didekripsi.

---

## 6. Pemeliharaan Selector Web BPS & Troubleshooting

### A. Pemeliharaan Selector Web BPS (`src/lib/adapters/bps-uploader.ts` & `bps-berita-checker.ts`)
Portal Web BPS (`https://web-be.apps.bps.go.id`) dapat mengalami pembaruan tampilan/HTML sewaktu-waktu. Jika upload atau cek berita gagal dengan kode `SELECTOR_NOT_FOUND`, perbarui selector CSS pada `src/lib/adapters/bps-uploader.ts` dan `extension/content-berita.js`:

- **Form Berita (`/berita/create`)**:
  - Jenis Kegiatan: `select#jenis_kegiatan` (`Siaran Pers`, `Sensus dan Survey`, `Statistik Lain`)
  - Tanggal: `input#date` (`bootstrap-datepicker`)
  - Foto: `input#foto` (single file `.jpg`, maks 150 KB)
  - Tab Indonesia: `input#judul_ind_get` (maks 255 karakter) & Quill `#rincian_ind` (`#rincian_ind_get`)
  - Tab English (`#nav-eng-tab`): `input#judul_eng_get` (maks 255 karakter) & Quill `#rincian_eng` (`#rincian_eng_get`)
  - Tags: `input#tags` (maks 100 karakter, dipisah koma)
  - Tombol Simpan: `button#simpan`
- **Tabel Daftar Berita (`/berita`)**:
  - Tabel: `#sortableTable tbody tr` / endpoint AJAX `/berita/ajax-list`

Setelah mengubah selector, jalankan `npm run typecheck` dan `npm test`.

### B. Troubleshooting Screenshot Error di `/logs`
Apabila `PlaywrightBpsUploadAdapter` mendeteksi CAPTCHA, 2FA/OTP, atau selector form tidak ditemukan:
1. Status job berubah menjadi `NEEDS_MANUAL_ACTION` atau `FAILED_UPLOAD`.
2. Screenshot penuh halaman Web BPS disimpan ke `storage/error-screenshots/<job_id>.png`.
3. Buka halaman **Log Aktivitas (`/logs`)** untuk meninjau pesan error dan screenshot yang tersimpan.
4. Untuk publikasi manual sementara, unduh file `.jpg` (atau batch `.zip`) dari halaman **Konten Instagram (`/instagram`)** atau **Antrian Upload (`/upload-queue`)**.

---

## 7. Status Pengembangan & Rencana Perbaikan

Daftar bug yang ditemukan serta rencana pengembangan terdokumentasi di:
- [`todo-tahap1.md`](todo-tahap1.md) — Tahap 1 (Instagram sync, keamanan/RBAC, operasional & pengujian)
- [`todo-tahap2.md`](todo-tahap2.md) — Tahap 2 (kurasi bilingual & auto-upload Web BPS)
- [`todo-tahap2-ext.md`](todo-tahap2-ext.md) — Alternatif sinkronisasi & cek berita Web BPS via Browser Extension (`extension/`)
