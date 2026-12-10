const appUrlInput = document.getElementById("appUrl");
const extTokenInput = document.getElementById("extToken");
const syncBtn = document.getElementById("syncBtn");
const loadQueueBtn = document.getElementById("loadQueueBtn");
const queueSelect = document.getElementById("queueSelect");
const fillOnlyBtn = document.getElementById("fillOnlyBtn");
const fillSubmitBtn = document.getElementById("fillSubmitBtn");
const statusEl = document.getElementById("status");
const previewEl = document.getElementById("preview");

let loadedQueueItems = [];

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

chrome.storage.local.get(["appUrl", "extToken"], (saved) => {
  appUrlInput.value = saved.appUrl || "http://localhost:3000";
  extTokenInput.value = saved.extToken || "";
});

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
    const response = await fetch(`${appUrl}/api/bps-berita/extension-queue`, {
      headers: { "x-extension-token": extToken },
    });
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
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = `Tidak ada konten baru setelah ${payload.data.cutoffDate || "-"}`;
      queueSelect.appendChild(opt);
      fillOnlyBtn.disabled = true;
      fillSubmitBtn.disabled = true;
      setStatus(
        true,
        `Tidak ada antrean baru setelah tanggal ${payload.data.cutoffDate || "-"}.`
      );
      return;
    }

    for (const item of loadedQueueItems) {
      const opt = document.createElement("option");
      opt.value = item.jobId;
      opt.textContent = `[${item.newsDate}] ${item.title.slice(0, 48)}`;
      queueSelect.appendChild(opt);
    }

    fillOnlyBtn.disabled = false;
    fillSubmitBtn.disabled = false;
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

async function handleFillCreateForm(autoSubmit) {
  const { appUrl, extToken } = getConfig();
  const selectedId = queueSelect.value;
  const item = loadedQueueItems.find((q) => q.jobId === selectedId);
  if (!item) {
    setStatus(false, "Pilih konten dari daftar antrean terlebih dahulu.");
    return;
  }

  fillOnlyBtn.disabled = true;
  fillSubmitBtn.disabled = true;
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

    const mediaRes = await fetch(
      `${appUrl}/api/bps-berita/extension-media/${encodeURIComponent(item.primaryMediaFileId)}`,
      {
        headers: { "x-extension-token": extToken },
      }
    );

    if (!mediaRes.ok) {
      setStatus(false, `Gagal mengambil gambar .jpg (HTTP ${mediaRes.status}).`);
      return;
    }

    const buffer = await mediaRes.arrayBuffer();
    const imageBytes = Array.from(new Uint8Array(buffer));

    let fillRes = null;
    try {
      fillRes = await chrome.tabs.sendMessage(activeTab.id, {
        type: "FILL_BPS_CREATE_FORM",
        payload: {
          ...item,
          imageBytes,
          autoSubmit,
        },
      });
    } catch (msgErr) {
      if (autoSubmit) {
        const updatedTab = await chrome.tabs.get(activeTab.id).catch(() => null);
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
      setStatus(
        false,
        (fillRes && fillRes.message) || "Gagal mengisi form /berita/create."
      );
      return;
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

    setStatus(true, fillRes.message);
  } catch (err) {
    setStatus(
      false,
      err instanceof Error ? err.message : "Gagal mengisi form /berita/create."
    );
  } finally {
    fillOnlyBtn.disabled = false;
    fillSubmitBtn.disabled = false;
  }
}

fillOnlyBtn.addEventListener("click", () => handleFillCreateForm(false));
fillSubmitBtn.addEventListener("click", () => handleFillCreateForm(true));
