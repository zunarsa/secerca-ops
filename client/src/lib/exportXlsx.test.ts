import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { buildGroupedXlsxBuffer, buildWorkbookXlsxBuffer } from "./exportXlsx";

describe("XLSX builder", () => {
  it("writes date groups across the Stock Opname sheet with four stock subcolumns", async () => {
    const subHeaders = [
      "Nama Bahan Baku",
      "Satuan",
      "Stock Awal",
      "Stock Masuk",
      "Stock Akhir",
      "Stock Keluar / Yang Digunakan",
    ];
    const merges = [{ s: { r: 0, c: 2 }, e: { r: 0, c: 5 } }];
    const bytes = await buildGroupedXlsxBuffer(
      "Stock Opname",
      ["", "", "21 Okt 2026", "", "", ""],
      subHeaders,
      [["Kopi Beans Blend", "kg", 15, 3, 16, 999]],
      merges,
    );

    const workbook = XLSX.read(bytes, { type: "array" });
    const worksheet = workbook.Sheets["Stock Opname"];
    const rows = XLSX.utils.sheet_to_json<(string | number)[]>(worksheet, { header: 1, raw: true });
    expect(rows[0][2]).toBe("21 Okt 2026");
    expect(rows[1]).toEqual(subHeaders);
    expect(rows[2]).toEqual(["Kopi Beans Blend", "kg", 15, 3, 16, 2]);
    expect(worksheet.F3?.f).toBe("C3+D3-E3");
    expect(worksheet.F3?.v).toBe(2);
    expect(worksheet["!merges"]).toEqual(merges);
    expect(worksheet["!autofilter"]?.ref).toBe("A2:F3");
  });

  it("keeps each module in its own sheet in a multi-sheet workbook", async () => {
    const bytes = await buildWorkbookXlsxBuffer([
      { name: "Ringkasan", headers: ["Metrik", "Nilai"], rows: [["Penjualan", 125000]] },
      { name: "Aktivitas", headers: ["Aktor", "Detail"], rows: [["Manajer", "Laporan disimpan"]] },
    ]);

    const workbook = XLSX.read(bytes, { type: "array" });
    expect(workbook.SheetNames).toEqual(["Ringkasan", "Aktivitas"]);
    expect(XLSX.utils.sheet_to_json<(string | number)[]>(workbook.Sheets.Ringkasan, { header: 1, raw: true })).toEqual([
      ["Metrik", "Nilai"],
      ["Penjualan", 125000],
    ]);
    expect(XLSX.utils.sheet_to_json<(string | number)[]>(workbook.Sheets.Aktivitas, { header: 1, raw: true })).toEqual([
      ["Aktor", "Detail"],
      ["Manajer", "Laporan disimpan"],
    ]);
  });
});
