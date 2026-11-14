import type { XlsxMergeRange } from "./stockOpnameWideFormat";

export type XlsxCell = string | number | boolean | null | undefined;
export type XlsxRecord = Record<string, XlsxCell>;
export type XlsxTableSheet = { name: string; headers: string[]; rows: XlsxCell[][] };

type WorksheetDefinition = { name: string; worksheet: import("xlsx").WorkSheet };

const MIME_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function triggerBrowserDownload(filename: string, bytes: Uint8Array): void {
  const blob = new Blob([bytes as BlobPart], { type: MIME_TYPE });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename.endsWith(".xlsx") ? filename : `${filename}.xlsx`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

function createTableWorksheet(
  XLSX: typeof import("xlsx"),
  headers: string[],
  rows: XlsxCell[][],
): import("xlsx").WorkSheet {
  const worksheet = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  const columnCount = headers.length;
  const rowCount = rows.length + 1;

  worksheet["!cols"] = headers.map((header, columnIndex) => {
    const longestCell = rows.reduce((longest, row) => {
      const cellLength = String(row[columnIndex] ?? "").length;
      return Math.max(longest, cellLength);
    }, header.length);
    return { wch: Math.min(42, Math.max(12, longestCell + 2)) };
  });
  if (columnCount > 0) {
    worksheet["!autofilter"] = {
      ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rowCount - 1, c: columnCount - 1 } }),
    };
  }
  return worksheet;
}

function writeWorkbook(
  XLSX: typeof import("xlsx"),
  sheets: WorksheetDefinition[],
  subject: string,
): Uint8Array {
  const workbook = XLSX.utils.book_new();
  workbook.Props = {
    Title: "Secerca Ops — Laporan Operasional",
    Subject: subject,
    Author: "Secerca Ops",
  };
  for (const sheet of sheets) XLSX.utils.book_append_sheet(workbook, sheet.worksheet, sheet.name.slice(0, 31));
  const output = XLSX.write(workbook, { bookType: "xlsx", type: "array", compression: true });
  return new Uint8Array(output);
}

export async function buildXlsxBuffer(
  sheetName: string,
  headers: string[],
  rows: XlsxCell[][],
): Promise<Uint8Array> {
  const XLSX = await import("xlsx");
  return writeWorkbook(XLSX, [{ name: sheetName, worksheet: createTableWorksheet(XLSX, headers, rows) }], `Ekspor data ${sheetName}`);
}

export async function buildWorkbookXlsxBuffer(sheets: XlsxTableSheet[]): Promise<Uint8Array> {
  if (!sheets.length) throw new RangeError("Workbook harus memiliki minimal satu sheet.");
  const XLSX = await import("xlsx");
  const definitions = sheets.map(sheet => ({
    name: sheet.name,
    worksheet: createTableWorksheet(XLSX, sheet.headers, sheet.rows),
  }));
  return writeWorkbook(XLSX, definitions, "Ekspor data operasional Secerca Ops");
}

export async function buildGroupedXlsxBuffer(
  sheetName: string,
  groupHeaders: string[],
  subHeaders: string[],
  rows: XlsxCell[][],
  merges: XlsxMergeRange[],
): Promise<Uint8Array> {
  const XLSX = await import("xlsx");
  const columnCount = subHeaders.length;
  if (columnCount < 2 || groupHeaders.length !== columnCount || rows.some(row => row.length !== columnCount)) {
    throw new RangeError("Jumlah kolom header dan data Excel tidak konsisten.");
  }
  const worksheet = XLSX.utils.aoa_to_sheet([groupHeaders, subHeaders, ...rows]);
  for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
    const worksheetRow = rowIndex + 2;
    for (let openingColumn = 2; openingColumn + 3 < columnCount; openingColumn += 4) {
      const opening = rows[rowIndex][openingColumn];
      const incoming = rows[rowIndex][openingColumn + 1];
      const ending = rows[rowIndex][openingColumn + 2];
      if (opening === "" || incoming === "" || ending === "" || opening == null || incoming == null || ending == null) continue;
      const openingCell = XLSX.utils.encode_cell({ r: worksheetRow, c: openingColumn });
      const incomingCell = XLSX.utils.encode_cell({ r: worksheetRow, c: openingColumn + 1 });
      const endingCell = XLSX.utils.encode_cell({ r: worksheetRow, c: openingColumn + 2 });
      const stockOutCell = XLSX.utils.encode_cell({ r: worksheetRow, c: openingColumn + 3 });
      worksheet[stockOutCell] = {
        t: "n",
        f: `${openingCell}+${incomingCell}-${endingCell}`,
        v: Number(opening) + Number(incoming) - Number(ending),
        z: "0",
      };
    }
  }
  worksheet["!merges"] = merges;
  worksheet["!cols"] = subHeaders.map((header, index) => ({
    wch: index === 0 ? 32 : index === 1 ? 12 : Math.min(28, Math.max(18, header.length + 2)),
  }));
  worksheet["!autofilter"] = {
    ref: XLSX.utils.encode_range({ s: { r: 1, c: 0 }, e: { r: rows.length + 1, c: columnCount - 1 } }),
  };
  return writeWorkbook(XLSX, [{ name: sheetName, worksheet }], "Stock Opname horizontal per tanggal");
}

export async function downloadXlsx(filename: string, sheetName: string, headers: string[], rows: XlsxCell[][]): Promise<boolean> {
  if (!rows.length) return false;
  const bytes = await buildXlsxBuffer(sheetName, headers, rows);
  triggerBrowserDownload(filename, bytes);
  return true;
}

export async function downloadRowsXlsx(filename: string, sheetName: string, rows: XlsxRecord[]): Promise<boolean> {
  if (!rows.length) return false;
  const headers = Object.keys(rows[0]);
  if (!headers.length) return false;
  const values = rows.map(row => headers.map(header => row[header] ?? ""));
  return downloadXlsx(filename, sheetName, headers, values);
}

export async function downloadWorkbookXlsx(filename: string, sheets: XlsxTableSheet[]): Promise<boolean> {
  if (!sheets.length) return false;
  const bytes = await buildWorkbookXlsxBuffer(sheets);
  triggerBrowserDownload(filename, bytes);
  return true;
}

export async function downloadGroupedXlsx(
  filename: string,
  sheetName: string,
  groupHeaders: string[],
  subHeaders: string[],
  rows: XlsxCell[][],
  merges: XlsxMergeRange[],
): Promise<boolean> {
  if (!rows.length) return false;
  const bytes = await buildGroupedXlsxBuffer(sheetName, groupHeaders, subHeaders, rows, merges);
  triggerBrowserDownload(filename, bytes);
  return true;
}
