import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

export const DRIVE_CHUNK_BYTES = 1024 * 1024;
export const MAX_RECEIPT_BYTES = 6 * 1024 * 1024;
export const RECEIPT_MIME_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;
export type ReceiptMimeType = typeof RECEIPT_MIME_TYPES[number];
export type DriveUploadState = { uploadId: string; nextOffset: number; size: number; fileId: string | null; name?: string; mimeType?: ReceiptMimeType; complete: boolean };
export type DriveReceiptRef = { fileId: string; size: number; mimeType: ReceiptMimeType };
export type DriveEnv = Record<string, unknown>;

const setting = (env: DriveEnv, name: string): string | undefined => {
  const raw = env?.[name];
  const value = typeof raw === "string" ? raw.trim() : "";
  const fallback = process.env[name]?.trim();
  return value || fallback || undefined;
};

export function isDriveBridgeConfigured(env: DriveEnv): boolean {
  return Boolean(setting(env, "DRIVE_APPS_SCRIPT_URL") && setting(env, "DRIVE_HMAC_SECRET"));
}

/** Validates the bridge configuration; throws a user-safe message when incomplete. */
export function driveConfig(env: DriveEnv): { url: string; secret: string } {
  const url = setting(env, "DRIVE_APPS_SCRIPT_URL");
  const secret = setting(env, "DRIVE_HMAC_SECRET");
  if (!url || !secret) throw new Error("Penyimpanan Google Drive belum dikonfigurasi untuk deployment ini.");
  let parsed: URL;
  try { parsed = new URL(url); } catch { throw new Error("DRIVE_APPS_SCRIPT_URL harus berupa URL Web App Google Apps Script."); }
  if (parsed.protocol !== "https:" || parsed.hostname !== "script.google.com" || !parsed.pathname.endsWith("/exec")) {
    throw new Error("DRIVE_APPS_SCRIPT_URL harus berupa URL Web App Google Apps Script ber-HTTPS yang berakhir dengan /exec.");
  }
  return { url, secret };
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object).sort().map(key => `${JSON.stringify(key)}:${canonicalJson(object[key])}`).join(",")}}`;
}

async function callBridge<T>(env: DriveEnv, payload: Record<string, unknown>): Promise<T> {
  const { url, secret } = driveConfig(env);
  const body = { ...payload, timestamp: Date.now(), nonce: randomUUID().replace(/-/g, "") };
  const signature = createHmac("sha256", secret).update(canonicalJson(body), "utf8").digest("base64");
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, signature }),
    redirect: "follow",
    signal: AbortSignal.timeout(25_000),
  });
  if (!response.ok) throw new Error(`Google Drive bridge returned HTTP ${response.status}.`);
  const result = await response.json() as ({ ok?: boolean; error?: string } & T);
  if (!result || result.ok !== true) throw new Error(result?.error || "Google Drive bridge rejected the request.");
  return result;
}

export function newUploadId(): string {
  return randomUUID().replace(/-/g, "");
}

export type DriveUploadClaim = { branchId: number | null };

/** Binds an upload session to its owner and branch using an HMAC tag. */
export function createDriveUploadSessionId(env: DriveEnv, userId: number, branchId: number | null): string {
  if (!Number.isSafeInteger(userId) || userId < 1 || (branchId !== null && (!Number.isSafeInteger(branchId) || branchId < 1))) {
    throw new Error("Invalid receipt upload owner or branch.");
  }
  const unsigned = `${userId.toString(36)}_${(branchId ?? 0).toString(36)}_${newUploadId()}`;
  const signature = createHmac("sha256", driveConfig(env).secret).update(`secerca-receipt-upload:v1|${unsigned}`).digest("base64url").slice(0, 22);
  return `${unsigned}_${signature}`;
}

export function verifyDriveUploadSessionId(env: DriveEnv, uploadId: string, userId: number): DriveUploadClaim {
  const match = /^([0-9a-z]+)_([0-9a-z]+)_([a-f0-9]{32})_([A-Za-z0-9_-]{22})$/.exec(uploadId);
  if (!match) throw new Error("Invalid receipt upload session.");
  const ownerId = Number.parseInt(match[1], 36);
  const branchNumber = Number.parseInt(match[2], 36);
  if (!Number.isSafeInteger(ownerId) || ownerId < 1 || ownerId !== userId || !Number.isSafeInteger(branchNumber) || branchNumber < 0) {
    throw new Error("Receipt upload session owner mismatch.");
  }
  const unsigned = `${match[1]}_${match[2]}_${match[3]}`;
  const expected = Buffer.from(createHmac("sha256", driveConfig(env).secret).update(`secerca-receipt-upload:v1|${unsigned}`).digest("base64url").slice(0, 22));
  const received = Buffer.from(match[4]);
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) throw new Error("Invalid receipt upload signature.");
  return { branchId: branchNumber === 0 ? null : branchNumber };
}

export function startDriveUpload(env: DriveEnv, input: { uploadId: string; name: string; mimeType: ReceiptMimeType; size: number }): Promise<DriveUploadState> {
  return callBridge<DriveUploadState>(env, { action: "start", ...input });
}

export function uploadDriveChunk(env: DriveEnv, input: { uploadId: string; offset: number; dataBase64: string }): Promise<DriveUploadState> {
  return callBridge<DriveUploadState>(env, { action: "chunk", ...input });
}

export function getDriveUploadStatus(env: DriveEnv, uploadId: string): Promise<DriveUploadState> {
  return callBridge<DriveUploadState>(env, { action: "status", uploadId });
}

export async function finishDriveUpload(env: DriveEnv, uploadId: string): Promise<void> {
  await callBridge<{ cleared: boolean }>(env, { action: "finish", uploadId });
}

export async function deleteDriveReceiptFile(env: DriveEnv, fileId: string): Promise<void> {
  await callBridge<{ deleted: boolean }>(env, { action: "deleteFile", fileId });
}

/** Ganti nama berkas nota di Drive (dipakai penamaan otomatis). */
export async function renameDriveReceiptFile(env: DriveEnv, fileId: string, name: string): Promise<{ renamed: boolean; name: string }> {
  return callBridge(env, { action: "renameFile", fileId, name });
}

export function downloadDriveReceiptChunk(env: DriveEnv, input: { fileId: string; offset: number; totalSize: number }): Promise<{ dataBase64: string; offset: number; totalSize: number; name: string; mimeType: ReceiptMimeType }> {
  return callBridge(env, { action: "downloadChunk", ...input });
}

export function makeDriveReceiptRef(input: DriveReceiptRef): string {
  if (!/^[A-Za-z0-9_-]{10,256}$/.test(input.fileId) || !Number.isInteger(input.size) || input.size < 1 || input.size > MAX_RECEIPT_BYTES || !RECEIPT_MIME_TYPES.includes(input.mimeType)) {
    throw new Error("Invalid Google Drive receipt reference.");
  }
  return `gdrive:v1|${input.fileId}|${input.size}|${input.mimeType}`;
}

export function parseDriveReceiptRef(value: string | null | undefined): DriveReceiptRef | null {
  if (!value?.startsWith("gdrive:v1|")) return null;
  const parts = value.split("|");
  if (parts.length !== 4) return null;
  const [, fileId, rawSize, rawMimeType] = parts;
  const size = Number(rawSize);
  if (!/^[A-Za-z0-9_-]{10,256}$/.test(fileId) || !Number.isInteger(size) || size < 1 || size > MAX_RECEIPT_BYTES) return null;
  if (!RECEIPT_MIME_TYPES.includes(rawMimeType as ReceiptMimeType)) return null;
  return { fileId, size, mimeType: rawMimeType as ReceiptMimeType };
}
