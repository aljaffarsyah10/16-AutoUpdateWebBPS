(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.BpsBeritaParser = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  function stripHtml(raw) {
    return String(raw == null ? "" : raw)
      .replace(/<[^>]*>/g, " ")
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/\s+/g, " ")
      .trim();
  }

  function isPlaceholder(cells) {
    if (!Array.isArray(cells) || cells.length < 4) return true;
    var joined = cells.join(" ").toLowerCase();
    return (
      joined.indexOf("no data available") !== -1 ||
      joined.indexOf("no matching records") !== -1 ||
      joined.indexOf("tidak ada data") !== -1 ||
      joined.indexOf("loading") !== -1
    );
  }

  function parseSortableTableRows(rows, limit) {
    var maxItems = typeof limit === "number" && limit > 0 ? limit : 3;
    var results = [];
    if (!Array.isArray(rows)) return results;

    for (var i = 0; i < rows.length; i++) {
      var rawCells = rows[i];
      if (!Array.isArray(rawCells)) continue;
      var cleaned = rawCells.map(stripHtml);
      if (isPlaceholder(cleaned)) continue;

      results.push({
        no: cleaned[0] || String(results.length + 1),
        jenisKegiatan: cleaned[1] || "-",
        judul: cleaned[2] || "-",
        tanggal: cleaned[3] || "-",
      });

      if (results.length >= maxItems) break;
    }

    return results;
  }

  function parseAjaxListPayload(payload, limit) {
    if (!payload || typeof payload !== "object" || !Array.isArray(payload.data)) {
      return [];
    }
    return parseSortableTableRows(payload.data, limit);
  }

  return {
    stripHtml: stripHtml,
    parseSortableTableRows: parseSortableTableRows,
    parseAjaxListPayload: parseAjaxListPayload,
  };
});
