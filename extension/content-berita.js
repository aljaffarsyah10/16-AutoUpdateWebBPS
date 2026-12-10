(function () {
  function isLoginPage() {
    var href = window.location.href || "";
    var hasPassword = Boolean(document.querySelector('input[type="password"]'));
    return (
      hasPassword ||
      /sso\.bps\.go\.id|\/login|\/auth/i.test(href)
    );
  }

  function readDomRows() {
    var trs = Array.from(document.querySelectorAll("#sortableTable tbody tr"));
    return trs.map(function (tr) {
      return Array.from(tr.querySelectorAll("td")).map(function (td) {
        return td.textContent || "";
      });
    });
  }

  async function extractLatestBerita(limit) {
    var maxItems = typeof limit === "number" && limit > 0 ? limit : 3;
    var parser = window.BpsBeritaParser;
    if (!parser) {
      return {
        ok: false,
        needsLogin: false,
        message: "Parser berita tidak termuat di halaman.",
      };
    }

    if (isLoginPage()) {
      return {
        ok: false,
        needsLogin: true,
        message:
          "Halaman masih di layar login/SSO. Silakan login manual ke Web BPS terlebih dahulu.",
      };
    }

    var items = parser.parseSortableTableRows(readDomRows(), maxItems);

    if (items.length === 0) {
      try {
        var configEl = document.getElementById("app-config");
        var ajaxUrl =
          (configEl && configEl.getAttribute("data-ajax-url")) ||
          "https://web-be.apps.bps.go.id/berita/ajax-list";
        var res = await fetch(ajaxUrl, { credentials: "include" });
        if (res.ok) {
          var payload = await res.json();
          items = parser.parseAjaxListPayload(payload, maxItems);
        }
      } catch {
        // Ignore ajax fallback errors; return message below
      }
    }

    if (items.length === 0) {
      return {
        ok: false,
        needsLogin: false,
        message:
          "Tabel #sortableTable kosong atau belum selesai dimuat. Tunggu beberapa detik lalu coba lagi.",
      };
    }

    return {
      ok: true,
      needsLogin: false,
      sourceUrl: window.location.href,
      latestDate: items[0] ? items[0].tanggal : null,
      items: items,
    };
  }

  chrome.runtime.onMessage.addListener(function (msg, _sender, sendResponse) {
    if (msg && msg.type === "EXTRACT_LATEST_BERITA") {
      extractLatestBerita(msg.limit || 3).then(sendResponse);
      return true;
    }
    return false;
  });
})();
