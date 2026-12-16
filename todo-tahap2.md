# Todo Tahap 2 — Auto-Upload Konten ke Web BPS (`web-be.apps.bps.go.id/berita/create`)

Dokumen ini berisi daftar pekerjaan untuk **Tahap 2**: mengambil gambar `.jpg` hasil download Tahap 1 beserta hasil kurasi/caption, lalu mengirim dan mengunggahnya ke portal admin Web BPS pada halaman:
`https://web-be.apps.bps.go.id/berita/create`

Referensi struktur DOM halaman target diambil dari [`note.md`](note.md).

---

## Ringkasan Pemetaan Form Web BPS (`note.md`) vs Kondisi Kode Saat Ini

| Field / Elemen di `web-be.apps.bps.go.id/berita/create` | Selector / Aturan di `note.md` | Status Implementasi Saat Ini |
|---|---|---|
| **Jenis Kegiatan** (`required`) | `select#jenis_kegiatan[name="jenis_kegiatan"]` — Opsi: `"Siaran Pers"`, `"Sensus dan Survey"`, `"Statistik Lain"` | Sudah diimplementasikan (default `"Statistik Lain"`, 3 opsi resmi di DB, payload, UI, dan adapter) |
| **Tanggal** (`required`) | `input#date[name="date"]` (`bootstrap-datepicker`) | Sudah diimplementasikan (`newsDate` di DB/UI + pengisian `#date` di `PlaywrightBpsUploadAdapter`) |
| **Foto** (`required`) | `input#foto[name="foto"]` (`accept=".jpg,.jpeg,.gif,.png"`, **max-size: 150KB**, single file) | Sudah diimplementasikan (`ensureUploadableJpgWithinLimit` auto-kompres ulang ke `<= 149 KB` sebelum `setInputFiles`) |
| **Judul (Indonesia)** (`required`) | `input#judul_ind_get[name="judul_ind_get"]` (max 255 karakter, counter `#judul_counter_ind`) | Sudah diimplementasikan (limit 255 karakter + `#judul_ind_get`) |
| **Rincian (Indonesia)** (`required`) | Editor **Quill.js** `#rincian_ind` + hidden input `#rincian_ind_get[name="rincian_ind_get"]` | Sudah diimplementasikan (isi `.ql-editor` + sinkron hidden input `#rincian_ind_get`) |
| **Judul (English)** (`required`) | Tab `#nav-eng-tab` → `input#judul_eng_get[name="judul_eng_get"]` (max 255 karakter) | Sudah diimplementasikan (`editedTitleEn` di DB/UI + auto-translate `ID → EN` + `#judul_eng_get`) |
| **Rincian (English)** (`required`) | Tab `#nav-eng-tab` → Editor **Quill.js** `#rincian_eng` + hidden input `#rincian_eng_get[name="rincian_eng_get"]` | Sudah diimplementasikan (`editedContentEn` di DB/UI + auto-translate `ID → EN` + `#rincian_eng`) |
| **Tags** (Opsional) | `input#tags[name="tags"]` (max 100 karakter, dipisah koma `,`) | Sudah diimplementasikan (`caption-parser.ts` strip `#`, max 100 karakter + `#tags`) |
| **Tombol Submit** | `button#simpan` (`type="button"`, bukan `type="submit"`, ditangani `berita-create.js` + SweetAlert2) | Sudah diimplementasikan (klik `#simpan` + verifikasi SweetAlert2 / `#ajax-alert-container` / redirect) |
| **CSRF & Session** | `input[name="csrf_test_name"]`, `#app-config`, `idle-timer` 900s, login/SSO BPS | Sudah diimplementasikan (`storage/sessions/bps-storage-state.json` + `/api/settings/bps-session`; menunggu verifikasi live SSO) |

---

## 1. Persiapan Data, Schema & Parser Konten

- [x] **Perbarui skema database (`prisma/schema.prisma`) pada model `BpsPublishJob`**
  - Tambahkan field untuk kebutuhan form Web BPS:
    - `editedTitleEn String?` (Judul English)
    - `editedContentEn String?` (Rincian English)
    - `tags String?` (Maks. 100 karakter, dipisah koma)
    - `newsDate DateTime?` (Tanggal berita untuk field `#date`, default dari `IgPost.publishedAt`)
  - Sesuaikan default `category` dari `"Berita"` menjadi salah satu nilai valid Web BPS (misal `"Statistik Lain"` atau `"Siaran Pers"`), dan sinkronkan dengan database (`prisma db push` & `prisma generate`).

- [x] **Perbarui kontrak payload (`src/lib/adapters/types.ts`)**
  - Perbarui `BpsUploadPayloadSchema`:
    - `title` max 255 karakter (sesuai `#judul_counter_ind`).
    - Tambahkan `titleEn` (`min(1).max(255)`), `contentEn` (`min(1)`), `tags` (`max(100).optional()`), dan `category` enum/validasi (`"Siaran Pers" | "Sensus dan Survey" | "Statistik Lain"`).
    - Pastikan `publishedAt` / `newsDate` tersedia untuk mengisi `#date`.

- [x] **Perbarui `caption-parser.ts` untuk ekstraksi `tags` & format siap Quill**
  - Konversi `hashtags` hasil ekstraksi menjadi string `tags` dipisah koma tanpa `#` (contoh: `bps, sitaro, statistik`) dengan batas maksimal 100 karakter.
  - Sediakan helper pembersihan paragraf agar rapi saat dimasukkan ke editor Quill (`#rincian_ind` & `#rincian_eng`).

- [x] **Tambahkan layanan auto-translate / draf English (`ID → EN`)**
  - Karena tab English (`#judul_eng_get` & `#rincian_eng_get`) berstatus `required` di Web BPS, buat mekanisme pengisian otomatis draf bahasa Inggris (misalnya lewat LLM/Translation API yang dikonfigurasi di `.env`/Settings, atau fallback yang bisa diedit manual di kurasi sebelum upload).

---

## 2. Pembaruan UI Kurasi & Antrean (`/upload-queue` & `/api/upload-queue`)

- [x] **Sesuaikan form kurasi di `src/app/upload-queue/page.tsx` & `src/components/upload-queue/ArticleCuratorDrawer.tsx`**
  - Ubah dropdown **Jenis Kegiatan** menjadi 3 opsi resmi Web BPS: `Siaran Pers`, `Sensus dan Survey`, `Statistik Lain`.
  - Tambahkan input **Tanggal Berita** (`#date`), **Tags** (dengan counter `0 / 100`), serta tab/section **Indonesia** & **English** (Judul + Rincian, beserta counter `0 / 255` untuk judul).
  - Tambahkan tombol **"Auto-Terjemahkan ke English"** (opsional jika sudah ada API translate) agar operator bisa memeriksa sebelum klik Approve.
  - Tampilkan preview foto `.jpg` beserta informasi ukuran file (peringatan jika > 150 KB) dan pilihan slide utama jika postingan IG berupa `CAROUSEL` (karena form Web BPS hanya menerima 1 file pada `input#foto`).

- [x] **Perbarui API `GET/PATCH /api/upload-queue` & `POST /api/upload-queue/[id]`**
  - Validasi dan simpan `editedTitleEn`, `editedContentEn`, `tags`, `newsDate`, dan `category` ke `BpsPublishJob`.
  - Pastikan sebelum masuk status `QUEUED_FOR_UPLOAD`, field wajib (`category`, `editedTitle`, `editedContent`, `editedTitleEn`, `editedContentEn`, dan foto `<= 150 KB`) sudah terisi.

---

## 3. Autentikasi, Session Reuse & Akses Web BPS

- [ ] **Inspeksi alur login & session `https://web-be.apps.bps.go.id`**
  - Pastikan mekanisme login yang dipakai (apakah form login lokal Web BPS atau SSO BPS `sso.bps.go.id`, serta apakah ada CAPTCHA/OTP).
  - Cek format tanggal yang diharapkan oleh `bootstrap-datepicker` di `berita-create.js` (misalnya `yyyy-mm-dd` atau `dd-mm-yyyy`).

- [x] **Implementasikan penyimpanan & pemakaian ulang `storageState` / Session Cookies**
  - Simpan `storageState` Playwright (terenkripsi atau di folder aman `storage/sessions/`) setelah login berhasil agar `PlaywrightBpsUploadAdapter` tidak perlu login ulang pada setiap item antrean.
  - Deteksi jika session kedaluwarsa (terkena `idle-timer` logout atau redirect ke halaman login) lalu lakukan login ulang otomatis atau ubah status ke `NEEDS_MANUAL_ACTION` jika butuh login SSO interaktif/OTP.
  - Tambahkan tombol/alur **"Simpan Session Web BPS"** (atau `testConnection` yang memverifikasi akses langsung ke `/berita/create`) di halaman `/settings`.

---

## 4. Implementasi Uploader Playwright (`src/lib/adapters/bps-uploader.ts`)

- [x] **Sesuaikan `PlaywrightBpsUploadAdapter.uploadPost()` dengan DOM `note.md`**
  - Navigasi langsung ke `https://web-be.apps.bps.go.id/berita/create` (atau URL dari setting `bps_admin_url`).
  - **Validasi pra-upload file foto**: cek ukuran file `.jpg` di disk; jika > 150 KB, kompres ulang otomatis lewat `sharp` sebelum `setInputFiles`.
  - **Isi field utama**:
    - Pilih `select#jenis_kegiatan` (`selectOption`).
    - Isi `input#date` sesuai format datepicker dan trigger event `change` / `changeDate` agar state JS/datepicker sinkron.
    - Upload file ke `input#foto` menggunakan `setInputFiles(payload.primaryImagePath)`.
  - **Isi Tab Indonesia (`#nav-indo`)**:
    - Isi `input#judul_ind_get` (maks 255 karakter).
    - Isi editor Quill `#rincian_ind` (klik `.ql-editor`, isi konten, dan pastikan hidden input `#rincian_ind_get` ikut terisi/tersinkron).
  - **Isi Tab English (`#nav-eng`)**:
    - Klik tab `#nav-eng-tab` dan tunggu `#nav-eng.active` terlihat.
    - Isi `input#judul_eng_get` (maks 255 karakter).
    - Isi editor Quill `#rincian_eng` dan pastikan hidden input `#rincian_eng_get` ikut tersinkron.
  - **Isi Tags**:
    - Jika ada `tags`, isi `input#tags` (maks 100 karakter, dipisah koma).
  - **Submit & Verifikasi Hasil**:
    - Klik `button#simpan` (bukan `button[type="submit"]`).
    - Tangani respons dari `berita-create.js`: tunggu alert sukses SweetAlert2 (`.swal2-popup`), `#ajax-alert-container`, atau redirect ke `https://web-be.apps.bps.go.id/berita`.
    - Jika muncul pesan validasi error (`.invalid-feedback` / SweetAlert error / CSRF expired), ambil screenshot error, batalkan status sukses, dan catat pesan error yang akurat.
    - Jika berhasil, ekstrak URL/ID berita yang baru dibuat (jika tersedia di daftar `/berita` atau respons AJAX) untuk disimpan di `bpsPublishedUrl` / `bpsPostId`.

- [x] **Perbarui `BpsQueueService` (`src/lib/services/bps-queue.service.ts`)**
  - Teruskan field lengkap (`titleEn`, `contentEn`, `tags`, `publishedAt`/`newsDate`, `category`, `primaryImagePath`) ke `uploadPost()`.
  - Pastikan error validasi/selector/auth tidak memicu retry sia-sia (langsung `FAILED_UPLOAD` / `NEEDS_MANUAL_ACTION`), sedangkan error jaringan/timeout/5xx tetap memakai auto-retry exponential backoff yang sudah ada.
- [x] **Implementasikan Auto-Retry Otomatis dengan Exponential Backoff (`BpsQueueService`)** *(dipindahkan dari Tahap 1)*
  - `BpsQueueService` (`src/lib/services/bps-queue.service.ts`) menangani retry otomatis (`MAX_RETRIES = 3`) untuk error jaringan/timeout/5xx sebelum menandai gagal permanen (`FAILED_UPLOAD`).

---

## 5. Pengujian (Test-First & Verifikasi End-to-End)

- [x] **Unit test pemetaan caption → field Web BPS**
  - Uji parsing `tags` (strip `#`, dipisah koma, batas 100 karakter), batas judul 255 karakter, dan validasi `jenis_kegiatan`.

- [x] **Integration test `PlaywrightBpsUploadAdapter` dengan mock HTML dari `note.md`**
  - Sajikan HTML `note.md` (ditambah mock script Quill + handler `#simpan`) di server lokal test, lalu jalankan `PlaywrightBpsUploadAdapter.uploadPost()` untuk memastikan seluruh field (termasuk tab English, Quill `#rincian_ind` & `#rincian_eng`, `#date`, `#foto`, `#tags`, dan `#simpan`) terisi dan terkirim dengan benar sebelum menyentuh server BPS asli.

- [ ] **Uji coba End-to-End ke Web BPS (`staging` / draft test)**
  - Jalankan 1 job dari `/upload-queue` (mode `Semi-Auto`) ke `https://web-be.apps.bps.go.id/berita/create`.
  - Verifikasi berita + gambar `.jpg` berhasil tersimpan di Web BPS, `BpsPublishJob` berubah menjadi `PUBLISHED`, dan tercatat di `ActivityLog`.

---

## 6. Perbaikan & Fitur Lanjutan Upload (Per Konten vs Upload Sekaligus)

Temuan lanjutan dari kondisi `/upload-queue` (`src/app/upload-queue/page.tsx`) dan worker `BpsQueueService` agar proses push ke `https://web-be.apps.bps.go.id/berita/create` lebih fleksibel dan aman:

### 6.1 Pilihan Upload Per Konten vs Upload Sekaligus (Bulk Upload)
- [x] **Tambahkan tombol aksi langsung "Upload Sekarang" per konten di tabel `/upload-queue`**
  - Pada setiap baris berstatus `READY_FOR_REVIEW` / `FAILED_UPLOAD`, sediakan tombol **"Upload"** langsung di kolom Aksi agar operator bisa mengirim 1 konten spesifik ke Web BPS tanpa harus membuka drawer *"Tinjau & edit"* terlebih dahulu.
  - Sediakan mode eksekusi **single-item upload** (`POST /api/upload-queue/[id]/upload-now`) atau approve-only agar operator bisa memilih antara *"Upload 1 konten ini saja"* vs *"Masukkan ke antrean batch"*.

- [x] **Tambahkan seleksi multi-konten & tombol "Upload Terpilih" / "Upload Semua Siap"**
  - Tambahkan checkbox seleksi per baris + **"Pilih Semua"** di tabel `/upload-queue` (untuk status `READY_FOR_REVIEW` dan `FAILED_UPLOAD`).
  - Tambahkan tombol **"Upload Terpilih"** dan **"Upload Semua Siap"** beserta dialog konfirmasi yang menampilkan jumlah konten yang akan dikirim ke Web BPS.
  - Buat endpoint `POST /api/upload-queue/bulk-upload` (menerima `ids?: string[]` atau `mode: "selected" | "all_ready"`, serta opsi `autoTranslateMissing?: boolean` dan `overrideCategory?: "Siaran Pers" | "Sensus dan Survey" | "Statistik Lain"`) untuk memproses antrean secara berurutan (sequential).

- [x] **Tambahkan tombol "Proses Antrean Tertahan" & opsi "Batalkan Antrean"**
  - Sediakan tombol **"Jalankan Antrean"** (`POST /api/upload-queue/process`) di header `/upload-queue` apabila terdapat job berstatus `QUEUED_FOR_UPLOAD` yang belum diproses (misalnya setelah server restart).
  - Sediakan aksi **"Kembalikan ke Draf"** (`POST /api/upload-queue/[id]/cancel`) untuk membatalkan job yang masih berstatus `QUEUED_FOR_UPLOAD` sebelum sempat diunggah.

### 6.2 Auto-Translate Batch, Normalisasi Kategori & Pre-Flight Check
- [x] **Dukungan Auto-Translate otomatis (`ID → EN`) saat Upload Sekaligus**
  - Saat melakukan *Upload Terpilih / Upload Semua*, tambahkan opsi untuk otomatis menerjemahkan `editedTitle` & `editedContent` ke `editedTitleEn` & `editedContentEn` bagi konten yang kolom English-nya masih kosong sebelum dikirim ke Web BPS (serta tampilkan indikator status terjemahan `ID+EN` / `ID saja` di tabel `/upload-queue`).

- [x] **Normalisasi data kategori lama & deteksi otomatis Jenis Kegiatan**
  - Record lama `BpsPublishJob` di database yang masih bernilai `"Berita"`, `"Kegiatan"`, `"Infografis"`, atau `"Pengumuman"` masih tampil di tabel `/upload-queue`; lakukan normalisasi tampilan/data ke `"Siaran Pers"`, `"Sensus dan Survey"`, atau `"Statistik Lain"`, serta tambahkan opsi **Ubah Jenis Kegiatan Massal** sebelum upload sekaligus.
  - Tambahkan heuristik ringan di `caption-parser.ts` (mis. deteksi kata `"siaran pers"` / `"inflasi"` → `"Siaran Pers"`, `"sensus"` / `"survei"` → `"Sensus dan Survey"`).

- [x] **Pre-flight check sebelum Upload Sekaligus dimulai**
  - Sebelum memulai batch upload, periksa: (a) file `.jpg` fisik benar-benar ada di disk dan `<= 150 KB`, (b) kredensial/session Web BPS tersedia, dan (c) tampilkan daftar item yang tidak lolos validasi agar operator bisa memperbaikinya dulu.

### 6.3 Monitoring Progres Batch, Error Screenshot & Keandalan Worker
- [x] **Auto-polling progres & indikator batch berjalan di `/upload-queue`**
  - Saat `queueRunning === true`, lakukan polling otomatis berkala di `/upload-queue` dan tampilkan banner progres real-time (mis. *"Sedang mengunggah 3 dari 10 berita ke Web BPS..."*) beserta jumlah sukses dan gagal.

- [x] **Tampilkan preview `errorScreenshotPath` langsung di `/upload-queue` & `ArticleCuratorDrawer`**
  - Saat job berstatus `FAILED_UPLOAD` atau `NEEDS_MANUAL_ACTION`, tampilkan tautan/modal preview screenshot error dari `/api/logs/screenshots/[jobId]` langsung di halaman `/upload-queue` agar operator tidak perlu berpindah ke halaman `/logs`.

- [x] **Tambahkan jeda antar-upload (*rate-limit delay*) & recovery session saat batch upload**
  - Tambahkan jeda aman (mis. 2–5 detik) antar-item di `BpsQueueService.processQueue()` saat mengunggah banyak berita sekaligus agar tidak memicu rate-limit / error CSRF di server Web BPS.
  - Jika di tengah batch terjadi session expired (`idle-timer` 900s / redirect ke login), bersihkan `storageState` lama dan lakukan re-login otomatis sebelum mencoba ulang item tersebut.

### 6.4 Pengujian Fitur Upload Per Konten & Upload Sekaligus
- [x] **Unit & integration test untuk `bulk-upload`, `upload-now`, dan `cancel` antrean**
  - Uji validasi payload `bulk-upload`, urutan eksekusi sequential, pre-flight check file hilang, serta pembaruan status ke `PUBLISHED` / `FAILED_UPLOAD`.

---

## 7. Upload Konten Setelah Tanggal Terakhir Web BPS via Browser Extension

Karena `latestDate` dari tabel `https://web-be.apps.bps.go.id/berita` sudah diperoleh (disimpan di snapshot extension), hanya konten **setelah tanggal tersebut** yang perlu diunggah ke Web BPS menggunakan **Browser Extension** (`extension/`) dan gambar `.jpg` yang sudah tersedia di `storage/downloads/`.

### 7.1 Filter Tanggal Batas (*Cutoff Date*) & Penandaan Konten Baru
- [x] **Buat helper pembanding tanggal konten terhadap `latestDate` Web BPS (`src/lib/services/bps-extension-sync.service.ts` / `month-filter.ts`)**
  - Konversi `IgPost.publishedAt` / `BpsPublishJob.newsDate` ke format `YYYY-MM-DD` zona waktu WITA (`UTC+8`) dan bandingkan dengan `latestDate` dari snapshot `bps-berita-snapshot.json`.
  - Saring hanya konten dengan tanggal `> latestDate` (setelah tanggal berita terakhir di Web BPS) agar berita yang sudah terbit tidak terunggah ulang.
- [x] **Tampilkan daftar konten kandidat (setelah `latestDate`) di `/bps-berita` & `/upload-queue`**
  - Di halaman `/bps-berita` dan `/upload-queue`, tampilkan indikator/badge **"Setelah Tanggal Web BPS (`> <latestDate>`)"** beserta jumlah konten yang belum tayang di Web BPS.
  - Sediakan tombol **"Siapkan Antrean Setelah `<latestDate>`"** untuk otomatis melengkapi terjemahan `ID → EN` dan menandai job siap dikirim oleh extension.

### 7.2 Backend Pengiriman Antrean & Gambar `.jpg` Storage untuk Extension
- [x] **Buat endpoint `GET /api/bps-berita/extension-queue` (`src/app/api/bps-berita/extension-queue/route.ts`)**
  - Autentikasi menggunakan header `x-extension-token` + CORS untuk origin extension.
  - Kembalikan daftar job (`QUEUED_FOR_UPLOAD` / `READY_FOR_REVIEW`) yang tanggalnya `> latestDate` (urutan terlama ke terbaru atau sesuai pilihan), lengkap dengan `jobId`, `category`, `newsDate`, `editedTitle`, `editedContent`, `editedTitleEn`, `editedContentEn`, `tags`, `primaryMediaFileId`, dan `primaryFileName`.
  - Jalankan auto-translate `ID → EN` otomatis bila `editedTitleEn`/`editedContentEn` masih kosong.
- [x] **Buat endpoint `GET /api/bps-berita/extension-media/[id]` (`src/app/api/bps-berita/extension-media/[id]/route.ts`)**
  - Autentikasi menggunakan header `x-extension-token` + CORS untuk origin extension (karena content script di tab `web-be.apps.bps.go.id` tidak membawa cookie login lokal `bps_session`).
  - Baca file `.jpg` dari `storage/downloads/` menggunakan `resolveStoragePath()`, pastikan ukurannya `<= 149 KB` lewat `ensureUploadableJpgWithinLimit()` (kompres ulang otomatis jika > 149 KB), lalu kirim dengan `Content-Type: image/jpeg`.
- [x] **Buat endpoint `POST /api/bps-berita/extension-upload-result` (`src/app/api/bps-berita/extension-upload-result/route.ts`)**
  - Autentikasi `x-extension-token` + validasi Zod `{ jobId, status: "PUBLISHED" | "FAILED_UPLOAD", bpsPublishedUrl?, errorMessage? }`.
  - Perbarui status `BpsPublishJob` di database dan catat ke `ActivityLog` (`STAGE_2`, `UPLOAD_BPS_EXTENSION`).

### 7.3 Content Script Auto-Fill & Upload `/berita/create` di Extension (`extension/`)
- [x] **Tambahkan content script `extension/content-create.js` untuk `https://web-be.apps.bps.go.id/berita/create*`**
  - Daftarkan di `extension/manifest.json` (`matches: ["https://web-be.apps.bps.go.id/berita/create*"]`).
  - Terima payload job + `ArrayBuffer`/base64 gambar `.jpg` dari popup/background extension, bentuk objek `File` (`new File([blob], fileName, { type: "image/jpeg" })`), dan masukkan ke `input#foto` memakai `DataTransfer` + `dispatchEvent(new Event("change", { bubbles: true }))`.
  - Isi seluruh field sesuai `note.md`:
    - `select#jenis_kegiatan` + event `change`
    - `input#date` (`YYYY-MM-DD`) + event `change` / `changeDate`
    - Tab Indonesia: `input#judul_ind_get`, editor Quill `#rincian_ind .ql-editor`, dan hidden input `#rincian_ind_get`
    - Klik `#nav-eng-tab`, lalu isi `input#judul_eng_get`, editor Quill `#rincian_eng .ql-editor`, dan hidden input `#rincian_eng_get`
    - `input#tags`
  - Sediakan 2 mode eksekusi:
    1. **Isi Form Saja (Preview)**: mengisi semua field + foto agar operator bisa memeriksa langsung di browser sebelum klik Simpan manual.
    2. **Isi & Klik Simpan (`#simpan`)**: mengisi semua field + klik `button#simpan`, mendeteksi alert sukses SweetAlert2 / redirect ke `/berita`, lalu melapor ke `POST /api/bps-berita/extension-upload-result`.
- [x] **Perbarui UI Popup Extension (`extension/popup.html` & `extension/popup.js`)**
  - Tambahkan daftar/antrean konten yang tanggalnya `> latestDate` dari `GET /api/bps-berita/extension-queue`.
  - Tambahkan tombol **"Isi Form `/berita/create`"** dan **"Upload Otomatis"** untuk 1 konten terpilih (beserta status progres & hasil upload).

### 7.4 Pengujian (Test-First)
- [x] **Unit test filter tanggal `> latestDate` (zona waktu WITA `UTC+8`)**
  - Uji bahwa konten sebelum/sama dengan `latestDate` dilewati dan hanya konten setelah `latestDate` yang masuk antrean upload extension.
- [x] **Unit & integration test endpoint `extension-queue`, `extension-media/[id]`, dan `extension-upload-result`**
  - Uji penolakan token tidak valid (`401`), pengiriman gambar `.jpg` `<= 149 KB` dari storage lokal, serta pembaruan status `BpsPublishJob` menjadi `PUBLISHED` / `FAILED_UPLOAD`.

---

## 8. Peningkatan Lanjutan Tahap 2 (Kurasi, Kualitas Berita & Extension Batch)

- [x] **Batch Upload Berurutan via Browser Extension (`extension/`)**
  - Ditambahkan tombol **"Upload Semua Antrean (`> Tanggal Terakhir`)"** di popup extension dengan progres `1/N`, jeda aman 3,5 detik antar berita, dan navigasi otomatis tab ke `/berita/create` untuk item berikutnya.
- [x] **Rekonsiliasi Otomatis Status `PUBLISHED` dari Tabel `/berita` Web BPS**
  - Saat extension mengirim daftar berita terbaru dari `web-be.apps.bps.go.id/berita`, job lokal yang judul dan tanggalnya cocok otomatis ditandai `PUBLISHED` di database lokal (`reconciledCount`).
- [x] **Pembersihan Gaya Bahasa Caption & Glosarium Resmi BPS (`caption-parser.ts` & `translator.service.ts`)**
  - Pembersihan otomatis emoji dekoratif, mention `@akun`, dan teks ajakan IG (*"link di bio"*) saat membentuk draf berita formal BPS, serta `applyBpsGlossary()` untuk istilah statistik BPS.
- [x] **Pratinjau Thumbnail Gambar `.jpg` & Pilihan Slide di Popup Extension**
  - Ditambahkan pratinjau thumbnail `.jpg` beserta ukuran KB & kategori di popup extension saat operator memilih item antrean.
- [ ] **Integrasi Auto-Auth Web BPS Jangka Panjang *(Tahap Lanjutan)***
  - Siapkan mekanisme autentikasi server-side atau refresh sesi otomatis Web BPS apabila nantinya portal mendukung token API/service account resmi tanpa harus login manual di browser.

---

## 9. Perbaikan Tahap 2 (Stabilitas Antrean, Terjemahan & Extension)

### 9.1 Pengisian `newsDate` & Reset Status Antrean (`/upload-queue`)
- [x] **Isi `newsDate` otomatis saat `IgSyncService` membuat `BpsPublishJob` & backfill data lama**
  - Saat ini beberapa record `BpsPublishJob` lama memiliki `newsDate: null`, sehingga pengurutan dan tampilan tanggal berita bergantung pada fallback `igPost.publishedAt`.
  - Pastikan `IgSyncService` selalu mengisi `newsDate: fetched.publishedAt` untuk job baru dan sediakan backfill/sinkronisasi untuk job yang `newsDate`-nya masih `null`.
- [x] **Tambahkan tombol "Kembalikan ke Siap Tinjau" (`READY_FOR_REVIEW`) pada job `PUBLISHED` / `SKIPPED` di `/upload-queue`**
  - Memudahkan operator mengantrekan ulang konten yang sebelumnya sempat ditandai `PUBLISHED` atau `SKIPPED` saat uji coba tanpa perlu mengubah database secara manual.

### 9.2 Konfigurasi API Terjemahan dari UI `/settings` & Indikator Fallback
- [x] **Tambahkan pengaturan `GEMINI_API_KEY` / `OPENAI_API_KEY` terenkripsi di `/settings`**
  - Karena layanan gratis (`translate.googleapis.com` & `MyMemory`) sering terkena batas `HTTP 429`, sediakan kolom input API key terenkripsi di `/settings` (dibaca oleh `translator.service.ts` selain `.env`) agar terjemahan AI `ID → EN` dapat diaktifkan langsung dari UI.
- [x] **Tampilkan indikator provider terjemahan di `ArticleCuratorDrawer` & `/upload-queue`**
  - Tampilkan pemberitahuan jelas jika hasil auto-translate memakai `offline_fallback` agar operator tahu draf English perlu ditinjau sebelum diunggah ke Web BPS.

### 9.3 Keandalan & UX Browser Extension (`extension/`)
- [x] **Simpan preferensi filter checkbox popup (`includePublished`, `ignoreCutoff`) di `chrome.storage.local`**
  - Agar pilihan filter operator tetap tersimpan saat popup extension dibuka kembali.
- [x] **Tambahkan tombol "Buka `/berita/create`" & validasi pra-klik `#simpan` di `extension/`**
  - Sediakan tombol pintas untuk membuka tab `https://web-be.apps.bps.go.id/berita/create` langsung dari popup jika operator belum membukanya.
  - Pastikan `content-create.js` memverifikasi bahwa `#rincian_ind_get`, `#rincian_eng_get`, dan `#foto.files.length > 0` benar-benar terisi sebelum mengklik `button#simpan`.

### 9.4 Verifikasi & Pengujian
- [x] **Unit test untuk pengisian `newsDate`, reset status ke `READY_FOR_REVIEW`, dan pembacaan API key translator dari `SystemSetting`**
- [ ] **Uji End-to-End langsung ke `https://web-be.apps.bps.go.id/berita/create` via Browser Extension**
  - Uji 1 konten nyata (mode `Isi Form Saja` lalu `Isi & Simpan`), pastikan gambar `.jpg <= 149 KB` terunggah, status berubah menjadi `PUBLISHED`, dan tabel `/bps-berita` terupdate.

---

## 10. Penyempurnaan Kurasi Massal, Validasi & Extension Lanjutan

- [x] **Tombol "Auto-Terjemahkan Semua Kosong" di `/upload-queue`**
  - Sediakan aksi batch di header `/upload-queue` (`POST /api/upload-queue/translate-missing`) untuk menerjemahkan seluruh job yang `editedTitleEn`/`editedContentEn`-nya masih kosong sekaligus (memanfaatkan `GEMINI_API_KEY` / `OPENAI_API_KEY` dari `/settings` atau fallback), lengkap dengan progres `1/N`.
- [x] **Pemilihan Slide Carousel Langsung di Popup Browser Extension (`extension/`)**
  - Sertakan daftar seluruh slide `mediaFiles` pada `GET /api/bps-berita/extension-queue` untuk post `CAROUSEL`, lalu tampilkan pemilih slide (`Slide 1`, `Slide 2`, dst.) beserta pratinjau thumbnail-nya di popup extension.
- [x] **Deteksi Duplikasi Judul & Peringatan Pra-Upload di Extension**
  - Sebelum mengisi atau mengirim form `/berita/create`, bandingkan judul & tanggal dengan daftar berita di `bps-berita-snapshot.json` (atau `/berita/ajax-list`) dan tampilkan peringatan jika berita serupa sudah terbit di Web BPS.
- [x] **Penjagaan Panjang Karakter Ketat (`<= 255` Judul, `<= 100` Tags) di `content-create.js`**
  - Pastikan `content-create.js` memotong aman judul (`<= 255` karakter) dan tags (`<= 100` karakter, tanpa koma menggantung di akhir) agar tidak ditolak validasi `berita-create.js`.
- [x] **Ringkasan Statistik Upload Extension vs Playwright di `/bps-berita` & `/dashboard`**
  - Tampilkan jumlah berita yang berhasil diunggah lewat Extension maupun Playwright serta tautan cepat ke log `UPLOAD_BPS_EXTENSION` di `/logs`.

---

## 11. Otomatisasi Lanjutan Extension, Pelaporan & Kualitas Redaksi

- [ ] **Auto-Sync Snapshot `/berita` Otomatis saat Tab Web BPS Terbuka (`extension/`)**
  - Tambahkan mekanisme sinkronisasi otomatis ringan di `extension/` (misal via `content-berita.js` atau `chrome.alarms` di `background.js` dengan cooldown/throttle) agar saat user membuka `https://web-be.apps.bps.go.id/berita`, 3 berita terbaru langsung tersinkron ke app lokal tanpa perlu membuka popup dan klik manual setiap saat.
- [ ] **Penanganan Error Sesi & Retry Aman pada Batch Upload Extension**
  - Deteksi jika tab `/berita/create` ter-redirect ke halaman login atau mengalami timeout/validasi gagal di tengah batch, lalu hentikan batch dengan status informatif serta sediakan tombol **Lanjutkan / Retry Item Gagal** di popup extension.
- [ ] **Export Laporan Publikasi Bulanan (CSV / Excel) di `/upload-queue`**
  - Tambahkan endpoint & tombol export di `/upload-queue` untuk mengunduh rekap berita berstatus `PUBLISHED` berdasarkan bulan/tahun (kolom: `newsDate`, `category`, `editedTitleId`, `editedTitleEn`, `bpsUrl`, `uploadedAt`, metode `Extension`/`Playwright`) untuk pelaporan kinerja kehumasan BPS.
- [ ] **Template & Preset Redaksi Resmi BPS di Kurator (`/upload-queue` & `caption-parser.ts`)**
  - Sediakan preset kalimat pembuka/penutup standar berita BPS Sitaro (misal info kontak resmi/tautan rilis) di `ArticleCuratorDrawer.tsx` agar editor dapat menyisipkan atau merapikan struktur paragraf ID/EN dengan satu klik.
- [ ] **Tautan Cepat Log Extension & Widget Ringkasan Tahap 2 di `/dashboard` & `/bps-berita`**
  - Pastikan kartu statistik di `/bps-berita` dan `/dashboard` memiliki tautan langsung ke `/logs` (filter `UPLOAD_BPS_EXTENSION` / `SYNC_BPS_BERITA_EXTENSION`) serta `/upload-queue` untuk pemantauan alur publikasi dari satu layar.

---

## 12. Pengawasan Kualitas Gambar, Glosarium BPS & Sinkronisasi Dua Arah

- [ ] **Pratinjau Kompresi Gambar (`.jpg <= 149 KB`) & Pilih Slide Default di `ArticleCuratorDrawer`**
  - Tampilkan estimasi ukuran hasil kompresi JPEG (`<= 149 KB`) serta resolusi gambar utama langsung di `ArticleCuratorDrawer.tsx`, lengkap dengan pemilih slide default untuk post `CAROUSEL` agar operator tahu persis gambar yang akan masuk ke Web BPS sebelum klik Approve.
- [ ] **Glosarium Istilah Statistik Baku BPS (ID -> EN) di `src/lib/services/translator.ts`**
  - Tambahkan daftar padanan istilah resmi BPS (misalnya *Indeks Harga Konsumen / Consumer Price Index*, *Inflasi*, *Produk Domestik Regional Bruto*, *Kabupaten Kepulauan Sitaro*) sebagai pra/pasca-proses atau prompt context di `translator.ts` agar terjemahan bahasa Inggris konsisten dengan standar publikasi BPS.
- [ ] **Sinkronisasi Dua Arah `bpsNewsId` & `bpsUrl` dari Snapshot `/berita` ke `UploadJob`**
  - Saat `bps-berita-snapshot.json` diperbarui dari Web BPS, cocokkan entri `/berita` terbaru terhadap `UploadJob` lokal (berdasarkan kemiripan judul & tanggal `newsDate`) untuk mengisi atau memverifikasi `bpsNewsId`/`bpsUrl` dan status `PUBLISHED` secara otomatis.
- [ ] **Filter Bulan `newsDate` & Aksi Bulk "Skip / Arsipkan" Konten Non-Berita di `/upload-queue`**
  - Tambahkan filter bulan/tahun berdasarkan `newsDate` di `/upload-queue` serta aksi centang massal **"Tandai Di-skip (Bukan Berita)"** untuk menyaring konten IG seperti ucapan hari besar atau poster tanpa narasi agar antrean kurasi tetap bersih.
- [ ] **Checklist Kelayakan Pra-Publish Otomatis pada Kartu & Drawer `/upload-queue`**
  - Tambahkan indikator skor/checklist kelayakan otomatis (judul ID/EN terisi & `<= 255` karakter, isi berita minimal 2 paragraf, `tags <= 100` karakter, tanggal & gambar valid) untuk mencegah item setengah jadi masuk ke status `APPROVED`.

---

## 13. Keandalan Pipeline, Pengaturan Lanjutan & Diagnostik Extension

- [ ] **Tombol "Uji API Key Terjemahan" di `/settings`**
  - Sediakan tombol uji koneksi langsung untuk `GEMINI_API_KEY` dan `OPENAI_API_KEY` di halaman `/settings` menggunakan contoh kalimat singkat BPS agar operator dapat memastikan kuota dan kunci API aktif sebelum menjalankan batch translate di `/upload-queue`.
- [ ] **Ekstraksi Hashtag ke `tags` & Pembersihan Tautan Resmi di `caption-parser.ts`**
  - Tingkatkan `src/lib/services/caption-parser.ts` untuk memisahkan hashtag relevan menjadi `tags` bersih (`<= 100` karakter, tanpa `#` atau koma menggantung) serta merapikan tautan `bps.go.id` agar tidak mengganggu alur paragraf berita.
- [ ] **Pembersihan Massal Item `SKIPPED` / `FAILED` & Metadata Kurasi di `/upload-queue`**
  - Tambahkan aksi pembersihan/arsip massal untuk item berstatus `SKIPPED` atau `FAILED` serta tampilkan ringkasan waktu terakhir diedit/diterjemahkan pada `ArticleCuratorDrawer.tsx`.
- [ ] **Mode Debug Payload & Validasi Ukuran Foto di Popup Extension (`extension/`)**
  - Tambahkan ringkasan diagnostik pra-submit (panjang judul, panjang tags, tanggal, kategori, dan ukuran file `.jpg`) di `popup.js` / `content-create.js` agar operator dapat memverifikasi payload sebelum menekan `#simpan`.
- [ ] **Indikator Status Server Lokal & Jumlah Antrean Siap Upload di `extension/popup.html`**
  - Tampilkan badge status koneksi ke aplikasi lokal (`localhost:3000` atau URL kustom) dan jumlah item `APPROVED` secara otomatis saat popup extension dibuka.
