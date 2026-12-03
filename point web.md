# Poin-Poin Detail Aplikasi Web Auto-Update Konten Instagram ke Web BPS

Dokumen ini merupakan spesifikasi rinci (**Tahap 1**, **Tahap 2**, **Arsitektur & Data**, serta **Prioritas MVP**) sebagai acuan langsung untuk menghasilkan **PRD (Product Requirements Document)** dan **Sequential Development Playbook**.

---

## 1. Identitas & Konsep Produk

### 1.1 Gambaran Umum
- **Nama Konsep Aplikasi**: BPS Sitaro Content Sync (Auto-Update Web BPS)
- **Tujuan Utama**: Mengotomatiskan alur kerja publikasi konten dari akun Instagram resmi `@bps_sitaro` ke website resmi BPS — dimulai dari pengambilan & konversi konten gambar menjadi file `.jpg` (Tahap 1), hingga proses kurasi dan auto-upload ke Web BPS (Tahap 2).
- **Target Pengguna**:
  1. **Operator / Admin Humas & IPDS**: Menjalankan sinkronisasi, meninjau/mengedit caption sebelum tayang, memantau antrean upload.
  2. **Super Admin**: Mengatur kredensial akun IG/Web BPS, jadwal otomasi (cron), mode publikasi, dan manajemen user.

### 1.2 Masalah yang Diselesaikan
1. Admin harus mengunduh gambar dari Instagram `@bps_sitaro` secara manual satu per satu.
2. Format gambar dari web/IG sering bukan `.jpg` (misal `.webp` atau `.png`) atau ukurannya terlalu besar untuk form upload Web BPS.
3. Admin harus menyalin caption, merapikan teks/hashtag, lalu login dan mengunggah ulang secara manual ke CMS/Admin Web BPS.
4. Rawan terjadi keterlambatan update berita, lupa upload, atau duplikasi konten yang sudah pernah ditayangkan.

---

## 2. Tahap 1 — Pengambilan & Pengunduhan Konten Instagram (`@bps_sitaro`)

### 2.1 Konfigurasi Sumber & Filter Pengambilan
- **Target Akun**: Default `@bps_sitaro` (disimpan di pengaturan agar fleksibel jika ada perubahan username).
- **Parameter Pengambilan (Fetch Settings)**:
  - Batas jumlah postingan per sekali sync (misal: 5, 10, atau 20 post terbaru).
  - Filter rentang tanggal (opsional saat sync manual).
  - Mode *Incremental Sync*: Hanya mengambil postingan yang lebih baru dari `published_at` atau `ig_post_id` terakhir yang tersimpan.
- **Penanganan Tipe Postingan**:
  - `IMAGE` (Single Image): Ambil gambar utama.
  - `CAROUSEL` (Album/Multiple Slides): Ambil seluruh gambar slide secara berurutan.
  - `VIDEO` / `REELS`: Opsi di pengaturan untuk **skip** atau **ambil thumbnail/cover `.jpg`-nya saja**.

### 2.2 Mekanisme Fetching & Ekstraksi Metadata
- **Metode Pengambilan**:
  - Mendukung arsitektur *fetcher adapter* sehingga bisa memakai **Instagram Graph API** (jika tersedia token akun bisnis/Meta) atau **Scraper/Fetcher Worker** (misal berbasis Playwright / Python `instaloader`) dengan pengaturan *user-agent*, *session cookie* opsional, dan *rate-limit delay* agar aman dari pemblokiran.
- **Metadata yang Diekstrak & Disimpan**:
  - `ig_post_id` (unique ID dari Instagram).
  - `shortcode` & `permalink` (URL asli postingan IG).
  - `published_at` (waktu posting di Instagram).
  - `caption_raw` (teks caption lengkap apa adanya).
  - `media_type` (`IMAGE`, `CAROUSEL`, `VIDEO`).
  - `media_count` (jumlah slide gambar).

### 2.3 Pipeline Download, Konversi `.jpg` & Penyimpanan
- **Konversi Wajib ke `.jpg`**:
  - Setiap media yang diunduh diproses melalui modul *image processor* (misal `sharp` di Node.js atau `Pillow` di Python).
  - Format selain `.jpg` (`.webp`, `.png`, dll.) otomatis dikonversi ke `.jpg` (JPEG) dengan kualitas optimal (misal 85–90%).
  - **Optimasi Ukuran File**: Opsi batas maksimal ukuran file (misal max 2 MB atau resize lebar maksimal 1600px) agar selalu lolos validasi upload Web BPS.
- **Aturan Penamaan & Struktur Folder**:
  - Folder terstruktur per bulan: `storage/downloads/YYYY-MM/`
  - Format nama file konsisten: `YYYYMMDD_<shortcode>_<slide_index>.jpg` (contoh: `20261203_CxYz123_01.jpg`).
- **Validasi Integritas File**:
  - Memastikan file benar-benar tersimpan di disk, ukuran > 0 byte, dan header file valid sebagai JPEG sebelum status berubah menjadi `DOWNLOADED`.

### 2.4 Deduplikasi & State Management (Tahap 1)
- **Cek Duplikasi**: Sebelum mengunduh, sistem memeriksa `ig_post_id` di database. Jika sudah ada dengan status `DOWNLOADED` atau `PUBLISHED`, sistem melewati (skip) post tersebut.
- **Status Siklus Hidup Tahap 1**:
  - `DISCOVERED` → Post ditemukan saat sync.
  - `DOWNLOADING` → Sedang proses unduh & konversi `.jpg`.
  - `DOWNLOADED` → Semua file `.jpg` valid dan siap masuk ke Tahap 2.
  - `FAILED_DOWNLOAD` → Gagal unduh/konversi (menyimpan pesan error & tombol retry).

### 2.5 Fitur UI Dashboard Tahap 1
- **Tombol "Sync IG Sekarang"**: Menjalankan job pengambilan konten secara manual dengan indikator status/progress.
- **Jadwal Otomatis (Auto-Sync Scheduler)**: Pengaturan cron/interval (misal tiap 1 jam, 3 jam, 6 jam, atau jam tertentu setiap hari).
- **Galeri & Daftar Konten `.jpg`**:
  - Tampilan grid/tabel berisi thumbnail `.jpg`, tanggal post, potongan caption, jumlah slide, dan badge status.
  - Modal detail untuk melihat semua slide `.jpg`, membaca caption penuh, mengunduh file `.jpg` (atau `.zip` untuk carousel) ke komputer lokal, atau menghapus/mengunduh ulang item.

---

## 3. Tahap 2 — Kurasi, Auto-Upload & Update Konten ke Web BPS

### 3.1 Persiapan & Kurasi Konten (Caption → Berita Web BPS)
- **Auto-Parser Caption**:
  - Sistem otomatis memisahkan `caption_raw` menjadi draf field Web BPS:
    - **Judul Berita**: Diambil dari baris pertama caption (atau diringkas maksimal N karakter), dapat diedit.
    - **Isi / Deskripsi Berita**: Paragraf caption yang dibersihkan dari karakter berlebih atau daftar hashtag di akhir (opsional melalui toggle *Auto-Clean Hashtags*).
    - **Kategori / Tag Default**: Dapat diatur default-nya (misal: "Berita", "Kegiatan", atau "Infografis").
    - **Pemilihan Gambar**: Jika carousel, admin/sistem dapat menentukan gambar slide ke-1 sebagai thumbnail utama, dan slide lainnya sebagai gambar lampiran (atau digabung sesuai dukungan Web BPS).
- **Dua Mode Operasi Publikasi**:
  1. **Mode Semi-Auto / Approval (Direkomendasikan sebagai default)**:
     - Konten hasil Tahap 1 masuk ke status `READY_FOR_REVIEW`.
     - Admin meninjau gambar `.jpg` & mengedit judul/isi jika perlu, lalu klik **"Approve & Upload ke Web BPS"**.
  2. **Mode Full-Auto**:
     - Begitu Tahap 1 selesai (`DOWNLOADED`), konten langsung otomatis diproses parser dan masuk antrean upload (`QUEUED_FOR_UPLOAD`) tanpa menunggu klik admin.

### 3.2 Mekanisme Auto-Upload ke Web BPS
Karena sistem internal Web BPS bisa berbeda-beda (ada yang menyediakan API, ada yang hanya berupa CMS/portal admin web), Tahap 2 dirancang menggunakan **Upload Adapter Pattern**:
- **Adapter A — REST API / CMS Endpoint** (jika Web BPS memiliki API):
  - Mengirim HTTP `POST` (`multipart/form-data`) berisi metadata berita + file `.jpg` menggunakan API Key / Bearer Token / Session Cookie.
- **Adapter B — Browser Automation (Playwright / Puppeteer Worker)** (jika Web BPS tidak punya API publik):
  - Worker membuka browser headless secara otomatis ke URL Admin Web BPS.
  - Melakukan login menggunakan kredensial tersimpan (dan menyimpan session/cookies agar tidak login berulang kali).
  - Navigasi ke halaman **Tambah Berita / Publikasi**.
  - Mengisi field form (Judul, Isi Berita, Tanggal, Kategori) dan melakukan `setInputFiles` untuk mengunggah file `.jpg` dari storage lokal.
  - Menekan tombol **Simpan / Publish**, lalu memverifikasi respons sukses dan mengambil URL halaman berita yang baru terbit.

### 3.3 Keamanan Kredensial, Retry & Penanganan Kendala
- **Penyimpanan Kredensial Aman**:
  - Username, password admin Web BPS, URL login, dan API token disimpan terenkripsi (AES-256) di database atau `.env` server; tidak pernah dikirim ke client/browser frontend.
- **Antrean Sequential & Retry Mechanism**:
  - Upload ke Web BPS diproses melalui *job queue* secara berurutan (1 per 1) agar tidak membebani server Web BPS.
  - Jika terjadi kegagalan sementara (network timeout, server Web BPS 502/503), sistem otomatis melakukan **retry hingga 3x** dengan jeda waktu (*exponential backoff*).
- **Deteksi Blocker Otomatis**:
  - Jika worker mendeteksi adanya **CAPTCHA**, **2FA/OTP**, atau **perubahan struktur form HTML Web BPS**, proses dihentikan dengan aman, status diubah menjadi `NEEDS_MANUAL_ACTION`, dan admin diberi notifikasi agar bisa menindaklanjuti.
- **Anti-Duplikasi Upload**:
  - Konten yang sudah memiliki `bps_post_id` atau `bps_published_url` dengan status `PUBLISHED` dikunci agar tidak pernah ter-upload ulang secara tidak sengaja.

### 3.4 Status Siklus Hidup & Dashboard Monitoring (Tahap 2)
- **Status Siklus Hidup Tahap 2**:
  - `READY_FOR_REVIEW` → Menunggu kurasi/approval admin (pada mode Semi-Auto).
  - `QUEUED_FOR_UPLOAD` → Sudah disetujui / masuk antrean worker.
  - `UPLOADING` → Sedang proses unggah ke Web BPS.
  - `PUBLISHED` → Berhasil terupdate di Web BPS (menyimpan timestamp & link berita).
  - `FAILED_UPLOAD` / `NEEDS_MANUAL_ACTION` → Gagal upload (menyimpan detail error/screenshot error untuk debugging + tombol **Retry**).
- **Fitur UI Dashboard Tahap 2**:
  - **Halaman Antrean & Kurasi**: Daftar konten siap upload, editor cepat (judul, isi, kategori, preview `.jpg`), tombol Approve/Upload/Skip.
  - **Riwayat Publikasi Web BPS**: Tabel konten yang sudah tayang lengkap dengan link menuju Web BPS.
  - **Log Aktivitas & Audit Trail**: Catatan waktu eksekusi setiap tahap, hasil worker, dan error trace.
  - **Notifikasi**: Alert di dashboard + opsi webhook ke Telegram/WhatsApp/Email saat auto-update sukses atau gagal.

---

## 4. Rancangan Struktur Aplikasi, Data & Tech Stack (Persiapan PRD & Playbook)

### 4.1 Rencana Halaman Web (Routes)
- `/login` — Autentikasi admin aplikasi.
- `/dashboard` — Ringkasan metrik (total post IG terambil, total `.jpg` siap, antrean upload, sukses tayang, status scheduler & error terbaru).
- `/instagram` — Manajemen Tahap 1 (trigger sync manual, galeri `.jpg`, detail carousel & caption, download lokal).
- `/upload-queue` — Manajemen Tahap 2 (kurasi konten, editor judul/isi, antrean upload, tombol approve/retry, riwayat tayang).
- `/logs` — Log eksekusi sinkronisasi IG, konversi `.jpg`, dan aktivitas worker upload ke Web BPS.
- `/settings` — Pengaturan akun target IG (`bps_sitaro`), interval scheduler, mode publikasi (Auto / Approval), konfigurasi koneksi & kredensial Web BPS, serta notifikasi.

### 4.2 Entitas Data Utama (Database Schema)
1. `users` — Akun admin pengelola aplikasi web ini.
2. `ig_posts` — Data postingan Instagram (`ig_post_id`, `shortcode`, `permalink`, `caption_raw`, `published_at`, `media_type`, `fetch_status`).
3. `ig_media_files` — File `.jpg` hasil download & konversi (`post_id`, `slide_index`, `file_path`, `file_name`, `file_size`, `width`, `height`, `is_primary`).
4. `bps_publish_jobs` — Data kurasi & antrean upload Tahap 2 (`post_id`, `edited_title`, `edited_content`, `category`, `upload_status`, `retry_count`, `bps_published_url`, `error_message`, `published_to_bps_at`).
5. `activity_logs` — Jejak audit & log eksekusi worker (`stage`, `action`, `status`, `message`, `metadata_json`, `created_at`).
6. `system_settings` — Konfigurasi dinamis (target IG, cron schedule, mode auto/manual, konfigurasi adapter Web BPS terenkripsi).

### 4.3 Rekomendasi Tech Stack
- **Frontend & Backend Web**: Next.js (App Router) + TypeScript + Tailwind CSS + shadcn/ui.
- **Database & ORM**: PostgreSQL (atau SQLite untuk deployment lokal ringan) + Prisma ORM.
- **Image Processing**: `sharp` (konversi & optimasi `.jpg`).
- **Automation & Worker**: Node.js background worker + Playwright (untuk otomasi upload Web BPS & fallback fetcher IG).
- **Scheduler**: Node-cron / BullMQ / job scheduler internal.

---

## 5. Pembagian Prioritas Fitur (MVP Roadmap)

- **P0 (Core MVP — Wajib Ada)**:
  - Autentikasi admin aplikasi.
  - Tahap 1: Fetch post dari `@bps_sitaro`, download & konversi ke `.jpg`, deduplikasi, galeri preview.
  - Tahap 2: Kurasi/edit judul & isi, mekanisme upload ke Web BPS (API/Playwright), antrean upload & status tayang.
  - Pengaturan dasar (kredensial Web BPS, mode manual/auto).
- **P1 (Supporting Features)**:
  - Scheduler otomatis (cron) untuk Tahap 1 & Tahap 2.
  - Auto-retry saat upload gagal + log aktivitas rinci + screenshot error jika Playwright gagal.
  - Auto-clean caption/hashtag parser.
- **P2 (Future Enhancements)**:
  - Notifikasi Telegram/WhatsApp/Email.
  - Dukungan multi-akun Instagram atau multi-kanal output selain Web BPS.
  - AI Caption Summarizer untuk merapikan caption IG menjadi gaya bahasa berita formal BPS secara otomatis.

---

## 6. Poin Konfirmasi Sebelum Generate PRD & Playbook
Silakan konfirmasi 4 hal berikut (atau beri tahu jika ingin langsung memakai asumsi default):
1. **Cara Upload ke Web BPS**: Apakah Web BPS punya **API** untuk upload berita, atau harus lewat **login halaman admin web** (pakai Playwright)? *(Default jika belum pasti: kita siapkan Adapter Playwright sebagai utama + opsi API).*
2. **Alur Publikasi Default**: Apakah setelah `.jpg` terunduh ingin **Mode Semi-Auto (Review/Approve dulu di dashboard)** atau **Full-Auto langsung upload**? *(Default: mendukung keduanya dengan Semi-Auto sebagai default aman).*
3. **Database & Deployment**: Apakah aplikasi ini akan dijalankan di **VPS / Server lokal kantor (SQLite/PostgreSQL + Docker)** atau **Cloud (Vercel + Supabase)**? *(Catatan: untuk Playwright & penyimpanan file `.jpg` lokal + cron, VPS/server lokal atau Docker jauh lebih optimal).*
4. **Penamaan & Detail Lain**: Apakah ada ketentuan khusus terkait format berita Web BPS (misal wajib ada field tertentu seperti nama penulis, tag khusus, atau batas ukuran maksimal `.jpg` tertentu)?
