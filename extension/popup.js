const appUrlInput = document.getElementById("appUrl");
const extTokenInput = document.getElementById("extToken");
const syncBtn = document.getElementById("syncBtn");
const loadQueueBtn = document.getElementById("loadQueueBtn");
const openCreateTabBtn = document.getElementById("openCreateTabBtn");
const queueSelect = document.getElementById("queueSelect");
const slideSelectWrap = document.getElementById("slideSelectWrap");
const slideSelect = document.getElementById("slideSelect");
const duplicateWarn = document.getElementById("duplicateWarn");
const includePublishedCheck = document.getElementById("includePublishedCheck");
const ignoreCutoffCheck = document.getElementById("ignoreCutoffCheck");
const fillOnlyBtn = document.getElementById("fillOnlyBtn");
const fillSubmitBtn = document.getElementById("fillSubmitBtn");
const batchUploadBtn = document.getElementById("batchUploadBtn");
const mediaPreviewWrap = document.getElementById("mediaPreviewWrap");
const mediaPreview = document.getElementById("mediaPreview");
const mediaPreviewMeta = document.getElementById("mediaPreviewMeta");
const statusEl = document.getElementById("status");
const previewEl = document.getElementById("preview");

let loadedQueueItems = [];
let previewObjectUrl = null;

function setStatus(ok, text) {
  statusEl.className = ok ? "ok" : "err";
  statusEl.textContent = text;
}

function renderPreview(items) {
  previewEl.innerHTML = "";
  for (const item of items) {
    const li = document.createElement("li");
    li.textContent = `[${item.tanggal}] ${item.judul}`;
    previewEl.appendChild(li);
  }
}

function getConfig() {
  const appUrl = (appUrlInput.value || "http://localhost:3000")
    .trim()
    .replace(/\/+$/, "");
  const extToken = (extTokenInput.value || "").trim();
  return { appUrl, extToken };
}

chrome.storage.local.get(
  ["appUrl", "extToken", "includePublished", "ignoreCutoff"],
  (saved) => {
    appUrlInput.value = saved.appUrl || "http://localhost:3000";
    extTokenInput.value = saved.extToken || "";
    if (includePublishedCheck) {
      includePublishedCheck.checked = Boolean(saved.includePublished);
    }
    if (ignoreCutoffCheck) {
      ignoreCutoffCheck.checked = Boolean(saved.ignoreCutoff);
    }
  }
);

if (includePublishedCheck) {
  includePublishedCheck.addEventListener("change", () => {
    chrome.storage.local.set({
      includePublished: includePublishedCheck.checked,
    });
  });
}

if (ignoreCutoffCheck) {
  ignoreCutoffCheck.addEventListener("change", () => {
    chrome.storage.local.set({
      ignoreCutoff: ignoreCutoffCheck.checked,
    });
  });
}

if (openCreateTabBtn) {
  openCreateTabBtn.addEventListener("click", () => {
    chrome.tabs.create({
      url: "https://web-be.apps.bps.go.id/berita/create",
    });
  });
}

syncBtn.addEventListener("click", async () => {
  const { appUrl, extToken } = getConfig();
  if (!extToken) {
    setStatus(
      false,
      "Isi Extension Token terlebih dahulu (salin dari halaman Berita Web BPS)."
    );
    return;
  }

  chrome.storage.local.set({ appUrl, extToken });
  syncBtn.disabled = true;
  previewEl.innerHTML = "";
  setStatus(true, "Membaca 3 berita terakhir dari tab Web BPS...");

  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const activeTab = tabs[0];
    if (
      !activeTab ||
      !activeTab.id ||
      !activeTab.url ||
      !activeTab.url.startsWith("https://web-be.apps.bps.go.id/berita")
    ) {
      setStatus(
        false,
        "Buka tab https://web-be.apps.bps.go.id/berita terlebih dahulu sebelum klik tombol ini."
      );
      return;
    }

    const extracted = await chrome.tabs.sendMessage(activeTab.id, {
      type: "EXTRACT_LATEST_BERITA",
      limit: 3,
    });

    if (!extracted || !extracted.ok) {
      setStatus(
        false,
        (extracted && extracted.message) ||
          "Gagal membaca tabel berita. Pastikan halaman sudah selesai dimuat."
      );
      return;
    }

    renderPreview(extracted.items);

    const response = await fetch(`${appUrl}/api/bps-berita/extension-sync`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-extension-token": extToken,
      },
      body: JSON.stringify({
        sourceUrl: extracted.sourceUrl,
        latestDate: extracted.latestDate,
        items: extracted.items,
      }),
    });

    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload || !payload.success) {
      setStatus(
        false,
        (payload && payload.error && payload.error.message) ||
          `Gagal mengirim ke aplikasi (HTTP ${response.status}).`
      );
      return;
    }

    setStatus(
      true,
      `Berhasil mengirim ${extracted.items.length} berita terakhir (tanggal terbaru: ${extracted.latestDate || "-"}).`
    );
  } catch (err) {
    setStatus(
      false,
      err instanceof Error
        ? err.message
        : "Terjadi kesalahan saat komunikasi dengan tab atau aplikasi lokal."
    );
  } finally {
    syncBtn.disabled = false;
  }
});

loadQueueBtn.addEventListener("click", async () => {
  const { appUrl, extToken } = getConfig();
  if (!extToken) {
    setStatus(false, "Isi Extension Token terlebih dahulu.");
    return;
  }

  chrome.storage.local.set({ appUrl, extToken });
  loadQueueBtn.disabled = true;
  setStatus(true, "Memuat antrean konten setelah tanggal terakhir...");

  try {
    const params = new URLSearchParams();
    if (includePublishedCheck && includePublishedCheck.checked) {
      params.set("includePublished", "1");
    }
    if (ignoreCutoffCheck && ignoreCutoffCheck.checked) {
      params.set("ignoreCutoff", "1");
    }
    const qs = params.toString();
    const response = await fetch(
      `${appUrl}/api/bps-berita/extension-queue${qs ? `?${qs}` : ""}`,
      {
        headers: { "x-extension-token": extToken },
      }
    );
    const payload = await response.json().catch(() => null);

    if (!response.ok || !payload || !payload.success) {
      setStatus(
        false,
        (payload && payload.error && payload.error.message) ||
          `Gagal memuat antrean (HTTP ${response.status}).`
      );
      return;
    }

    loadedQueueItems = payload.data.items || [];
    queueSelect.innerHTML = "";

    if (loadedQueueItems.length === 0) {
      queueSelect.disabled = true;
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = `Tidak ada antrean baru setelah ${payload.data.cutoffDate || "-"}`;
      queueSelect.appendChild(opt);
      fillOnlyBtn.disabled = true;
      fillSubmitBtn.disabled = true;
      batchUploadBtn.disabled = true;
      mediaPreviewWrap.style.display = "none";
      setStatus(
        false,
        `0 antrean belum terbit setelah ${payload.data.cutoffDate || "-"}. Centang "Sertakan yang sudah PUBLISHED" atau "Semua tanggal" jika ingin memilih ulang.`
      );
      return;
    }

    queueSelect.disabled = false;
    for (const item of loadedQueueItems) {
      const opt = document.createElement("option");
      opt.value = item.jobId;
      const statusTag = item.uploadStatus === "PUBLISHED" ? " [TERBIT]" : "";
      opt.textContent = `[${item.newsDate}]${statusTag} ${item.title.slice(0, 44)}`;
      queueSelect.appendChild(opt);
    }
    queueSelect.selectedIndex = 0;

    fillOnlyBtn.disabled = false;
    fillSubmitBtn.disabled = false;
    batchUploadBtn.disabled = false;
    syncSlideSelector();
    void updateMediaPreview();
    setStatus(
      true,
      `Ditemukan ${loadedQueueItems.length} konten baru setelah ${payload.data.cutoffDate || "-"}. Buka tab /berita/create lalu klik Isi Form.`
    );
  } catch (err) {
    setStatus(
      false,
      err instanceof Error ? err.message : "Gagal memuat antrean dari aplikasi."
    );
  } finally {
    loadQueueBtn.disabled = false;
  }
});

function syncSlideSelector() {
  const item = loadedQueueItems.find((q) => q.jobId === queueSelect.value);
  if (!item) {
    if (slideSelectWrap) slideSelectWrap.style.display = "none";
    if (duplicateWarn) duplicateWarn.style.display = "none";
    return;
  }

  if (duplicateWarn) {
    duplicateWarn.style.display = item.duplicateWarning ? "block" : "none";
  }

  const slides = Array.isArray(item.mediaSlides) ? item.mediaSlides : [];
  if (slides.length > 1 && slideSelect && slideSelectWrap) {
    slideSelect.innerHTML = "";
    slides.forEach((s, idx) => {
      const opt = document.createElement("option");
      opt.value = s.id;
      opt.textContent = `Slide ${idx + 1}${s.isPrimary ? " (Utama)" : ""} - ${s.fileName}`;
      slideSelect.appendChild(opt);
    });
    slideSelect.value = item.primaryMediaFileId;
    slideSelectWrap.style.display = "block";
  } else if (slideSelectWrap) {
    slideSelectWrap.style.display = "none";
  }
}

function getSelectedMediaForItem(item) {
  const slides = Array.isArray(item.mediaSlides) ? item.mediaSlides : [];
  if (
    slides.length > 1 &&
    slideSelect &&
    slideSelect.value &&
    item.jobId === queueSelect.value
  ) {
    const chosen = slides.find((s) => s.id === slideSelect.value);
    if (chosen) {
      return { mediaFileId: chosen.id, fileName: chosen.fileName };
    }
  }
  return {
    mediaFileId: item.primaryMediaFileId,
    fileName: item.primaryFileName,
  };
}

async function updateMediaPreview() {
  const { appUrl, extToken } = getConfig();
  const item = loadedQueueItems.find((q) => q.jobId === queueSelect.value);
  if (!item || !extToken) {
    mediaPreviewWrap.style.display = "none";
    return;
  }

  const chosenMedia = getSelectedMediaForItem(item);

  try {
    const res = await fetch(
      `${appUrl}/api/bps-berita/extension-media/${encodeURIComponent(chosenMedia.mediaFileId)}`,
      { headers: { "x-extension-token": extToken } }
    );
    if (!res.ok) {
      mediaPreviewWrap.style.display = "none";
      return;
    }
    const blob = await res.blob();
    if (previewObjectUrl) {
      URL.revokeObjectURL(previewObjectUrl);
    }
    previewObjectUrl = URL.createObjectURL(blob);
    mediaPreview.src = previewObjectUrl;
    const kb = Math.round(blob.size / 1024);
    mediaPreviewMeta.textContent = `${chosenMedia.fileName} (${kb} KB) • ${item.category}`;
    mediaPreviewWrap.style.display = "flex";
  } catch {
    mediaPreviewWrap.style.display = "none";
  }
}

queueSelect.addEventListener("change", () => {
  syncSlideSelector();
  void updateMediaPreview();
});

if (slideSelect) {
  slideSelect.addEventListener("change", () => {
    void updateMediaPreview();
  });
}

async function uploadSingleItemToTab(activeTabId, item, autoSubmit) {
  const { appUrl, extToken } = getConfig();
  const chosenMedia = getSelectedMediaForItem(item);
  const mediaRes = await fetch(
    `${appUrl}/api/bps-berita/extension-media/${encodeURIComponent(chosenMedia.mediaFileId)}`,
    { headers: { "x-extension-token": extToken } }
  );

  if (!mediaRes.ok) {
    return {
      ok: false,
      message: `Gagal mengambil gambar .jpg (HTTP ${mediaRes.status}).`,
    };
  }

  const buffer = await mediaRes.arrayBuffer();
  const imageBytes = Array.from(new Uint8Array(buffer));

  let fillRes = null;
  try {
    fillRes = await chrome.tabs.sendMessage(activeTabId, {
      type: "FILL_BPS_CREATE_FORM",
      payload: {
        ...item,
        imageBytes,
        autoSubmit,
      },
    });
  } catch (msgErr) {
    if (autoSubmit) {
      const updatedTab = await chrome.tabs.get(activeTabId).catch(() => null);
      if (
        updatedTab &&
        updatedTab.url &&
        updatedTab.url.startsWith("https://web-be.apps.bps.go.id/berita") &&
        !updatedTab.url.includes("/berita/create")
      ) {
        fillRes = {
          ok: true,
          submitted: true,
          publishedUrl: updatedTab.url,
          message: "Berita berhasil disimpan dan diarahkan ke /berita.",
        };
      } else {
        throw msgErr;
      }
    } else {
      throw msgErr;
    }
  }

  if (!fillRes || !fillRes.ok) {
    if (autoSubmit) {
      await fetch(`${appUrl}/api/bps-berita/extension-upload-result`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-extension-token": extToken,
        },
        body: JSON.stringify({
          jobId: item.jobId,
          status: "FAILED_UPLOAD",
          errorMessage: (fillRes && fillRes.message) || "Upload gagal.",
        }),
      }).catch(() => undefined);
    }
    return {
      ok: false,
      message:
        (fillRes && fillRes.message) || "Gagal mengisi form /berita/create.",
    };
  }

  if (autoSubmit && fillRes.submitted) {
    await fetch(`${appUrl}/api/bps-berita/extension-upload-result`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-extension-token": extToken,
      },
      body: JSON.stringify({
        jobId: item.jobId,
        status: "PUBLISHED",
        bpsPublishedUrl:
          fillRes.publishedUrl || "https://web-be.apps.bps.go.id/berita",
      }),
    }).catch(() => undefined);
  }

  return { ok: true, message: fillRes.message };
}

async function handleFillCreateForm(autoSubmit) {
  const item = loadedQueueItems.find((q) => q.jobId === queueSelect.value);
  if (!item) {
    setStatus(false, "Pilih konten dari daftar antrean terlebih dahulu.");
    return;
  }

  fillOnlyBtn.disabled = true;
  fillSubmitBtn.disabled = true;
  batchUploadBtn.disabled = true;
  setStatus(true, "Mengambil file .jpg dari storage dan mengisi form...");

  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const activeTab = tabs[0];
    if (
      !activeTab ||
      !activeTab.id ||
      !activeTab.url ||
      !activeTab.url.startsWith("https://web-be.apps.bps.go.id/berita/create")
    ) {
      setStatus(
        false,
        "Buka tab https://web-be.apps.bps.go.id/berita/create terlebih dahulu."
      );
      return;
    }

    const outcome = await uploadSingleItemToTab(activeTab.id, item, autoSubmit);
    setStatus(outcome.ok, outcome.message);
  } catch (err) {
    setStatus(
      false,
      err instanceof Error ? err.message : "Gagal mengisi form /berita/create."
    );
  } finally {
    fillOnlyBtn.disabled = false;
    fillSubmitBtn.disabled = false;
    batchUploadBtn.disabled = false;
  }
}

async function waitForTabCreateReady(tabId) {
  await chrome.tabs.update(tabId, {
    url: "https://web-be.apps.bps.go.id/berita/create",
  });
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 750));
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (
      tab &&
      tab.status === "complete" &&
      tab.url &&
      tab.url.startsWith("https://web-be.apps.bps.go.id/berita/create")
    ) {
      await new Promise((r) => setTimeout(r, 500));
      return true;
    }
  }
  return false;
}

batchUploadBtn.addEventListener("click", async () => {
  if (loadedQueueItems.length === 0) return;

  fillOnlyBtn.disabled = true;
  fillSubmitBtn.disabled = true;
  batchUploadBtn.disabled = true;

  let successCount = 0;
  let failedCount = 0;

  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const activeTab = tabs[0];
    if (
      !activeTab ||
      !activeTab.id ||
      !activeTab.url ||
      !activeTab.url.startsWith("https://web-be.apps.bps.go.id/")
    ) {
      setStatus(
        false,
        "Buka tab https://web-be.apps.bps.go.id/berita/create terlebih dahulu."
      );
      return;
    }

    for (let i = 0; i < loadedQueueItems.length; i++) {
      const item = loadedQueueItems[i];
      setStatus(
        true,
        `Mengunggah (${i + 1}/${loadedQueueItems.length}): ${item.title.slice(0, 40)}...`
      );

      if (i > 0) {
        await new Promise((r) => setTimeout(r, 3500));
      }
      const ready = await waitForTabCreateReady(activeTab.id);
      if (!ready) {
        failedCount += 1;
        continue;
      }

      const outcome = await uploadSingleItemToTab(activeTab.id, item, true);
      if (outcome.ok) {
        successCount += 1;
      } else {
        failedCount += 1;
      }
    }

    setStatus(
      failedCount === 0,
      `Batch selesai: ${successCount} berhasil, ${failedCount} gagal dari ${loadedQueueItems.length} konten.`
    );
  } catch (err) {
    setStatus(
      false,
      err instanceof Error ? err.message : "Batch upload terhenti."
    );
  } finally {
    fillOnlyBtn.disabled = false;
    fillSubmitBtn.disabled = false;
    batchUploadBtn.disabled = false;
  }
});

fillOnlyBtn.addEventListener("click", () => handleFillCreateForm(false));
fillSubmitBtn.addEventListener("click", () => handleFillCreateForm(true));
