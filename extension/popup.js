const appUrlInput = document.getElementById("appUrl");
const extTokenInput = document.getElementById("extToken");
const syncBtn = document.getElementById("syncBtn");
const statusEl = document.getElementById("status");
const previewEl = document.getElementById("preview");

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

chrome.storage.local.get(["appUrl", "extToken"], (saved) => {
  appUrlInput.value = saved.appUrl || "http://localhost:3000";
  extTokenInput.value = saved.extToken || "";
});

syncBtn.addEventListener("click", async () => {
  const appUrl = (appUrlInput.value || "http://localhost:3000")
    .trim()
    .replace(/\/+$/, "");
  const extToken = (extTokenInput.value || "").trim();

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
