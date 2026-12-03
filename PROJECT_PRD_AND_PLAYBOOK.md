# PROJECT_PRD_AND_PLAYBOOK.md

# BPS Sitaro Content Sync — Auto-Update Konten Instagram ke Web BPS

MVP Specification

10 Development Phases

Web Application & Automation Worker

Product: BPS Sitaro Content Sync\
Category: Content Synchronization & Publishing Automation Platform\
Document Type: Product Requirements Document (PRD) & Sequential Development Playbook\
Target Platform: Web Application (Internal Dashboard) + Background Automation Worker\
Development Model: Solo Developer + AI Coding Assistant / Vibe Coding\
Version: 1.0.0\
Status: Ready for Development\
Date: 3 Desember 2026

---

# PART A — PRODUCT REQUIREMENTS DOCUMENT (PRD)

# 1. Product Information

## 1.1 Product Identity

| Item                 | Description                                                        |
| -------------------- | ------------------------------------------------------------------ |
| Product Name         | BPS Sitaro Content Sync                                            |
| Product Type         | Instagram-to-Web BPS Content Synchronization & Auto-Publish System |
| Platform             | Responsive Web Application + Headless Worker                       |
| Target Users         | Operator Humas/IPDS BPS Sitaro, Super Admin                        |
| Deployment Target    | VPS / Server Lokal Kantor (Docker / Node.js)                       |
| Development Approach | MVP First (Modular 2-Stage Pipeline)                               |
| Architecture         | Modular Monolith + Local Queue/Cron Worker                         |
| Primary Language     | TypeScript                                                         |

## 1.2 Product Description

**BPS Sitaro Content Sync** adalah aplikasi web internal untuk mengotomatiskan alur publikasi konten berita dan infografis dari akun Instagram resmi `@bps_sitaro` ke website resmi BPS.

Sistem bekerja dalam **dua tahap utama** yang terintegrasi:

1. **Tahap 1 — Pengambilan & Konversi Konten Instagram (`@bps_sitaro`)**:
   Aplikasi mengambil postingan terbaru dari `@bps_sitaro` beserta metadata (ID post, shortcode, tanggal unggah, caption, tipe media), mengunduh seluruh gambar (single image maupun carousel), mengonversi format apa pun menjadi file `.jpg` teroptimasi dengan penamaan terstruktur, dan menyimpannya ke storage lokal tanpa duplikasi.

2. **Tahap 2 — Kurasi & Auto-Upload ke Web BPS**:
   Konten `.jpg` dan caption yang telah terunduh dipetakan menjadi draf artikel/berita Web BPS. Sistem mendukung mode **Semi-Auto (Approval)** maupun **Full-Auto**, lalu mengunggah file `.jpg` beserta judul, isi berita, dan kategori ke Web BPS secara otomatis menggunakan **Upload Adapter** (REST API atau Playwright Browser Automation) dengan antrean berurutan, retry otomatis, dan audit log lengkap.

## 1.3 Tech Stack

### Frontend

| Technology      | Purpose                                              |
| --------------- | ---------------------------------------------------- |
| Next.js         | App Router web framework                             |
| TypeScript      | Type safety                                          |
| Tailwind CSS    | Utility-first styling (4px grid & Unslop tokens)     |
| shadcn/ui       | Accessible base UI primitives                        |
| React Hook Form | Form management (kurasi berita & pengaturan)         |
| Zod             | Client & server schema validation                    |
| Lucide React    | Consistent line icons (16/18px, stroke 1.5, no emoji)|

### Backend & Automation Worker

| Technology            | Purpose                                                     |
| --------------------- | ----------------------------------------------------------- |
| Next.js Route Handlers| REST API internal dashboard                                 |
| Prisma ORM            | Database access & migrations                                |
| PostgreSQL / SQLite   | Relational database (`SQLite` lokal atau `PostgreSQL`)      |
| Sharp                 | Konversi gambar ke `.jpg`, resize, dan optimasi ukuran file |
| Playwright            | Headless browser automation untuk upload Web BPS & fallback IG|
| Node-cron             | Penjadwalan otomatis (auto-sync Tahap 1 & auto-queue Tahap 2)|
| Auth.js / Session JWT | Autentikasi admin internal                                  |
| Node `crypto` (AES-256)| Enkripsi kredensial Web BPS & token API                    |

### Infrastructure

| Technology     | Purpose                                        |
| -------------- | ---------------------------------------------- |
| Docker / VPS   | Hosting aplikasi + worker + storage `.jpg`     |
| Local Storage  | Direktori terstruktur `storage/downloads/YYYY-MM/` |
| GitHub         | Version control & phase checkpoints            |

Catatan keputusan teknis:
- Aplikasi membutuhkan penyimpanan file `.jpg` lokal yang persisten serta eksekusi browser headless Playwright. Oleh karena itu, arsitektur **Modular Monolith di VPS / Server Lokal (atau Docker)** dipilih dibanding serverless-only hosting agar worker, cron, dan disk storage berjalan stabil tanpa batas timeout fungsi serverless.

---

# 2. Product Overview

## 2.1 Problem Statement

Pengelolaan update berita bergambar dari Instagram `@bps_sitaro` ke website resmi BPS saat ini masih dilakukan secara manual:

1. Admin harus mengunduh gambar satu per satu dari Instagram `@bps_sitaro`.
2. Gambar hasil unduhan dari web sering berformat `.webp` atau `.png`, atau berukuran terlalu besar sehingga ditolak form upload Web BPS yang mensyaratkan `.jpg`.
3. Penamaan file gambar tidak seragam dan sulit dilacak riwayatnya.
4. Admin harus menyalin caption secara manual, menghapus hashtag berlebih, lalu login dan mengunggah ulang ke CMS/Admin Web BPS.
5. Rawan terjadi keterlambatan pembaruan berita atau duplikasi unggahan konten yang sama.

## 2.2 Proposed Solution

**BPS Sitaro Content Sync** menyediakan satu dashboard terpusat yang menggabungkan pipeline otomatis dua tahap:

1. **Tahap 1 (IG Fetcher & `.jpg` Converter)**: Mengambil postingan `@bps_sitaro` secara terjadwal atau manual, memastikan semua gambar tersimpan dalam format `.jpg` valid dan terstruktur, serta mencegah download ganda.
2. **Tahap 2 (Curator & BPS Auto-Uploader)**: Mengubah caption menjadi draf berita Web BPS, menyediakan pratinjau/edit cepat (atau langsung tayang pada mode Full-Auto), dan mengunggah ke Web BPS melalui antrean berurutan dengan pencatatan log dan screenshot error bila gagal.

## 2.3 How It Works

### Alur Tahap 1 — Fetch & Download `.jpg`

1. Admin menekan tombol **Sync IG Sekarang** atau menunggu jadwal cron berjalan.
2. Fetcher membaca postingan terbaru `@bps_sitaro` (berdasarkan limit/incremental sync).
3. Sistem mengecek `ig_post_id` di database untuk melewati postingan yang sudah pernah diunduh.
4. Worker mengunduh media, mengonversinya via `sharp` menjadi `.jpg` (`YYYYMMDD_<shortcode>_<index>.jpg`), memvalidasi integritas file, dan menyimpan record ke database (`DOWNLOADED`).

### Alur Tahap 2 — Kurasi & Auto-Upload ke Web BPS

1. Setiap post berstatus `DOWNLOADED` diproses oleh Caption Auto-Parser untuk membentuk draf `judul`, `isi berita`, dan `kategori`.
2. Pada mode **Semi-Auto**, status menjadi `READY_FOR_REVIEW`. Admin meninjau gambar `.jpg`, mengedit teks bila perlu, lalu menekan **Approve & Upload**. Pada mode **Full-Auto**, status langsung menjadi `QUEUED_FOR_UPLOAD`.
3. Queue Worker mengambil satu job secara berurutan (`UPLOADING`), lalu memanggil **Upload Adapter** (REST API atau Playwright Browser Automation) untuk mengirim data dan file `.jpg` ke Web BPS.
4. Jika berhasil, status berubah menjadi `PUBLISHED` dan `bps_published_url` dicatat. Jika gagal sementara, worker melakukan retry otomatis hingga 3 kali.

## 2.4 Core Value Proposition

- Menghilangkan proses manual download, konversi `.jpg`, dan copy-paste berulang.
- Menjamin format gambar `.jpg` yang konsisten, ringan, dan siap unggah ke Web BPS.
- Mencegah duplikasi unduhan maupun duplikasi publikasi.
- Memberikan transparansi penuh melalui status pipeline, audit log, dan screenshot error.

---

# 3. Product Goals

## 3.1 MVP Goals

1. Mengambil postingan gambar (`IMAGE`, `CAROUSEL`, dan opsi thumbnail `VIDEO`) dari `@bps_sitaro` dan menyimpannya sebagai file `.jpg` valid.
2. Menyediakan galeri dashboard untuk meninjau, mengedit judul/isi berita, dan menyetujui konten sebelum diunggah ke Web BPS.
3. Mengimplementasikan auto-upload ke Web BPS (Playwright Adapter sebagai default + REST API Adapter sebagai opsi) dengan antrean sequential dan mekanisme retry.
4. Menyediakan pengaturan dinamis (target akun IG, cron scheduler, mode Semi-Auto/Full-Auto, kredensial Web BPS terenkripsi) dan log aktivitas.

## 3.2 Product Principles

1. **Reliability First**: Tidak pernah mengunggah konten yang sama dua kali (*idempotent*).
2. **Safe Automation**: Mode Semi-Auto sebagai default aman; blocker seperti CAPTCHA/OTP menghentikan worker secara bersih dan memberi peringatan ke admin.
3. **Zero UI Slop**: Antarmuka tenang, terstruktur pada grid 4px, tanpa dekorasi berlebihan, sehingga operator fokus pada konten dan status pipeline.

---

# 4. Target Users

## 4.1 Operator Humas / IPDS BPS Sitaro
- Menjalankan sync manual bila ada rilis berita mendesak.
- Meninjau hasil gambar `.jpg` dan merapikan judul/caption berita.
- Memantau status publikasi dan melakukan retry manual jika diperlukan.

## 4.2 Super Admin
- Mengonfigurasi kredensial login Admin Web BPS / API Token.
- Mengatur interval scheduler otomatis (cron), mode publikasi (Semi-Auto vs Full-Auto), dan batas ukuran `.jpg`.
- Memeriksa audit log dan troubleshooting jika terjadi perubahan form Web BPS.

---

# 5. Scope & Feature Priorities

## 5.1 P0 — Core MVP

- Autentikasi Admin (`/login`).
- **Tahap 1**: Konfigurasi target `@bps_sitaro`, manual sync, konversi & validasi `.jpg` (`sharp`), penanganan carousel, deduplikasi `ig_post_id`, galeri preview `.jpg` (`/instagram`).
- **Tahap 2**: Auto-parser caption, editor kurasi & tombol Approve/Upload (`/upload-queue`), Upload Adapter (Playwright & API), antrean sequential & retry otomatis, pencatatan status `PUBLISHED`.
- **Pengaturan Dasar**: Kredensial Web BPS terenkripsi AES-256, toggle mode Semi-Auto / Full-Auto (`/settings`).

## 5.2 P1 — Supporting Features

- Scheduler otomatis (`node-cron`) untuk Tahap 1 dan Tahap 2.
- Auto-clean hashtags pada caption parser.
- Halaman `/logs` dengan filter tahap/status dan penyimpanan screenshot error saat Playwright gagal.
- Unduh batch `.zip` untuk postingan carousel dari galeri Tahap 1.

## 5.3 P2 — Future Development

- Notifikasi eksternal (Telegram Bot / WhatsApp / Email) saat upload berhasil atau terjadi blocker.
- AI Caption Summarizer untuk mengubah bahasa media sosial menjadi gaya bahasa berita formal BPS.
- Dukungan multi-akun Instagram atau multi-kanal publikasi selain Web BPS.

## 5.4 MVP Scope Restrictions

- Tidak menyediakan editor gambar kompleks (crop/filter) di web; fokus pada konversi otomatis ke `.jpg` dan optimasi ukuran.
- Tidak membypass CAPTCHA atau 2FA secara paksa; jika muncul blocker, worker berhenti aman dan menandai `NEEDS_MANUAL_ACTION`.

---

# 6. Functional Requirements

## FR-01 — Admin Authentication
- Admin harus login menggunakan email/username dan password untuk mengakses seluruh dashboard.
- Session disimpan menggunakan HTTP-only secure cookie.

## FR-02 — Instagram Source Configuration
- Sistem menyimpan username target default `bps_sitaro`, jumlah maksimal post per sync (default 10), dan toggle penanganan video/reels (`SKIP` atau `THUMBNAIL_ONLY`).

## FR-03 — Tahap 1: Instagram Post Fetching & Metadata Extraction
- Sistem dapat mengambil daftar post terbaru secara manual maupun terjadwal.
- Metadata yang wajib diekstrak: `ig_post_id`, `shortcode`, `permalink`, `published_at`, `caption_raw`, `media_type` (`IMAGE`, `CAROUSEL`, `VIDEO`), dan daftar URL media.

## FR-04 — Tahap 1: Deduplication
- Sebelum mengunduh media, sistem memeriksa `ig_post_id` di tabel `ig_posts`.
- Post yang sudah berstatus `DOWNLOADED` atau sudah masuk Tahap 2 dilewati otomatis.

## FR-05 — Tahap 1: Image Download, `.jpg` Conversion & Optimization
- Setiap gambar diunduh dan diproses menggunakan `sharp` untuk memastikan output berformat `.jpg` (JPEG, kualitas 85–90%).
- Gambar dengan lebar > 1600px di-resize proporsional dan dikompresi agar ukuran file berada di bawah batas maksimal (default 2 MB).
- File disimpan di `storage/downloads/YYYY-MM/YYYYMMDD_<shortcode>_<slide_index>.jpg` (contoh: `20261203_CxYz123_01.jpg`).
- Sistem memvalidasi ukuran file > 0 byte dan header JPEG valid sebelum menandai status `DOWNLOADED`.

## FR-06 — Tahap 1: Galeri & Manajemen Konten `.jpg`
- Halaman `/instagram` menampilkan daftar/grid konten beserta thumbnail `.jpg`, tanggal post, status, jumlah slide, dan preview caption.
- Admin dapat membuka modal detail untuk melihat semua slide carousel, mengunduh file `.jpg` ke perangkat lokal, atau menekan **Retry Download** jika status `FAILED_DOWNLOAD`.

## FR-07 — Tahap 2: Caption Auto-Parser
- Sistem otomatis memisahkan `caption_raw` menjadi draf `edited_title` (baris pertama/kalimat pembuka, maks 150 karakter) dan `edited_content`.
- Jika opsi *Auto-Clean Hashtags* aktif, blok hashtag di akhir caption dibersihkan dari isi berita dan disimpan terpisah.

## FR-08 — Tahap 2: Mode Publikasi (Semi-Auto & Full-Auto)
- Pada mode **Semi-Auto**, post `DOWNLOADED` otomatis membuat job berstatus `READY_FOR_REVIEW`.
- Pada mode **Full-Auto**, post `DOWNLOADED` otomatis membuat job berstatus `QUEUED_FOR_UPLOAD` tanpa menunggu persetujuan manual.

## FR-09 — Tahap 2: Kurasi & Approval Konten
- Di halaman `/upload-queue`, admin dapat mengedit `edited_title`, `edited_content`, memilih `category`, memilih slide `.jpg` utama (`is_primary`), lalu menekan **Approve & Upload** atau **Skip**.

## FR-10 — Tahap 2: Web BPS Upload Adapter (API & Playwright)
- **Adapter A (REST API)**: Mengirim `multipart/form-data` (judul, isi, kategori, tanggal, file `.jpg`) ke endpoint Web BPS dengan Bearer Token / API Key.
- **Adapter B (Playwright Browser Automation)**: Membuka halaman login admin Web BPS, melakukan login dengan kredensial terenkripsi, membuka form tambah berita, mengisi input form, mengunggah file `.jpg` via `setInputFiles`, menekan submit/publish, dan memverifikasi URL hasil publikasi.

## FR-11 — Tahap 2: Sequential Queue & Retry Mechanism
- Worker memproses antrean `QUEUED_FOR_UPLOAD` satu per satu secara berurutan (concurrency = 1).
- Jika terjadi timeout atau error jaringan, worker melakukan retry otomatis hingga maksimal 3 kali dengan jeda bertahap.

## FR-12 — Tahap 2: Blocker Detection & Idempotency
- Jika Playwright mendeteksi CAPTCHA, OTP/2FA, atau elemen form tidak ditemukan, proses berhenti dan status berubah menjadi `NEEDS_MANUAL_ACTION` disertai screenshot halaman terakhir.
- Job dengan status `PUBLISHED` dan `bps_published_url` terisi dikunci agar tidak pernah diunggah ulang.

## FR-13 — Scheduler (Cron Automation)
- Sistem menjalankan cron job sesuai interval yang dikonfigurasi di `/settings` (misal setiap 1 jam, 3 jam, 6 jam, atau harian) dan dapat diaktifkan/nonaktifkan melalui toggle.

## FR-14 — Activity Logs & Audit Trail
- Setiap eksekusi Tahap 1 dan Tahap 2 mencatat entri di `activity_logs` (tahap, aksi, status, pesan, metadata ringkas, timestamp).

## FR-15 — Encrypted Settings & Credentials
- Kredensial Web BPS (URL admin, username, password, API token) dienkripsi menggunakan AES-256-GCM sebelum disimpan ke database dan hanya didekripsi di sisi server saat worker berjalan.

---

# 7. Non-Functional Requirements

## 7.1 Performance
- Halaman dashboard dan galeri `.jpg` termuat dalam < 1.5 detik (dengan pagination dan thumbnail teroptimasi).
- Konversi `.jpg` per gambar selesai dalam < 2 detik.

## 7.2 Security
- Kredensial Web BPS dan session cookie IG tidak pernah dikirim ke response API frontend.
- Semua endpoint API dashboard wajib melewati middleware autentikasi.
- Validasi ketat path file agar tidak terjadi path traversal saat membaca/mengunduh `.jpg`.

## 7.3 Reliability
- Kegagalan pada satu post tidak boleh menghentikan seluruh batch sync atau antrean upload lainnya.
- Setiap state transisi (`DOWNLOADING`, `UPLOADING`) memiliki mekanisme pemulihan jika server restart mendadak.

## 7.4 Maintainability
- Pemisahan jelas antara `IgFetcherAdapter` dan `BpsUploadAdapter` sehingga perubahan struktur HTML Web BPS cukup ditangani di satu file adapter.

## 7.5 Compatibility
- Dashboard responsif untuk desktop (1280px–1600px) dan tablet/mobile (menu sidebar collapse).
- Menggunakan timezone `Asia/Makassar` (WITA) untuk tampilan waktu Sitaro, dengan penyimpanan database dalam UTC.

---

# 8. Application Structure & Navigation

## 8.1 Routes

| Route           | Purpose                                                        |
| --------------- | -------------------------------------------------------------- |
| `/login`        | Halaman masuk admin                                            |
| `/dashboard`    | Ringkasan metrik pipeline, status worker, dan aktivitas terbaru|
| `/instagram`    | **Tahap 1**: Trigger sync IG, galeri `.jpg`, detail carousel   |
| `/upload-queue` | **Tahap 2**: Kurasi berita, antrean upload, riwayat Web BPS    |
| `/logs`         | Audit trail lengkap & pratinjau screenshot error worker        |
| `/settings`     | Konfigurasi IG, kredensial Web BPS, scheduler, & mode upload   |

## 8.2 Navigation Structure
- Sidebar tetap di kiri (`240px–260px`) pada desktop, collapse ke drawer pada mobile.
- Item navigasi berurutan sesuai alur kerja:
  1. `Dashboard`
  2. `Konten Instagram` (Tahap 1)
  3. `Antrean Web BPS` (Tahap 2)
  4. `Log Aktivitas`
  5. `Pengaturan`

## 8.3 Reusable Components
- `AppShell` (Sidebar + Header status worker)
- `StatCard` (Label, angka `tabular-nums`, perbandingan ringkas)
- `PipelineStatusBadge` (Badge status Tahap 1 & Tahap 2 yang konsisten)
- `JpgGalleryCard` & `CarouselPreviewModal`
- `ArticleCuratorDrawer` (Form edit judul, isi, kategori, pilih gambar utama)
- `ActivityLogTable`

---

# 9. User Flow & State Machines

## 9.1 Tahap 1 State Flow
`DISCOVERED` → `DOWNLOADING` → `DOWNLOADED` | `FAILED_DOWNLOAD`

## 9.2 Tahap 2 State Flow
`READY_FOR_REVIEW` (Semi-Auto) → `QUEUED_FOR_UPLOAD` → `UPLOADING` → `PUBLISHED` | `FAILED_UPLOAD` | `NEEDS_MANUAL_ACTION`

---

# 10. UI/UX Requirements (Unslop Design System)

Seluruh antarmuka aplikasi wajib mengikuti standar desain **Unslop** (`.agents/skills/unslop/SKILL.md`) agar tampil rapi, tenang, dan profesional sebagai alat kerja instansi BPS — bebas dari tampilan generik AI (*AI slop*).

## 10.1 Design Direction
- **Product**: Dashboard internal untuk sinkronisasi konten Instagram `@bps_sitaro` ke file `.jpg` dan publikasi ke Web BPS.
- **Character**: `calm, exact, institutional` (tenang, presisi, tepercaya).
- **World**: Ruang redaksi & arsip statistik resmi (kertas arsip bersih, tinta grafit, instrumen pemantauan).
- **Moments**:
  1. Galeri preview `.jpg` hasil unduhan Tahap 1 dengan metadata presisi.
  2. Status pipeline sinkronisasi Tahap 1 → Tahap 2 yang jelas dan terukur.
- **Signature**: Indikator titik status live pipeline kecil pada header + angka statistik dan timestamp dengan `tabular-nums`.

## 10.2 Spacing & Layout Rules
- **4px Grid**: Seluruh margin, padding, gap, dan tinggi elemen menggunakan kelipatan 4px (`4, 8, 12, 16, 20, 24, 32`). Tidak ada nilai acak seperti `mt-[13px]`.
- **Proporsi Dashboard**: Sidebar `240px–260px`, area konten fluid hingga maksimal `1440px`, padding halaman `24px–32px`, padding card `20px–24px`.
- **Alignment**: Ikon di sidebar/tabel berada dalam satu kolom sejajar (`16px`–`18px` box), angka di tabel rata kanan.

## 10.3 Color System
- **Neutral Ramp (Graphite / Slate Terkontrol)**: Latar belakang dan permukaan menggunakan ramp netral tenang (light mode default yang bersih: `#F8FAFC` / `#FFFFFF` dengan border hairline 6–10% opacity; atau dark mode graphite tanpa tint berlebihan).
- **3 Peran Teks**: `Primary` (judul & angka utama), `Secondary` (label & isi), `Muted` (timestamp & metadata).
- **1 Warna Aksen Utama**: Biru institusional BPS (`#005B96` / `#0F4C81`) dengan kontras minimal `4.5:1` hanya untuk aksi primer (tombol *Sync IG*, *Approve & Upload*), item aktif, dan indikator utama.
- **Semantic Colors**: Hijau tenang untuk `PUBLISHED`/`DOWNLOADED`, kuning/amber untuk `READY_FOR_REVIEW`/`QUEUED`, merah terkontrol untuk `FAILED`/`NEEDS_MANUAL_ACTION`.
- **Larangan Keras**: Dilarang memakai gradien warna-warni (*hue gradients*), teks gradien, efek glow/neon, blob dekoratif, atau shadow berwarna.

## 10.4 Icons, Copy & Typography
- **Icons**: Menggunakan **Lucide React** secara konsisten (`16px` atau `18px`, `strokeWidth={1.5}`), warna mengikuti peran teks. **Dilarang keras menggunakan emoji** sebagai ikon atau dekorasi label.
- **Typography**: Satu keluarga font sans-serif yang bersih (`Plus Jakarta Sans` atau `Inter`) + font monospace (`JetBrains Mono`) khusus untuk kode shortcode, nama file `.jpg`, dan log. Bobot hanya `400` dan `500` (`600` sangat jarang). Gunakan `tabular-nums` untuk semua angka dan tanggal.
- **Sentence Case**: Tidak ada label `ALL CAPS` dengan wide tracking. Gunakan `Konten Instagram`, bukan `KONTEN INSTAGRAM`.
- **Copywriting**: Singkat, lugas, bahasa Indonesia baku. Tidak ada tanda seru (`!`), tidak ada sapaan *"Selamat datang kembali!"*, dan tidak ada badge hype seperti `New` atau `AI-Powered`.

## 10.5 Details & Motion
- **Nested Radius**: Radius dalam = radius luar dikurangi padding (misal card `12px`, tombol/input `8px`).
- **Stat Cards**: Hanya berisi label, angka besar, dan perbandingan singkat (tanpa sparkline atau ikon dekoratif pengisi).
- **Motion**: Dilarang menggunakan `transition-all`, `animate-pulse` pada elemen statis, atau `hover:scale` pada card. Gunakan transisi eksplisit seperti `transition-colors duration-150`.

---

# 11. Error Handling

## 11.1 Standard API Response

```json
{
  "success": true,
  "data": {},
  "error": null
}
```

Untuk error:

```json
{
  "success": false,
  "data": null,
  "error": {
    "code": "IG_FETCH_RATE_LIMITED",
    "message": "Pengambilan data Instagram dibatasi sementara. Coba lagi dalam beberapa menit."
  }
}
```

## 11.2 Worker Error Handling
- Setiap kegagalan Playwright menyimpan screenshot terakhir ke `storage/error-screenshots/<job_id>.png` agar dapat dilihat di `/logs`.

---

# 12. Technical Architecture

## 12.1 Architecture Overview

```text
[Next.js Web Dashboard] <---> [Next.js Route Handlers / API] <---> [Prisma + SQLite/PostgreSQL]
                                        |                                     ^
                                        v                                     |
                        [Background Worker & Cron Scheduler] -----------------+
                          |                               |
                          v                               v
             [Stage 1: IG Fetcher + Sharp]     [Stage 2: BPS Upload Adapter]
                          |                      (REST API / Playwright)
                          v                               |
              [storage/downloads/*.jpg] ----------------->+--> [Web BPS]
```

## 12.2 Adapter Pattern
- `IIgFetcherAdapter`: Abstraksi pengambilan post `@bps_sitaro` (memungkinkan switch antara Playwright Scraper / Graph API tanpa mengubah pipeline `.jpg`).
- `IBpsUploadAdapter`: Abstraksi unggah berita ke Web BPS (`ApiUploadAdapter` dan `PlaywrightUploadAdapter`).

## 12.3 Concurrency & Timezone Strategy
- **Sync Lock**: Mencegah dua job sync IG berjalan bersamaan menggunakan in-memory/DB lock.
- **Sequential Upload**: Worker Stage 2 hanya memproses 1 job upload pada satu waktu.
- **Timezone**: Semua timestamp disimpan dalam UTC di database dan diformat ke `Asia/Makassar` (WITA) di antarmuka pengguna.

---

# 13. Data Model (Prisma Schema Overview)

1. `User`: `id`, `email`, `name`, `passwordHash`, `role` (`ADMIN` | `OPERATOR`), `createdAt`.
2. `IgPost`: `id`, `igPostId` (unique), `shortcode`, `permalink`, `captionRaw`, `mediaType`, `mediaCount`, `publishedAt`, `fetchStatus`, `errorMessage`, `createdAt`.
3. `IgMediaFile`: `id`, `igPostId` (FK), `slideIndex`, `fileName`, `filePath`, `fileSize`, `width`, `height`, `isPrimary`, `createdAt`.
4. `BpsPublishJob`: `id`, `igPostId` (FK, unique), `editedTitle`, `editedContent`, `category`, `uploadStatus`, `retryCount`, `bpsPostId`, `bpsPublishedUrl`, `errorMessage`, `errorScreenshotPath`, `approvedById`, `publishedToBpsAt`, `createdAt`, `updatedAt`.
5. `ActivityLog`: `id`, `stage` (`STAGE_1` | `STAGE_2` | `SYSTEM`), `action`, `status` (`SUCCESS` | `FAILED` | `INFO`), `message`, `metadataJson`, `createdAt`.
6. `SystemSetting`: `id`, `key` (unique), `value` (terenkripsi untuk key sensitif), `isEncrypted`, `updatedAt`.

---

# 14. Security & Privacy

- Kredensial Web BPS dienkripsi dengan AES-256-GCM menggunakan `APP_ENCRYPTION_KEY` dari `.env`.
- Password admin aplikasi di-hash menggunakan `bcryptjs` / `argon2`.
- Akses ke file `.jpg` di `storage/` dilayani melalui endpoint API terautentikasi (`/api/media/[id]`) dengan validasi path ketat, bukan terekspos bebas di `public/`.

---

# 15. Success Criteria

1. Aplikasi berhasil mengambil postingan `@bps_sitaro` dan menghasilkan file `.jpg` valid di `storage/downloads/` tanpa duplikasi saat dijalankan berulang.
2. Admin dapat meninjau gambar `.jpg`, mengedit judul/isi berita, dan melakukan upload ke Web BPS dalam 1 kali klik (atau otomatis pada mode Full-Auto).
3. Kegagalan upload tercatat jelas beserta screenshot/pesan error dan dapat di-retry tanpa membuat berita ganda di Web BPS.

---

# 16. Risks & Technical Constraints

1. **Perubahan Struktur HTML Instagram / Rate Limit**: Diatasi dengan pemisahan `IIgFetcherAdapter`, jeda antar request, dan dukungan session/Graph API.
2. **Perubahan Form Admin Web BPS**: Diatasi dengan isolasi selector di `PlaywrightUploadAdapter` dan pencatatan screenshot error.
3. **CAPTCHA / OTP di Web BPS**: Tidak dapat diotomasi; sistem mendeteksi blocker dan memberi notifikasi manual ke admin.

---

# PART B — SEQUENTIAL DEVELOPMENT PLAYBOOK

## Phase Execution Rules

Setiap phase wajib mengikuti aturan berikut:

1. Baca PRD dan dokumentasi sebelumnya.
2. Periksa kondisi repository (`git status`).
3. Kerjakan hanya scope phase aktif; jangan melompat ke phase berikutnya.
4. Jalankan verifikasi (`lint`, `typecheck`, `build`, atau test yang relevan).
5. Perbaiki seluruh error sebelum lanjut.
6. Buat Git commit checkpoint di akhir setiap phase/chat.

---

# PHASE 1 — Environment & Project Bootstrap

## 1. Phase Objective
Menyiapkan environment Next.js + TypeScript + Tailwind CSS + shadcn/ui + Prisma + Sharp + Playwright agar fondasi proyek siap dikembangkan.

## 2. Scope of Work
- Verifikasi Node.js LTS, npm, dan Git.
- Inisialisasi project Next.js App Router (`src/`, TypeScript, Tailwind CSS, ESLint).
- Instalasi dependency dasar (`zod`, `react-hook-form`, `@hookform/resolvers`, `lucide-react`, `sharp`, `prisma`, `@prisma/client`).
- Inisialisasi `shadcn/ui` dan komponen dasar (`button`, `card`, `input`, `badge`, `table`, `dialog`).
- Setup struktur folder awal termasuk `storage/downloads/` dan `storage/error-screenshots/` (di-ignore di `.gitignore`).

## 3. Detailed Implementation Steps
1. Periksa versi runtime: `node -v`, `npm -v`, `git --version`.
2. Inisialisasi Next.js App Router di root workspace.
3. Install dependencies inti & dev dependencies (`playwright`, `@playwright/test`).
4. Jalankan `npx shadcn@latest init` dan tambahkan komponen UI dasar.
5. Buat `.env.example` berisi `DATABASE_URL`, `AUTH_SECRET`, `APP_ENCRYPTION_KEY`, `STORAGE_ROOT`.
6. Pastikan `npm run dev` dan `npm run build` berjalan tanpa error.

## 4. Phase Verification & Git Checkpoint
- Jalankan `npm run lint` dan `npm run build`.
- Commit: `git commit -m "phase 1: project bootstrap"`

---

# PHASE 2 — Technical Planning & Architecture

## 1. Phase Objective
Menyusun skema database Prisma lengkap, utilitas enkripsi AES-256, kontrak interface Adapter (Tahap 1 & Tahap 2), dan validasi Zod.

## 2. Scope of Work
- Menulis `prisma/schema.prisma` sesuai Section 13 (6 entitas utama).
- Menjalankan migrasi awal dan membuat script `prisma/seed.ts` (user admin default & default `SystemSetting`).
- Membuat `src/lib/crypto.ts` (AES-256-GCM encrypt/decrypt).
- Membuat `src/lib/storage.ts` (helper path aman & penamaan file `YYYYMMDD_<shortcode>_<index>.jpg`).
- Mendefinisikan interface `IIgFetcherAdapter` dan `IBpsUploadAdapter`.

## 3. Detailed Implementation Steps
1. Implementasi `prisma/schema.prisma` dan jalankan `npx prisma migrate dev --name init`.
2. Buat seed script untuk akun admin awal dan setting default `@bps_sitaro`.
3. Implementasi `crypto.ts` dengan unit test singkat untuk memastikan encrypt/decrypt akurat.
4. Definisikan kontrak TypeScript untuk Stage 1 Fetcher & Stage 2 Uploader.

## 4. Phase Verification & Git Checkpoint
- Jalankan `npx prisma validate`, `npx prisma generate`, dan `npm run typecheck`.
- Commit: `git commit -m "phase 2: technical architecture and database schema"`

---

# PHASE 3 — UI/UX Planning & Design System

## 1. Phase Objective
Menerapkan design tokens, tipografi, palet warna netral, dan aturan visual **Unslop** (Section 10) ke dalam `globals.css` dan komponen dasar.

## 2. Scope of Work
- Setup font sans-serif (`Plus Jakarta Sans` / `Inter`) dan mono (`JetBrains Mono`) via `next/font/google`.
- Konfigurasi CSS variables untuk neutral ramp (graphite/slate), 3 peran teks, 1 aksen biru BPS (`#005B96`), dan warna semantik.
- Membuat komponen status badge (`PipelineStatusBadge`) dan `StatCard` bebas *AI slop* (tanpa gradien, glow, emoji, atau sparkline dekoratif).

## 3. Detailed Implementation Steps
1. Update `src/app/layout.tsx` dan `src/app/globals.css` dengan tokens 4px grid dan `tabular-nums`.
2. Buat komponen `PipelineStatusBadge` untuk semua state Tahap 1 dan Tahap 2.
3. Audit awal komponen dasar terhadap checklist Unslop (stroke Lucide `1.5`, sentence case, nested radius).

## 4. Phase Verification & Git Checkpoint
- Jalankan `npm run lint` dan `npm run build`.
- Commit: `git commit -m "phase 3: unslop design system and ui tokens"`

---

# PHASE 4 — Frontend Foundation & Application Shell

## 1. Phase Objective
Membangun halaman autentikasi (`/login`), `AppShell` (Sidebar 240px–260px + Header status live pipeline), dan kerangka `/dashboard`.

## 2. Scope of Work
- Implementasi halaman `/login` dengan validasi React Hook Form + Zod.
- Implementasi `AppShell` dengan navigasi 5 menu utama (Lucide icons 16px, sejajar 1 kolom).
- Implementasi layout `/dashboard` berisi 4 `StatCard` (Total Post IG, File `.jpg` Siap, Antrean Upload, Tayang Web BPS) dan daftar aktivitas ringkas.

## 3. Detailed Implementation Steps
1. Buat komponen `Sidebar` dan `Topbar` responsif (drawer pada mobile).
2. Buat halaman `/login` dan `/dashboard` dengan data placeholder terstruktur (*plausible data*, bukan `123,456`).
3. Pastikan proteksi route middleware untuk halaman dashboard.

## 4. Phase Verification & Git Checkpoint
- Verifikasi navigasi antar route dan tampilan responsif.
- Commit: `git commit -m "phase 4: frontend foundation and app shell"`

---

# PHASE 5 — Core Frontend Features (Tahap 1 & Tahap 2 UI)

## 1. Phase Objective
Membangun antarmuka lengkap untuk **Tahap 1 (`/instagram`)** dan **Tahap 2 (`/upload-queue`)** sebelum diintegrasikan ke worker backend.

## 2. Scope of Work
- **Halaman `/instagram` (Tahap 1)**:
  - Tombol `Sync IG Sekarang`, filter status/tanggal, pencarian caption.
  - Grid/tabel galeri `.jpg` dengan badge status dan jumlah slide.
  - `CarouselPreviewModal` untuk melihat seluruh slide `.jpg`, membaca `caption_raw`, dan tombol unduh lokal.
- **Halaman `/upload-queue` (Tahap 2)**:
  - Tab antrean (`Perlu Review`, `Dalam Antrean`, `Sudah Tayang`, `Gagal`).
  - `ArticleCuratorDrawer` untuk mengedit judul, isi berita, kategori, memilih gambar utama `.jpg`, dan menekan `Approve & Upload` atau `Retry`.

## 3. Detailed Implementation Steps
1. Bangun komponen UI `/instagram` dan modal preview carousel.
2. Bangun komponen UI `/upload-queue` dan drawer editor kurasi berita.
3. Pastikan seluruh label menggunakan sentence case dan tanpa emoji.

## 4. Phase Verification & Git Checkpoint
- Jalankan `npm run lint` dan `npm run typecheck`.
- Commit: `git commit -m "phase 5: core frontend features for stage 1 and stage 2"`

---

# PHASE 6 — Backend & Core Business Logic (Stage 1 & Stage 2 Workers)

## 1. Phase Objective
Mengimplementasikan seluruh logika backend: autentikasi, **Stage 1 IG Fetcher + Sharp `.jpg` Converter**, **Stage 2 Caption Parser + BPS Upload Adapters (API & Playwright)**, Queue Worker, dan Cron Scheduler.

## 2. Scope of Work
- Auth API (`/api/auth/...`) dengan hashing password & HTTP-only cookie.
- **Stage 1 Service**:
  - Fetcher `@bps_sitaro` + deduplikasi `ig_post_id`.
  - Downloader & converter `sharp` ke `.jpg` (quality 88%, max width 1600px, validasi JPEG header).
  - Endpoint `/api/media/[id]` untuk menyajikan file `.jpg` secara aman.
- **Stage 2 Service**:
  - `CaptionParser` (ekstrak judul, bersihkan hashtag opsional).
  - `PlaywrightUploadAdapter` (login Web BPS, isi form, `setInputFiles`, publish, tangkap URL hasil atau screenshot error).
  - `ApiUploadAdapter` (untuk endpoint REST API Web BPS).
  - Sequential Queue Runner dengan retry maksimal 3x dan deteksi blocker (`NEEDS_MANUAL_ACTION`).
- `node-cron` scheduler untuk auto-sync & auto-queue.

## 3. Detailed Implementation Steps
1. Implementasi Auth & protected API helper.
2. Implementasi Stage 1 (`IgSyncService` + `SharpImageProcessor`).
3. Implementasi Stage 2 (`CaptionParser` + `BpsQueueWorker` + `PlaywrightUploadAdapter`).
4. Buat Route Handlers: `/api/instagram/sync`, `/api/instagram/posts`, `/api/upload-queue`, `/api/upload-queue/[id]/approve`, `/api/upload-queue/[id]/retry`.

## 4. Phase Verification & Git Checkpoint
- Uji unit pada `CaptionParser`, `crypto.ts`, dan `SharpImageProcessor` (pastikan output valid `.jpg`).
- Commit: `git commit -m "phase 6: backend logic and stage 1-2 automation workers"`

---

# PHASE 7 — Frontend & Backend Integration

## 1. Phase Objective
Menghubungkan seluruh UI `/dashboard`, `/instagram`, dan `/upload-queue` ke API backend nyata serta menambahkan polling status real-time saat sync/upload berjalan.

## 2. Scope of Work
- Menghubungkan `/dashboard` ke metrik database real.
- Menghubungkan tombol `Sync IG Sekarang` dan galeri `/instagram` ke `/api/instagram/sync` dan `/api/media/[id]`.
- Menghubungkan `ArticleCuratorDrawer` dan aksi `Approve & Upload`, `Skip`, dan `Retry` ke API Stage 2.
- Menambahkan status polling ringan saat ada job berstatus `DOWNLOADING` atau `UPLOADING`.

## 3. Detailed Implementation Steps
1. Ganti data mock di frontend dengan data dari Route Handlers.
2. Tambahkan feedback state (loading, success toast, error alert) sesuai standar response API.
3. Uji alur end-to-end lokal: Sync IG → `.jpg` tersimpan → Edit & Approve → Masuk antrean upload.

## 4. Phase Verification & Git Checkpoint
- Jalankan `npm run typecheck` dan `npm run build`.
- Commit: `git commit -m "phase 7: frontend and backend integration"`

---

# PHASE 8 — Additional Features & Product Completion

## 1. Phase Objective
Menyelesaikan halaman `/logs` (audit trail & preview screenshot error) dan `/settings` (konfigurasi IG, kredensial Web BPS terenkripsi, scheduler cron, mode Semi-Auto/Full-Auto), serta fitur unduh `.zip` carousel.

## 2. Scope of Work
- Halaman `/logs` dengan filter `STAGE_1` / `STAGE_2` / `FAILED` dan modal preview screenshot error Playwright.
- Halaman `/settings` untuk update pengaturan tanpa restart server, termasuk tombol **Test Koneksi Web BPS**.
- Endpoint unduh `.zip` untuk seluruh slide `.jpg` dalam satu post carousel.

## 3. Detailed Implementation Steps
1. Implementasi `/api/logs` dan halaman `/logs`.
2. Implementasi `/api/settings` (enkripsi AES-256 saat simpan) dan halaman `/settings`.
3. Implementasi `/api/instagram/posts/[id]/download-zip`.

## 4. Phase Verification & Git Checkpoint
- Verifikasi kredensial tersimpan terenkripsi di database dan tidak bocor di response API.
- Commit: `git commit -m "phase 8: logs, encrypted settings, and batch zip download"`

---

# PHASE 9 — Testing, Unslop UI Audit & Security Optimization

## 1. Phase Objective
Menjalankan pengujian menyeluruh (unit, integrasi, E2E Playwright), melakukan **Unslop UI Audit Pass**, serta memverifikasi keamanan dan performa aplikasi.

## 2. Scope of Work
- Unit & integration tests (deduplikasi, `.jpg` converter, caption parser, AES-256 encryption).
- E2E test Playwright untuk alur login, halaman `/instagram`, `/upload-queue`, dan `/settings`.
- **Unslop Audit Pass** menggunakan checklist `.agents/skills/unslop/SKILL.md`:
  - Cek 4px grid, alignment ikon/angka, kontras aksen, zero emoji, sentence case, `tabular-nums`, dan tidak ada `transition-all` / `animate-pulse`.
- Security audit (`npm audit`, cek proteksi path traversal `/api/media/[id]`).

## 3. Detailed Implementation Steps
1. Jalankan seluruh test suite dan perbaiki temuan.
2. Lakukan audit visual & kode terhadap seluruh halaman berdasarkan Unslop checklist.
3. Jalankan `npm run build` production check.

## 4. Phase Verification & Git Checkpoint
- Pastikan seluruh test lulus dan `npm run build` sukses 0 error.
- Commit: `git commit -m "phase 9: testing, unslop ui audit, and security hardening"`

---

# PHASE 10 — Production Deployment & Release

## 1. Phase Objective
Menyiapkan konfigurasi deployment produksi (Docker Compose / VPS) dengan persistent volume untuk database dan folder `storage/downloads/*.jpg`, serta dependency browser Playwright.

## 2. Scope of Work
- Membuat `Dockerfile` (berbasis image Node.js + Playwright system dependencies) dan `docker-compose.yml`.
- Mengonfigurasi volume persisten untuk `storage/` dan database.
- Menulis `README.md` panduan instalasi, konfigurasi `.env`, dan cara pemeliharaan selector Web BPS.
- Smoke test di environment produksi/staging.

## 3. Detailed Implementation Steps
1. Buat `Dockerfile` dan `docker-compose.yml`.
2. Uji build container dan pastikan `sharp` + `playwright` berjalan normal di dalam container.
3. Lakukan smoke test alur penuh: Login → Sync IG → Download `.jpg` → Kurasi & Upload ke target uji.

## 4. Phase Verification & Git Checkpoint
- Pastikan aplikasi berjalan stabil dan dokumentasi `README.md` lengkap.
- Commit: `git commit -m "phase 10: production deployment configuration and release"`

---

# PART C — GLOBAL AI CODING RULES

1. **Strict Phase Scope**: Kerjakan hanya phase yang sedang aktif.
2. **TypeScript Strict**: Tidak menggunakan `any` sembarangan; validasi semua input API dengan Zod.
3. **Unslop UI Enforcement**: Setiap komponen baru wajib mematuhi Section 10 PRD (4px grid, Lucide 16/18px stroke 1.5, zero emoji, sentence case, `tabular-nums`, tanpa gradien/glow/blur dekoratif).
4. **Secret Safety**: Kredensial Web BPS dan session IG hanya boleh didekripsi di server-side worker.
5. **Idempotency**: Jangan pernah menghapus pengecekan `ig_post_id` atau `bps_published_url` sebelum eksekusi download/upload.

---

# PART D — GIT & EXECUTION RULES

## D.1 Commit Setiap Sesi / Phase
Setiap selesai satu sesi chat atau satu phase yang terverifikasi, wajib melakukan Git commit:

```bash
git status
git add .
git commit -m "<pesan commit deskriptif>"
```

## D.2 Commit Convention per Phase

| Phase | Commit Message                                                     |
| ----- | ------------------------------------------------------------------ |
| 0     | `docs: add point web, PRD, and sequential development playbook`    |
| 1     | `phase 1: project bootstrap`                                       |
| 2     | `phase 2: technical architecture and database schema`              |
| 3     | `phase 3: unslop design system and ui tokens`                      |
| 4     | `phase 4: frontend foundation and app shell`                       |
| 5     | `phase 5: core frontend features for stage 1 and stage 2`          |
| 6     | `phase 6: backend logic and stage 1-2 automation workers`          |
| 7     | `phase 7: frontend and backend integration`                        |
| 8     | `phase 8: logs, encrypted settings, and batch zip download`        |
| 9     | `phase 9: testing, unslop ui audit, and security hardening`        |
| 10    | `phase 10: production deployment configuration and release`        |

---

# PART E — COMMAND CHEAT SHEET

```bash
# Development
npm run dev
npm run build
npm run lint
npm run typecheck

# Prisma
npx prisma generate
npx prisma migrate dev
npx prisma studio

# Playwright & Testing
npx playwright install chromium
npm test
npx playwright test

# Git
git status
git add .
git commit -m "phase X: ..."
git log --oneline -5
```

---

# PART F — FINAL CHECKLIST & SUMMARY

Sebelum menyatakan proyek selesai di Phase 10:
- [ ] Tahap 1 berhasil mengambil konten `@bps_sitaro` dan menyimpan file `.jpg` valid tanpa duplikasi.
- [ ] Tahap 2 berhasil melakukan kurasi dan auto-upload ke Web BPS (mode Semi-Auto & Full-Auto berfungsi).
- [ ] Kredensial Web BPS terenkripsi AES-256 dan tidak terekspos ke client.
- [ ] Seluruh UI lolos audit **Unslop** (`.agents/skills/unslop/SKILL.md`).
- [ ] Seluruh phase telah melalui verifikasi dan tercatat di Git commit history.
