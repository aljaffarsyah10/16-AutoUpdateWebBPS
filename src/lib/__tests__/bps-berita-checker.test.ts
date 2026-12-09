import { describe, it } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import {
  fetchLatestBpsBerita,
  normalizeBpsBeritaTableRows,
  parseBpsBeritaAjaxRows,
} from "@/lib/adapters/bps-berita-checker";
import { evaluateProxyAuth } from "@/proxy";

describe("bps-berita-checker: table & ajax-list parsing", () => {
  it("extracts top 3 rows from #sortableTable DOM cells and skips empty placeholders", () => {
    const rows = normalizeBpsBeritaTableRows(
      [
        { cells: ["No data available in table"] },
        {
          cells: [
            "1",
            "Siaran Pers",
            "Perkembangan Indeks Harga Konsumen November 2026",
            "2026-12-01",
            "Edit | Hapus",
          ],
        },
        {
          cells: [
            "2",
            "Sensus dan Survey",
            "Pelaksanaan Pendataan Survei Sosial Ekonomi Nasional",
            "2026-11-25",
            "Edit | Hapus",
          ],
        },
        {
          cells: [
            "3",
            "Statistik Lain",
            "Rapat Koordinasi Statistik Daerah Kepulauan Sitaro",
            "2026-11-18",
            "Edit | Hapus",
          ],
        },
        {
          cells: [
            "4",
            "Statistik Lain",
            "Berita Keempat Yang Tidak Ikut Ditampilkan",
            "2026-11-10",
            "Edit | Hapus",
          ],
        },
      ],
      3
    );

    assert.equal(rows.length, 3);
    assert.deepEqual(rows[0], {
      no: "1",
      jenisKegiatan: "Siaran Pers",
      judul: "Perkembangan Indeks Harga Konsumen November 2026",
      tanggal: "2026-12-01",
    });
    assert.equal(rows[2].no, "3");
    assert.equal(rows[2].tanggal, "2026-11-18");
  });

  it("parses DataTables /berita/ajax-list JSON payload and strips HTML tags", () => {
    const rows = parseBpsBeritaAjaxRows(
      {
        draw: 1,
        recordsTotal: 25,
        recordsFiltered: 25,
        data: [
          [
            "1",
            '<span class="badge">Siaran Pers</span>',
            "<b>Rilis Inflasi Sitaro</b>",
            "2026-12-02",
            "<button>Edit</button>",
          ],
          [
            "2",
            "Statistik Lain",
            "Sosialisasi Sensus Ekonomi 2026",
            "2026-11-28",
            "",
          ],
          [
            "3",
            "Sensus dan Survey",
            "Updating Direktori Usaha",
            "2026-11-15",
            "",
          ],
          ["4", "Statistik Lain", "Berita Lama", "2026-11-01", ""],
        ],
      },
      3
    );

    assert.equal(rows.length, 3);
    assert.equal(rows[0].jenisKegiatan, "Siaran Pers");
    assert.equal(rows[0].judul, "Rilis Inflasi Sitaro");
    assert.equal(rows[0].tanggal, "2026-12-02");
    assert.equal(rows[2].judul, "Updating Direktori Usaha");
  });

  it("fetches top 3 rows from mock Web BPS /berita + /berita/ajax-list page", async () => {
    const server = http.createServer((req, res) => {
      if (req.url === "/berita") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(`<!doctype html>
<html>
<body>
  <table id="sortableTable">
    <thead>
      <tr><th>No</th><th>Jenis Kegiatan</th><th>Judul (Indonesia)</th><th>Tanggal</th><th></th></tr>
    </thead>
    <tbody></tbody>
  </table>
  <script>
    fetch('/berita/ajax-list')
      .then(r => r.json())
      .then(payload => {
        const tbody = document.querySelector('#sortableTable tbody');
        tbody.innerHTML = payload.data.map(row =>
          '<tr>' + row.map(c => '<td>' + c + '</td>').join('') + '</tr>'
        ).join('');
      });
  </script>
</body>
</html>`);
        return;
      }

      if (req.url === "/berita/ajax-list") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            data: [
              ["1", "Siaran Pers", "Berita Pertama", "2026-12-05", ""],
              ["2", "Sensus dan Survey", "Berita Kedua", "2026-11-29", ""],
              ["3", "Statistik Lain", "Berita Ketiga", "2026-11-20", ""],
              ["4", "Statistik Lain", "Berita Keempat", "2026-11-12", ""],
            ],
          })
        );
        return;
      }

      res.writeHead(404);
      res.end("Not found");
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr === "object");
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const result = await fetchLatestBpsBerita({
        limit: 3,
        targetUrl: `${baseUrl}/berita`,
      });
      assert.equal(result.ok, true);
      assert.equal(result.items.length, 3);
      assert.equal(result.latestDate, "2026-12-05");
      assert.equal(result.items[0].judul, "Berita Pertama");
      assert.equal(result.items[2].judul, "Berita Ketiga");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("protects /bps-berita route in proxy auth", () => {
    const decision = evaluateProxyAuth("/bps-berita", undefined);
    assert.deepEqual(decision, {
      action: "redirect",
      destination: "/login",
      status: 307,
    });
  });
});
