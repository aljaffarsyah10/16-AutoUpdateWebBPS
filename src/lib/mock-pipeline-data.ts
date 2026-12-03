import type {
  BpsUploadStatus,
  IgFetchStatus,
  IgMediaType,
} from "@/generated/prisma/enums";

export interface IgMediaFileItem {
  id: string;
  igPostId: string;
  slideIndex: number;
  fileName: string;
  filePath: string;
  fileSize: number;
  width: number;
  height: number;
  isPrimary: boolean;
  previewUrl: string;
}

export interface IgPostItem {
  id: string;
  igPostId: string;
  shortcode: string;
  permalink: string;
  captionRaw: string;
  mediaType: IgMediaType;
  mediaCount: number;
  publishedAt: string;
  fetchStatus: IgFetchStatus;
  errorMessage: string | null;
  mediaFiles: IgMediaFileItem[];
}

export type BpsArticleCategory =
  | "Berita"
  | "Kegiatan"
  | "Infografis"
  | "Pengumuman";

export interface BpsPublishJobItem {
  id: string;
  igPostId: string;
  shortcode: string;
  editedTitle: string;
  editedContent: string;
  category: BpsArticleCategory;
  uploadStatus: BpsUploadStatus;
  retryCount: number;
  bpsPostId: string | null;
  bpsPublishedUrl: string | null;
  errorMessage: string | null;
  updatedAt: string;
  mediaFiles: IgMediaFileItem[];
}

function createSlidePreviewSvg(
  kicker: string,
  headline: string,
  slideLabel: string,
  accentHex = "#005B96"
): string {
  const safeKicker = kicker.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const safeHeadline = headline.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const safeSlide = slideLabel.replace(/&/g, "&amp;").replace(/</g, "&lt;");

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1000" viewBox="0 0 800 1000">
  <rect width="800" height="1000" fill="#F8FAFC"/>
  <rect x="0" y="0" width="800" height="16" fill="${accentHex}"/>
  <rect x="48" y="64" width="704" height="872" rx="16" fill="#FFFFFF" stroke="#E2E8F0" stroke-width="2"/>
  <rect x="88" y="108" width="220" height="36" rx="6" fill="#F0F7FC"/>
  <text x="104" y="132" font-family="system-ui, sans-serif" font-size="16" font-weight="600" fill="${accentHex}">BPS KAB. KEP. SITARO</text>
  <text x="88" y="210" font-family="system-ui, sans-serif" font-size="22" font-weight="600" fill="#475569">${safeKicker}</text>
  <text x="88" y="276" font-family="system-ui, sans-serif" font-size="36" font-weight="700" fill="#0F172A">${safeHeadline}</text>
  <rect x="88" y="340" width="624" height="380" rx="12" fill="#F1F5F9"/>
  <rect x="136" y="540" width="84" height="140" rx="6" fill="${accentHex}"/>
  <rect x="252" y="470" width="84" height="210" rx="6" fill="#0284C7"/>
  <rect x="368" y="420" width="84" height="260" rx="6" fill="${accentHex}"/>
  <rect x="484" y="495" width="84" height="185" rx="6" fill="#0284C7"/>
  <rect x="600" y="390" width="84" height="290" rx="6" fill="${accentHex}"/>
  <line x1="120" y1="680" x2="696" y2="680" stroke="#CBD5E1" stroke-width="2"/>
  <rect x="88" y="760" width="624" height="2" fill="#E2E8F0"/>
  <text x="88" y="810" font-family="monospace" font-size="18" fill="#64748B">@bps_sitaro</text>
  <text x="712" y="810" text-anchor="end" font-family="monospace" font-size="18" fill="#64748B">${safeSlide}</text>
</svg>`;

  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export const INITIAL_IG_POSTS: IgPostItem[] = [
  {
    id: "ig-post-1",
    igPostId: "3512890123456789011",
    shortcode: "DCx8K2pS9mA",
    permalink: "https://www.instagram.com/p/DCx8K2pS9mA/",
    captionRaw:
      "Rilis Indeks Harga Konsumen (IHK) dan Perkembangan Inflasi Kabupaten Kepulauan Sitaro Bulan November 2026.\n\nPada November 2026 tercatat inflasi month-to-month (m-to-m) sebesar 0,24 persen dan inflasi year-on-year (y-on-y) sebesar 2,68 persen. Kelompok makanan, minuman, dan tembakau menjadi penyumbang utama perubahan indeks.\n\nData lengkap tersedia di sitarokab.bps.go.id.\n\n#BPSSitaro #InflasiSitaro #IHK2026 #DataStatistik",
    mediaType: "CAROUSEL",
    mediaCount: 4,
    publishedAt: "2026-12-03T08:30:00.000Z",
    fetchStatus: "DOWNLOADED",
    errorMessage: null,
    mediaFiles: [
      {
        id: "mf-1-1",
        igPostId: "ig-post-1",
        slideIndex: 1,
        fileName: "DCx8K2pS9mA_slide_01.jpg",
        filePath: "storage/ig/DCx8K2pS9mA/DCx8K2pS9mA_slide_01.jpg",
        fileSize: 284120,
        width: 1080,
        height: 1350,
        isPrimary: true,
        previewUrl: createSlidePreviewSvg(
          "Rilis Berita Resmi Statistik",
          "Inflasi Sitaro Nov 2026",
          "Slide 1 / 4"
        ),
      },
      {
        id: "mf-1-2",
        igPostId: "ig-post-1",
        slideIndex: 2,
        fileName: "DCx8K2pS9mA_slide_02.jpg",
        filePath: "storage/ig/DCx8K2pS9mA/DCx8K2pS9mA_slide_02.jpg",
        fileSize: 251840,
        width: 1080,
        height: 1350,
        isPrimary: false,
        previewUrl: createSlidePreviewSvg(
          "Andil Kelompok Pengeluaran",
          "Komoditas Penyumbang",
          "Slide 2 / 4"
        ),
      },
      {
        id: "mf-1-3",
        igPostId: "ig-post-1",
        slideIndex: 3,
        fileName: "DCx8K2pS9mA_slide_03.jpg",
        filePath: "storage/ig/DCx8K2pS9mA/DCx8K2pS9mA_slide_03.jpg",
        fileSize: 239500,
        width: 1080,
        height: 1350,
        isPrimary: false,
        previewUrl: createSlidePreviewSvg(
          "Perbandingan Tahunan",
          "Tren IHK 2024 - 2026",
          "Slide 3 / 4"
        ),
      },
      {
        id: "mf-1-4",
        igPostId: "ig-post-1",
        slideIndex: 4,
        fileName: "DCx8K2pS9mA_slide_04.jpg",
        filePath: "storage/ig/DCx8K2pS9mA/DCx8K2pS9mA_slide_04.jpg",
        fileSize: 218300,
        width: 1080,
        height: 1350,
        isPrimary: false,
        previewUrl: createSlidePreviewSvg(
          "Akses Publikasi Lengkap",
          "sitarokab.bps.go.id",
          "Slide 4 / 4"
        ),
      },
    ],
  },
  {
    id: "ig-post-2",
    igPostId: "3512890123456789012",
    shortcode: "DCv4M9rL2qB",
    permalink: "https://www.instagram.com/p/DCv4M9rL2qB/",
    captionRaw:
      "Hasil Sensus Pertanian 2023 (ST2023) Tahap II Kabupaten Kepulauan Siau Tagulandang Biaro.\n\nPotret struktur usaha pertanian perorangan subsektor perkebunan pala dan kelapa di Pulau Siau, Tagulandang, serta Biaro beserta profil usia petani pengelola.\n\n#SensusPertanian #ST2023 #BPSSitaro #PertanianSitaro",
    mediaType: "CAROUSEL",
    mediaCount: 3,
    publishedAt: "2026-12-02T14:15:00.000Z",
    fetchStatus: "DOWNLOADED",
    errorMessage: null,
    mediaFiles: [
      {
        id: "mf-2-1",
        igPostId: "ig-post-2",
        slideIndex: 1,
        fileName: "DCv4M9rL2qB_slide_01.jpg",
        filePath: "storage/ig/DCv4M9rL2qB/DCv4M9rL2qB_slide_01.jpg",
        fileSize: 312400,
        width: 1080,
        height: 1350,
        isPrimary: true,
        previewUrl: createSlidePreviewSvg(
          "Publikasi ST2023 Tahap II",
          "Sensus Pertanian Sitaro",
          "Slide 1 / 3"
        ),
      },
      {
        id: "mf-2-2",
        igPostId: "ig-post-2",
        slideIndex: 2,
        fileName: "DCv4M9rL2qB_slide_02.jpg",
        filePath: "storage/ig/DCv4M9rL2qB/DCv4M9rL2qB_slide_02.jpg",
        fileSize: 274900,
        width: 1080,
        height: 1350,
        isPrimary: false,
        previewUrl: createSlidePreviewSvg(
          "Komoditas Unggulan Daerah",
          "Sebaran Petani Pala",
          "Slide 2 / 3"
        ),
      },
      {
        id: "mf-2-3",
        igPostId: "ig-post-2",
        slideIndex: 3,
        fileName: "DCv4M9rL2qB_slide_03.jpg",
        filePath: "storage/ig/DCv4M9rL2qB/DCv4M9rL2qB_slide_03.jpg",
        fileSize: 261200,
        width: 1080,
        height: 1350,
        isPrimary: false,
        previewUrl: createSlidePreviewSvg(
          "Demografi Pengelola Usaha",
          "Profil Petani Milenial",
          "Slide 3 / 3"
        ),
      },
    ],
  },
  {
    id: "ig-post-3",
    igPostId: "3512890123456789013",
    shortcode: "DCs7N1tW5xC",
    permalink: "https://www.instagram.com/p/DCs7N1tW5xC/",
    captionRaw:
      "Keadaan Ketenagakerjaan Kabupaten Kepulauan Sitaro Berdasarkan Sakernas Agustus 2026.\n\nTingkat Partisipasi Angkatan Kerja (TPAK) tercatat sebesar 71,42 persen dengan Tingkat Pengangguran Terbuka (TPT) berada pada angka 3,15 persen.\n\n#Sakernas2026 #Ketenagakerjaan #BPSSitaro",
    mediaType: "IMAGE",
    mediaCount: 1,
    publishedAt: "2026-12-01T10:00:00.000Z",
    fetchStatus: "DOWNLOADED",
    errorMessage: null,
    mediaFiles: [
      {
        id: "mf-3-1",
        igPostId: "ig-post-3",
        slideIndex: 1,
        fileName: "DCs7N1tW5xC_slide_01.jpg",
        filePath: "storage/ig/DCs7N1tW5xC/DCs7N1tW5xC_slide_01.jpg",
        fileSize: 198450,
        width: 1080,
        height: 1080,
        isPrimary: true,
        previewUrl: createSlidePreviewSvg(
          "Sakernas Agustus 2026",
          "Indikator Tenaga Kerja",
          "Slide 1 / 1"
        ),
      },
    ],
  },
  {
    id: "ig-post-4",
    igPostId: "3512890123456789014",
    shortcode: "DCp2J6vY8zD",
    permalink: "https://www.instagram.com/p/DCp2J6vY8zD/",
    captionRaw:
      "Pelaksanaan Survei Biaya Hidup (SBH) dan Pemutakhiran Pengeluaran Rumah Tangga di Kecamatan Siau Timur dan Tagulandang.\n\nTerima kasih kepada seluruh responden rumah tangga yang telah berpartisipasi memberikan keterangan akurat kepada petugas pencacah lapangan BPS Sitaro.\n\n#SurveiBiayaHidup #SBH #BPSSitaro",
    mediaType: "CAROUSEL",
    mediaCount: 2,
    publishedAt: "2026-11-30T15:45:00.000Z",
    fetchStatus: "DOWNLOADING",
    errorMessage: null,
    mediaFiles: [
      {
        id: "mf-4-1",
        igPostId: "ig-post-4",
        slideIndex: 1,
        fileName: "DCp2J6vY8zD_slide_01.jpg",
        filePath: "storage/ig/DCp2J6vY8zD/DCp2J6vY8zD_slide_01.jpg",
        fileSize: 224800,
        width: 1080,
        height: 1350,
        isPrimary: true,
        previewUrl: createSlidePreviewSvg(
          "Kegiatan Lapangan",
          "Survei Biaya Hidup",
          "Slide 1 / 2"
        ),
      },
      {
        id: "mf-4-2",
        igPostId: "ig-post-4",
        slideIndex: 2,
        fileName: "DCp2J6vY8zD_slide_02.jpg",
        filePath: "storage/ig/DCp2J6vY8zD/DCp2J6vY8zD_slide_02.jpg",
        fileSize: 205120,
        width: 1080,
        height: 1350,
        isPrimary: false,
        previewUrl: createSlidePreviewSvg(
          "Cakupan Wilayah Pencacahan",
          "Siau Timur & Tagulandang",
          "Slide 2 / 2"
        ),
      },
    ],
  },
  {
    id: "ig-post-5",
    igPostId: "3512890123456789015",
    shortcode: "DCm9H3kP4nE",
    permalink: "https://www.instagram.com/p/DCm9H3kP4nE/",
    captionRaw:
      "Pemutakhiran Direktori Perusahaan Industri Pengolahan Mikro dan Kecil Triwulan IV 2026 di Kepulauan Sitaro.\n\nPendataan mencakup sentra pengolahan hasil perikanan, kopra, dan pangan lokal.\n\n#IndustriMikroKecil #BPSSitaro #StatistikEkonomi",
    mediaType: "CAROUSEL",
    mediaCount: 2,
    publishedAt: "2026-11-28T11:20:00.000Z",
    fetchStatus: "FAILED_DOWNLOAD",
    errorMessage:
      "Koneksi ke CDN media terputus saat mengunduh slide 2 (timeout 15000ms).",
    mediaFiles: [
      {
        id: "mf-5-1",
        igPostId: "ig-post-5",
        slideIndex: 1,
        fileName: "DCm9H3kP4nE_slide_01.jpg",
        filePath: "storage/ig/DCm9H3kP4nE/DCm9H3kP4nE_slide_01.jpg",
        fileSize: 192400,
        width: 1080,
        height: 1350,
        isPrimary: true,
        previewUrl: createSlidePreviewSvg(
          "Pendataan Ekonomi",
          "Direktori Industri Mikro",
          "Slide 1 / 2",
          "#B91C1C"
        ),
      },
    ],
  },
  {
    id: "ig-post-6",
    igPostId: "3512890123456789016",
    shortcode: "DCk3L8wR7vF",
    permalink: "https://www.instagram.com/p/DCk3L8wR7vF/",
    captionRaw:
      "Pengumuman Jadwal Pelayanan Terpadu Statistik (PST) BPS Kabupaten Kepulauan Sitaro Selama Bulan Desember 2026.\n\nLayanan konsultasi data tatap muka beroperasi Senin s.d. Jumat pukul 08.00–15.30 WITA atau melalui layanan daring.\n\n#PST #PelayananStatistik #BPSSitaro",
    mediaType: "IMAGE",
    mediaCount: 1,
    publishedAt: "2026-11-26T09:10:00.000Z",
    fetchStatus: "DOWNLOADED",
    errorMessage: null,
    mediaFiles: [
      {
        id: "mf-6-1",
        igPostId: "ig-post-6",
        slideIndex: 1,
        fileName: "DCk3L8wR7vF_slide_01.jpg",
        filePath: "storage/ig/DCk3L8wR7vF/DCk3L8wR7vF_slide_01.jpg",
        fileSize: 185900,
        width: 1080,
        height: 1080,
        isPrimary: true,
        previewUrl: createSlidePreviewSvg(
          "Pelayanan Publik",
          "Jadwal PST Desember 2026",
          "Slide 1 / 1"
        ),
      },
    ],
  },
];

export const INITIAL_PUBLISH_JOBS: BpsPublishJobItem[] = [
  {
    id: "job-1",
    igPostId: "ig-post-1",
    shortcode: "DCx8K2pS9mA",
    editedTitle:
      "Rilis Indeks Harga Konsumen (IHK) dan Inflasi Kepulauan Sitaro November 2026",
    editedContent:
      "Badan Pusat Statistik (BPS) Kabupaten Kepulauan Sitaro merilis perkembangan Indeks Harga Konsumen (IHK) bulan November 2026. Tercatat inflasi month-to-month (m-to-m) sebesar 0,24 persen dan inflasi year-on-year (y-on-y) sebesar 2,68 persen.\n\nKelompok makanan, minuman, dan tembakau menjadi penyumbang utama perubahan indeks harga konsumen di wilayah kepulauan. Seluruh data dan tabel rinci dapat diakses melalui laman resmi sitarokab.bps.go.id.",
    category: "Berita",
    uploadStatus: "PUBLISHED",
    retryCount: 0,
    bpsPostId: "bps-2026-1203-01",
    bpsPublishedUrl: "https://sitarokab.bps.go.id/id/news/2026/12/03/ihk-november-2026",
    errorMessage: null,
    updatedAt: "2026-12-03T09:42:00.000Z",
    mediaFiles: INITIAL_IG_POSTS[0].mediaFiles,
  },
  {
    id: "job-2",
    igPostId: "ig-post-2",
    shortcode: "DCv4M9rL2qB",
    editedTitle:
      "Hasil Sensus Pertanian 2023 Tahap II Kabupaten Kepulauan Sitaro",
    editedContent:
      "Hasil Sensus Pertanian 2023 (ST2023) Tahap II menyajikan potret struktur usaha pertanian perorangan di Kabupaten Kepulauan Siau Tagulandang Biaro. Subsektor perkebunan pala dan kelapa tetap menjadi penopang utama ekonomi rumah tangga petani di Pulau Siau, Tagulandang, dan Biaro.",
    category: "Infografis",
    uploadStatus: "QUEUED_FOR_UPLOAD",
    retryCount: 0,
    bpsPostId: null,
    bpsPublishedUrl: null,
    errorMessage: null,
    updatedAt: "2026-12-03T09:15:00.000Z",
    mediaFiles: INITIAL_IG_POSTS[1].mediaFiles,
  },
  {
    id: "job-3",
    igPostId: "ig-post-3",
    shortcode: "DCs7N1tW5xC",
    editedTitle:
      "Keadaan Ketenagakerjaan Kepulauan Sitaro Berdasarkan Sakernas Agustus 2026",
    editedContent:
      "Berdasarkan hasil Survei Angkatan Kerja Nasional (Sakernas) Agustus 2026, Tingkat Partisipasi Angkatan Kerja (TPAK) di Kabupaten Kepulauan Sitaro tercatat sebesar 71,42 persen dengan Tingkat Pengangguran Terbuka (TPT) berada pada angka 3,15 persen.",
    category: "Berita",
    uploadStatus: "READY_FOR_REVIEW",
    retryCount: 0,
    bpsPostId: null,
    bpsPublishedUrl: null,
    errorMessage: null,
    updatedAt: "2026-12-03T08:50:00.000Z",
    mediaFiles: INITIAL_IG_POSTS[2].mediaFiles,
  },
  {
    id: "job-4",
    igPostId: "ig-post-4",
    shortcode: "DCp2J6vY8zD",
    editedTitle:
      "Pelaksanaan Survei Biaya Hidup di Kecamatan Siau Timur dan Tagulandang",
    editedContent:
      "Petugas pencacah lapangan BPS Kabupaten Kepulauan Sitaro melaksanakan Survei Biaya Hidup (SBH) dan pemutakhiran data pengeluaran rumah tangga di Kecamatan Siau Timur dan Tagulandang.",
    category: "Kegiatan",
    uploadStatus: "READY_FOR_REVIEW",
    retryCount: 0,
    bpsPostId: null,
    bpsPublishedUrl: null,
    errorMessage: null,
    updatedAt: "2026-12-02T16:20:00.000Z",
    mediaFiles: INITIAL_IG_POSTS[3].mediaFiles,
  },
  {
    id: "job-5",
    igPostId: "ig-post-5",
    shortcode: "DCm9H3kP4nE",
    editedTitle:
      "Pemutakhiran Direktori Perusahaan Industri Pengolahan Mikro dan Kecil",
    editedContent:
      "Pendataan direktori perusahaan industri pengolahan mikro dan kecil triwulan IV tahun 2026 mencakup sentra pengolahan hasil perikanan, kopra, dan pangan lokal di Kepulauan Sitaro.",
    category: "Kegiatan",
    uploadStatus: "FAILED_UPLOAD",
    retryCount: 2,
    bpsPostId: null,
    bpsPublishedUrl: null,
    errorMessage:
      "Sesi admin Web BPS kedaluwarsa saat mengunggah lampiran .jpg.",
    updatedAt: "2026-12-02T14:05:00.000Z",
    mediaFiles: INITIAL_IG_POSTS[4].mediaFiles,
  },
  {
    id: "job-6",
    igPostId: "ig-post-6",
    shortcode: "DCk3L8wR7vF",
    editedTitle:
      "Jadwal Pelayanan Statistik Terpadu (PST) BPS Sitaro Desember 2026",
    editedContent:
      "Layanan konsultasi data tatap muka Pelayanan Statistik Terpadu (PST) BPS Kabupaten Kepulauan Sitaro beroperasi Senin sampai Jumat pukul 08.00 hingga 15.30 WITA.",
    category: "Pengumuman",
    uploadStatus: "PUBLISHED",
    retryCount: 0,
    bpsPostId: "bps-2026-1126-02",
    bpsPublishedUrl: "https://sitarokab.bps.go.id/id/news/2026/11/26/jadwal-pst-desember-2026",
    errorMessage: null,
    updatedAt: "2026-11-26T10:30:00.000Z",
    mediaFiles: INITIAL_IG_POSTS[5].mediaFiles,
  },
];

export function formatFileSizeKb(bytes: number): string {
  const kb = Math.max(1, Math.round(bytes / 1024));
  return `${kb} KB`;
}

export function formatIndoDateTime(isoString: string): string {
  const date = new Date(isoString);
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

export function formatIndoDate(isoString: string): string {
  const date = new Date(isoString);
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}
