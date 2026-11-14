import { describe, expect, it } from "vitest";
import { buildStockOpnameWideSheet, stockOpnameDates } from "./stockOpnameWideFormat";

describe("Stock Opname horizontal Excel format", () => {
  it("enumerates inclusive calendar dates without timezone shifts", () => {
    expect(stockOpnameDates("2026-10-30", "2026-11-01")).toEqual([
      "2026-10-30",
      "2026-10-31",
      "2026-11-01",
    ]);
  });

  it("creates four ordered stock columns per date and leaves uncounted dates blank", () => {
    const sheet = buildStockOpnameWideSheet(
      [{ id: 1, name: "Kopi Beans Blend", unit: "kg" }],
      [{
        itemId: 1,
        itemName: "Kopi Beans Blend",
        unit: "kg",
        countDate: "2026-10-30",
        openingStock: "15.000",
        stockIn: "3.000",
        quantity: "16.000",
        stockOut: "2.000",
      }],
      ["2026-10-30", "2026-10-31"],
    );

    expect(sheet.subHeaders).toEqual([
      "Nama Bahan Baku",
      "Satuan",
      "Stock Awal",
      "Stock Masuk",
      "Stock Akhir",
      "Stock Keluar / Yang Digunakan",
      "Stock Awal",
      "Stock Masuk",
      "Stock Akhir",
      "Stock Keluar / Yang Digunakan",
    ]);
    expect(sheet.rows).toEqual([["Kopi Beans Blend", "kg", 15, 3, 16, 2, "", "", "", ""]]);
    expect(sheet.merges).toEqual([
      { s: { r: 0, c: 2 }, e: { r: 0, c: 5 } },
      { s: { r: 0, c: 6 }, e: { r: 0, c: 9 } },
    ]);
  });

  it("includes archived items with history and rounds legacy decimals to whole numbers", () => {
    const sheet = buildStockOpnameWideSheet(
      [{ id: 1, name: "Kopi Beans Blend", unit: "kg" }],
      [{
        itemId: 2,
        itemName: "Sirup lama",
        unit: "ml",
        countDate: "2026-10-30",
        openingStock: "12.4",
        stockIn: "0.2",
        quantity: "10.6",
        stockOut: "2.0",
      }],
      ["2026-10-30"],
    );
    expect(sheet.rows).toEqual([
      ["Kopi Beans Blend", "kg", "", "", "", ""],
      ["Sirup lama", "ml", 12, 0, 11, 1],
    ]);
  });

  it("rejects invalid and excessively wide date ranges", () => {
    expect(() => stockOpnameDates("2026-02-30", "2026-03-01")).toThrow(RangeError);
    expect(() => stockOpnameDates("2026-10-02", "2026-10-01")).toThrow(RangeError);
    expect(() => stockOpnameDates("2024-01-01", "2025-01-01")).toThrow("maksimal 366 hari");
  });
});
