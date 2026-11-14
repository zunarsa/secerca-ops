import { calculateStockOut, sortStockOpnameItems } from "../../../shared/stockOpname";
import { isValidDateRange } from "./dashboardDateRange";

export type StockOpnameWideItem = { id: number; name: string; unit: string };
export type StockOpnameWideRecord = {
  itemId: number;
  itemName: string;
  unit: string;
  countDate: string;
  openingStock: string | number | null;
  stockIn: string | number | null;
  quantity: string | number | null;
  stockOut: string | number | null;
};
export type XlsxMergeRange = { s: { r: number; c: number }; e: { r: number; c: number } };
export type StockOpnameWideSheet = {
  dates: string[];
  groupHeaders: string[];
  subHeaders: string[];
  rows: Array<Array<string | number>>;
  merges: XlsxMergeRange[];
};

export function stockOpnameDates(startDate: string, endDate: string, maximumDays = 366): string[] {
  if (!isValidDateRange(startDate, endDate)) {
    throw new RangeError("Pilih rentang tanggal yang valid; tanggal awal tidak boleh setelah tanggal akhir.");
  }

  const end = new Date(`${endDate}T00:00:00.000Z`);
  const cursor = new Date(`${startDate}T00:00:00.000Z`);
  const dates: string[] = [];
  while (cursor <= end) {
    dates.push(cursor.toISOString().slice(0, 10));
    if (dates.length > maximumDays) {
      throw new RangeError(`Ekspor Excel dibatasi maksimal ${maximumDays} hari per file agar tetap nyaman dibaca.`);
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

function displayDate(date: string): string {
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T12:00:00.000Z`));
}

function integerCell(value: string | number | null): string | number {
  return value === null || value === "" ? "" : Math.round(Number(value));
}

export function buildStockOpnameWideSheet(
  items: StockOpnameWideItem[],
  records: StockOpnameWideRecord[],
  dates: string[],
): StockOpnameWideSheet {
  const itemsById = new Map<number, StockOpnameWideItem>();
  for (const item of items) itemsById.set(item.id, item);
  for (const record of records) {
    if (!itemsById.has(record.itemId)) {
      itemsById.set(record.itemId, { id: record.itemId, name: record.itemName, unit: record.unit });
    }
  }

  const recordsByItemAndDate = new Map<string, StockOpnameWideRecord>();
  for (const record of records) recordsByItemAndDate.set(`${record.itemId}:${record.countDate}`, record);

  const groupedDateHeaders = dates.flatMap(date => [displayDate(date), "", "", ""]);
  const dailyHeaders = dates.flatMap(() => ["Stock Awal", "Stock Masuk", "Stock Akhir", "Stock Keluar / Yang Digunakan"]);
  const materials = sortStockOpnameItems([...itemsById.values()], item => item.name);
  const rows = materials.map(item => [
    item.name,
    item.unit,
    ...dates.flatMap(date => {
      const record = recordsByItemAndDate.get(`${item.id}:${date}`);
      if (!record) return ["", "", "", ""];
      const openingStock = integerCell(record.openingStock);
      const stockIn = integerCell(record.stockIn);
      const endingStock = integerCell(record.quantity);
      const stockOut = calculateStockOut(openingStock, stockIn, endingStock);
      return [openingStock, stockIn, endingStock, stockOut];
    }),
  ]);

  return {
    dates,
    groupHeaders: ["", "", ...groupedDateHeaders],
    subHeaders: ["Nama Bahan Baku", "Satuan", ...dailyHeaders],
    rows,
    merges: dates.map((_, index) => ({ s: { r: 0, c: 2 + index * 4 }, e: { r: 0, c: 5 + index * 4 } })),
  };
}
