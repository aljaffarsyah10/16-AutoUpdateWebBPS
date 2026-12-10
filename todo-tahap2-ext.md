# Todo Tahap 2 (Ekstensi Browser) — Sinkronisasi & Cek Berita Web BPS via Browser Extension

Dokumen ini berisi rencana implementasi **alternatif sementara tanpa auto-auth Playwright**: menggunakan **Chrome/Edge Browser Extension (Manifest V3)** yang berjalan di browser tempat user sudah login secara manual ke `https://web-be.apps.bps.go.id`.

---

## Mengapa Pendekatan Browser Extension Cocok?
- User login manual sekali di browser normal (Chrome/Edge), sehingga SSO BPS, OTP/2FA, atau CAPTCHA ditangani langsung oleh browser user.
- Extension dengan `host_permissions` ke `https://web-be.apps.bps.go.id/*` dan URL aplikasi lokal (`http://localhost:3000/*`) otomatis memakai sesi/cookie aktif browser tersebut untuk:
  1. Mengambil **3 berita terakhir** dari `https://web-be.apps.bps.go.id/berita` (DOM `#sortableTable` atau endpoint `berita/ajax-list`) lalu mengirimkannya ke aplikasi ini agar tampil di halaman `/bps-berita`.
  2. *(Opsional lanjutan)* Mengisi form `/berita/create` langsung di tab browser yang sudah login dari data antrean `/upload-queue`.

---

## 1. Backend Aplikasi Next.js (Penerima Data dari Extension)

- [x] **Tambahkan penyimpanan snapshot 3 berita terakhir Web BPS (`AppSetting` atau model/file cache)**
  - Simpan payload `{ items, latestDate, sourceUrl, syncedAt, syncedBy: "EXTENSION" }` agar halaman `/bps-berita` dapat menampilkan data terbaru yang dikirim oleh extension meskipun tanpa Playwright.
- [x] **Buat token autentikasi ringan untuk Extension (`extension_sync_token`)**
  - Tambahkan field/setting `bps_extension_token` (atau generate token acak di `/settings` / `/bps-berita`) sehingga hanya extension milik user yang dapat mengirim data ke endpoint lokal.
- [x] **Buat endpoint `POST /api/bps-berita/extension-sync` (`src/app/api/bps-berita/extension-sync/route.ts`)**
  - Validasi header `x-extension-token` terhadap `bps_extension_token`.
  - Validasi body JSON dengan Zod: `{ sourceUrl, latestDate?, items: Array<{ no, jenisKegiatan, judul, tanggal }> }` (maks. 3–10 item, sanitasi string).
  - Simpan snapshot ke storage/DB dan catat ke `ActivityLog` (`STAGE_2`, `SYNC_BPS_BERITA_EXTENSION`).
  - Dukung header CORS terbatas untuk origin extension (`chrome-extension://*` / `moz-extension://*`) pada preflight `OPTIONS` dan `POST`.
- [x] **Perbarui `GET /api/bps-berita/latest` (`src/app/api/bps-berita/latest/route.ts`)**
  - Prioritaskan/tampilkan data snapshot terbaru dari Extension jika tersedia (disertai timestamp `syncedAt` dan label sumber `Browser Extension`), sambil tetap mempertahankan opsi cek via Playwright jika sesi tersimpan.

---

## 2. Chrome/Edge Extension (Manifest V3) — Folder `extension/`

- [x] **Buat struktur dasar extension Manifest V3 (`extension/manifest.json`)**
  - `manifest_version: 3`
  - `permissions`: `["activeTab", "scripting", "storage"]`
  - `host_permissions`: `["https://web-be.apps.bps.go.id/*", "http://localhost:3000/*"]`
  - `action`: `popup.html` + `popup.js`
  - `content_scripts` untuk `https://web-be.apps.bps.go.id/berita*`
- [x] **Buat Content Script pembaca tabel berita (`extension/content-berita.js`)**
  - Membaca baris dari `#sortableTable tbody tr` (kolom `No`, `Jenis Kegiatan`, `Judul (Indonesia)`, `Tanggal`), atau memanggil `fetch("/berita/ajax-list", { credentials: "include" })` langsung dari konteks halaman yang sudah login.
  - Mengambil maksimal 3 berita teratas beserta `latestDate`, lalu mengembalikan ke `popup.js` / `background.js`.
  - Jika halaman terdeteksi masih di halaman login/SSO (`sso.bps.go.id` atau `input[type="password"]`), kembalikan status `NEEDS_MANUAL_LOGIN`.
- [x] **Buat Popup UI Extension (`extension/popup.html` & `extension/popup.js`)**
  - Input konfigurasi **URL Aplikasi Lokal** (default `http://localhost:3000`) dan **Extension Token** (disimpan di `chrome.storage.local`).
  - Tombol **"Ambil 3 Berita Terakhir & Kirim ke Aplikasi"**:
    - Cek tab aktif (atau buka/cari tab `web-be.apps.bps.go.id/berita`).
    - Ekstrak 3 berita terakhir, tampilkan pratinjau singkat di popup, lalu `POST` ke `/api/bps-berita/extension-sync`.
    - Tampilkan status sukses/gagal langsung di popup.

---

## 3. Pembaruan Halaman `/bps-berita` (`src/app/bps-berita/page.tsx`)

- [x] **Tampilkan sumber data & status sinkronisasi dari Extension**
  - Tampilkan badge sumber data (`Browser Extension` vs `Playwright Session`) dan waktu sinkronisasi terakhir.
  - Tampilkan **Extension Token** (mask/copy) + panduan singkat cara pasang extension (`chrome://extensions` → Developer Mode → *Load unpacked* folder `extension/`) di panel bantuan halaman `/bps-berita`.
  - Tambahkan polling/tombol refresh ringan agar data yang baru dikirim dari extension langsung muncul di tabel `/bps-berita`.

---

## 4. Pengembangan Lanjutan Tahap 2 via Extension *(Opsional Setelah Cek Berita Berjalan)*

- [x] **Auto-fill form `https://web-be.apps.bps.go.id/berita/create` dari antrean aplikasi**
  - Extension mengambil 1 job (tanggal `> latestDate`) dari `GET /api/bps-berita/extension-queue` (plus file `.jpg` `<= 149 KB` dari `/api/bps-berita/extension-media/[id]`), lalu mengisi `#jenis_kegiatan`, `#date`, `#foto`, `#judul_ind_get`, `#rincian_ind`, `#judul_eng_get`, `#rincian_eng`, dan `#tags` di tab Web BPS yang sudah login.

---

## 5. Pengujian (Test-First)

- [x] **Unit & integration test endpoint `/api/bps-berita/extension-sync`**
  - Uji penolakan token tidak valid (`401`), validasi payload Zod (`400`), penyimpanan snapshot 3 berita terakhir, serta pembacaan kembali di `GET /api/bps-berita/latest`.
- [x] **Unit test parser DOM/JSON extension**
  - Uji ekstraksi 3 baris berita dari struktur `#sortableTable` dan `/berita/ajax-list` pada skrip extension.
