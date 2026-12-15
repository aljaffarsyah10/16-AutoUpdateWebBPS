(function () {
  function isLoginPage() {
    var href = window.location.href || "";
    var hasPassword = Boolean(document.querySelector('input[type="password"]'));
    return hasPassword || /sso\.bps\.go\.id|\/login|\/auth/i.test(href);
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function toQuillHtml(text) {
    var paragraphs = String(text || "")
      .replace(/\r\n/g, "\n")
      .split(/\n{2,}/)
      .map(function (p) {
        return p.trim();
      })
      .filter(Boolean);

    if (paragraphs.length === 0) return "<p><br></p>";
    return paragraphs
      .map(function (p) {
        return "<p>" + escapeHtml(p).replace(/\n/g, "<br>") + "</p>";
      })
      .join("");
  }

  function setInputValue(el, value) {
    if (!el) return;
    el.value = value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function fillQuillSection(containerSelector, hiddenSelector, text) {
    var html = toQuillHtml(text);
    var editor = document.querySelector(containerSelector + " .ql-editor");
    if (editor) {
      editor.focus();
      editor.innerHTML = html;
      editor.dispatchEvent(new Event("input", { bubbles: true }));
    }
    var hidden = document.querySelector(hiddenSelector);
    if (hidden) {
      hidden.value = editor ? editor.innerHTML : html;
      hidden.dispatchEvent(new Event("input", { bubbles: true }));
      hidden.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }

  function attachJpgToFotoInput(imageBytes, fileName) {
    var fotoInput = document.querySelector("input#foto");
    if (!fotoInput || !Array.isArray(imageBytes) || imageBytes.length === 0) {
      return false;
    }
    var uint8 = new Uint8Array(imageBytes);
    var blob = new Blob([uint8], { type: "image/jpeg" });
    var file = new File([blob], fileName || "berita.jpg", {
      type: "image/jpeg",
    });
    var dt = new DataTransfer();
    dt.items.add(file);
    fotoInput.files = dt.files;
    fotoInput.dispatchEvent(new Event("change", { bubbles: true }));
    return fotoInput.files && fotoInput.files.length > 0;
  }

  function waitMs(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
  }

  async function fillAndMaybeSubmit(payload) {
    if (isLoginPage()) {
      return {
        ok: false,
        needsLogin: true,
        message: "Halaman masih di layar login/SSO. Login manual dulu.",
      };
    }

    var judulInd = document.querySelector("#judul_ind_get");
    if (!judulInd) {
      return {
        ok: false,
        needsLogin: false,
        message:
          "Form /berita/create (#judul_ind_get) tidak ditemukan di halaman ini.",
      };
    }

    var categorySelect = document.querySelector("select#jenis_kegiatan");
    if (categorySelect) {
      var opts = Array.from(categorySelect.options || []);
      var matched = opts.find(function (o) {
        return (
          o.value === payload.category ||
          (o.textContent || "").trim() === payload.category
        );
      });
      if (matched) {
        categorySelect.value = matched.value;
        categorySelect.dispatchEvent(new Event("change", { bubbles: true }));
      }
    }

    var dateInput = document.querySelector("input#date");
    if (dateInput && payload.newsDate) {
      setInputValue(dateInput, payload.newsDate);
      dateInput.dispatchEvent(new Event("changeDate", { bubbles: true }));
    }

    var photoAttached = attachJpgToFotoInput(
      payload.imageBytes,
      payload.primaryFileName
    );
    if (!photoAttached) {
      return {
        ok: false,
        needsLogin: false,
        message: "Gagal melampirkan file .jpg ke input#foto.",
      };
    }

    var safeTitle = String(payload.title || "").trim().slice(0, 255);
    setInputValue(judulInd, safeTitle);
    fillQuillSection("#rincian_ind", "#rincian_ind_get", payload.content || "");

    var engTab = document.querySelector("#nav-eng-tab");
    if (engTab) {
      engTab.click();
      await waitMs(250);
    }

    var judulEng = document.querySelector("#judul_eng_get");
    var safeTitleEn = String(payload.titleEn || payload.title || "")
      .trim()
      .slice(0, 255);
    setInputValue(judulEng, safeTitleEn);
    fillQuillSection(
      "#rincian_eng",
      "#rincian_eng_get",
      payload.contentEn || payload.content || ""
    );

    var tagsInput = document.querySelector("#tags");
    if (tagsInput && payload.tags) {
      var safeTags = String(payload.tags)
        .trim()
        .slice(0, 100)
        .replace(/,\s*$/, "");
      setInputValue(tagsInput, safeTags);
    }

    if (!payload.autoSubmit) {
      return {
        ok: true,
        submitted: false,
        message:
          "Form & foto berhasil diisi. Periksa isi form lalu klik Simpan secara manual.",
      };
    }

    var hiddenInd = document.querySelector("#rincian_ind_get");
    var hiddenEng = document.querySelector("#rincian_eng_get");
    var fotoCheck = document.querySelector("input#foto");
    if (
      !hiddenInd ||
      !hiddenInd.value.trim() ||
      !hiddenEng ||
      !hiddenEng.value.trim() ||
      !fotoCheck ||
      !fotoCheck.files ||
      fotoCheck.files.length === 0
    ) {
      return {
        ok: false,
        submitted: false,
        message:
          "Validasi pra-simpan gagal: pastikan rincian Indonesia/English dan file foto sudah terisi.",
      };
    }

    var simpanBtn = document.querySelector("button#simpan");
    if (!simpanBtn) {
      return {
        ok: false,
        submitted: false,
        message: "Tombol button#simpan tidak ditemukan.",
      };
    }

    simpanBtn.click();
    await waitMs(750);

    var swalTitle = document.querySelector(".swal2-title");
    var swalText = document.querySelector(".swal2-html-container");
    var swalTextCombined =
      ((swalTitle && swalTitle.textContent) || "") +
      " " +
      ((swalText && swalText.textContent) || "");
    var isErrorAlert = Boolean(
      document.querySelector(".swal2-icon-error.swal2-icon-show")
    );
    var invalidFeedback = Array.from(
      document.querySelectorAll(".invalid-feedback")
    ).find(function (el) {
      return (el.textContent || "").trim().length > 0 && el.offsetParent !== null;
    });

    if (isErrorAlert || invalidFeedback) {
      return {
        ok: false,
        submitted: true,
        message:
          swalTextCombined.trim() ||
          (invalidFeedback && invalidFeedback.textContent.trim()) ||
          "Validasi/simpan di Web BPS gagal.",
      };
    }

    return {
      ok: true,
      submitted: true,
      publishedUrl: window.location.href,
      message:
        swalTextCombined.trim() ||
        "Berita berhasil dikirim melalui tombol Simpan Web BPS.",
    };
  }

  chrome.runtime.onMessage.addListener(function (msg, _sender, sendResponse) {
    if (msg && msg.type === "FILL_BPS_CREATE_FORM") {
      fillAndMaybeSubmit(msg.payload || {}).then(sendResponse);
      return true;
    }
    return false;
  });
})();
