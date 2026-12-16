import { describe, expect, it } from "vitest";
import { expensesRouter } from "./ops-expenses";
import type { Context } from "./_core/context";

const context = {
  user: { id: 1 },
  access: { authorized: true, permissions: ["expenses"], branchIds: null },
  db: {},
  env: { RECEIPT_STORAGE_MODE: "google_drive" },
} as unknown as Context;

describe("unsupported Drive receipts", () => {
  it("fails closed for configuration, upload, download, and Drive receipt creation", async () => {
    const caller = expensesRouter.createCaller(context);
    const unsupported = { code: "NOT_IMPLEMENTED" };
    await expect(caller.receiptStorageInfo()).rejects.toMatchObject(unsupported);
    await expect(caller.receiptUploadStart({ name: "receipt.pdf", mimeType: "application/pdf", size: 1 })).rejects.toMatchObject(unsupported);
    await expect(caller.receiptUploadChunk({ uploadId: "x", offset: 0, dataBase64: "" })).rejects.toMatchObject(unsupported);
    await expect(caller.receiptUploadStatus({ uploadId: "x" })).rejects.toMatchObject(unsupported);
    await expect(caller.receiptDownloadChunk({ id: 1, offset: 0 })).rejects.toMatchObject(unsupported);
    await expect(caller.create({ expenseDate: "2026-01-01", category: "x", description: "x", amount: 1, vendor: null, receiptDriveFileId: "x" })).rejects.toMatchObject(unsupported);
  });
});
