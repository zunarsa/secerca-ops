import { describe, expect, it } from "vitest";
import { expensesRouter } from "./ops-expenses";
import type { Context } from "./_core/context";
import { makeDriveReceiptRef, parseDriveReceiptRef, createDriveUploadSessionId, verifyDriveUploadSessionId } from "./driveBridge";

const supabaseEnv = {
  RECEIPT_STORAGE_MODE: "supabase_storage",
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "service-role-key",
  SUPABASE_STORAGE_BUCKET: "expense-receipts",
};
const driveEnv = {
  RECEIPT_STORAGE_MODE: "google_drive",
  DRIVE_APPS_SCRIPT_URL: "https://script.google.com/macros/s/test/exec",
  DRIVE_HMAC_SECRET: "unit-test-only-secret-with-adequate-entropy",
};

function context(env: Record<string, unknown>) {
  return { user: { id: 1 }, access: { authorized: true, permissions: ["expenses"], branchIds: null, employeeId: null }, db: {}, env } as unknown as Context;
}
const callerFor = (env: Record<string, unknown>) => expensesRouter.createCaller(context(env));
const fakeUploadId = (owner: number, branch: number) => `${owner.toString(36)}_${branch.toString(36)}_${"a".repeat(32)}_${"b".repeat(22)}`;

describe("receipt storage mode resolution", () => {
  it("reports Supabase Storage when a complete Supabase configuration is present", async () => {
    await expect(callerFor(supabaseEnv).receiptStorageInfo()).resolves.toEqual({ mode: "supabase_storage", chunkBytes: 1024 * 1024 });
  });

  it("reports Google Drive when the bridge is configured and requested", async () => {
    await expect(callerFor(driveEnv).receiptStorageInfo()).resolves.toEqual({ mode: "google_drive", chunkBytes: 1024 * 1024 });
  });

  it("falls back to the only configured provider when no mode is declared", async () => {
    const { RECEIPT_STORAGE_MODE: _ignored, ...withoutMode } = supabaseEnv;
    await expect(callerFor(withoutMode).receiptStorageInfo()).resolves.toMatchObject({ mode: "supabase_storage" });
    await expect(callerFor({ DRIVE_APPS_SCRIPT_URL: driveEnv.DRIVE_APPS_SCRIPT_URL, DRIVE_HMAC_SECRET: driveEnv.DRIVE_HMAC_SECRET }).receiptStorageInfo()).resolves.toMatchObject({ mode: "google_drive" });
  });

  it("fails closed when Drive is requested without bridge credentials", async () => {
    await expect(callerFor({ RECEIPT_STORAGE_MODE: "google_drive", DRIVE_APPS_SCRIPT_URL: driveEnv.DRIVE_APPS_SCRIPT_URL }).receiptStorageInfo())
      .rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR" });
  });

  it("fails closed when nothing is configured", async () => {
    await expect(callerFor({}).receiptStorageInfo()).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR" });
  });
});

describe("Drive upload session authorization", () => {
  it("rejects a session issued to a different user before contacting the bridge", async () => {
    await expect(callerFor(driveEnv).receiptUploadChunk({ uploadId: fakeUploadId(2, 0), offset: 0, dataBase64: "AAAA" }))
      .rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("rejects status polling for a foreign session", async () => {
    await expect(callerFor(driveEnv).receiptUploadStatus({ uploadId: fakeUploadId(7, 0) })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("rejects Drive receipt creation when the bridge is not the active storage mode", async () => {
    await expect(callerFor(supabaseEnv).create({
      expenseDate: "2026-01-01", category: "x", description: "x", amount: 1, vendor: null,
      receiptDriveFileId: "abcdefghij", receiptUploadId: fakeUploadId(1, 0), receiptSize: 10, receiptMimeType: "image/png",
    })).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("rejects an incomplete Drive reference", async () => {
    await expect(callerFor(driveEnv).create({
      expenseDate: "2026-01-01", category: "x", description: "x", amount: 1, vendor: null, receiptDriveFileId: "abcdefghij",
    })).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("rejects mixing an inline receipt with a Drive reference", async () => {
    await expect(callerFor(driveEnv).create({
      expenseDate: "2026-01-01", category: "x", description: "x", amount: 1, vendor: null,
      receiptBase64: "AAAA", receiptDriveFileId: "abcdefghij",
    })).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});

describe("Drive receipt references and upload sessions", () => {
  it("round-trips a Drive receipt reference", () => {
    const ref = makeDriveReceiptRef({ fileId: "1AbCdEfGhIjKlMnOpQrStUvWxYz012345", size: 1234, mimeType: "image/png" });
    expect(ref.startsWith("gdrive:v1|")).toBe(true);
    expect(parseDriveReceiptRef(ref)).toEqual({ fileId: "1AbCdEfGhIjKlMnOpQrStUvWxYz012345", size: 1234, mimeType: "image/png" });
  });

  it("rejects malformed and oversized Drive references", () => {
    expect(parseDriveReceiptRef(null)).toBeNull();
    expect(parseDriveReceiptRef("receipts/abc")).toBeNull();
    expect(parseDriveReceiptRef("gdrive:v1|short|10|image/png")).toBeNull();
    expect(parseDriveReceiptRef("gdrive:v1|abcdefghijkl|0|image/png")).toBeNull();
    expect(parseDriveReceiptRef("gdrive:v1|abcdefghijkl|10|text/html")).toBeNull();
    expect(parseDriveReceiptRef("gdrive:v1|abcdefghijkl|999999999|image/png")).toBeNull();
    expect(parseDriveReceiptRef("gdrive:v1|abcdefghijkl|10|image/png|extra")).toBeNull();
    expect(() => makeDriveReceiptRef({ fileId: "abcdefghijkl", size: 1, mimeType: "image/png" })).not.toThrow();
    expect(() => makeDriveReceiptRef({ fileId: "abcdefghijkl", size: 7 * 1024 * 1024, mimeType: "image/png" })).toThrow();
  });

  it("binds an upload session to its owner and branch", () => {
    const session = createDriveUploadSessionId(driveEnv, 19, 42);
    expect(verifyDriveUploadSessionId(driveEnv, session, 19)).toEqual({ branchId: 42 });
    expect(() => verifyDriveUploadSessionId(driveEnv, session, 20)).toThrow();
    const tampered = `${session.slice(0, -1)}${session.endsWith("A") ? "B" : "A"}`;
    expect(() => verifyDriveUploadSessionId(driveEnv, tampered, 19)).toThrow();
    expect(() => verifyDriveUploadSessionId(driveEnv, "not-a-session", 19)).toThrow();
  });

  it("represents a general receipt session without granting branch access", () => {
    const session = createDriveUploadSessionId(driveEnv, 19, null);
    expect(verifyDriveUploadSessionId(driveEnv, session, 19)).toEqual({ branchId: null });
  });
});
