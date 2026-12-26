import { TRPCError } from "@trpc/server";
import { and, eq, gte, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { branches, expenses } from "../drizzle/schema";
import type { Context } from "./_core/context";
import { router, protectedProcedure, requirePermission, requireBranch } from "./_core/trpc";
import { fresh } from "./db";
import {
  DRIVE_CHUNK_BYTES,
  MAX_RECEIPT_BYTES as MAX_DRIVE_RECEIPT_BYTES,
  RECEIPT_MIME_TYPES,
  createDriveUploadSessionId,
  deleteDriveReceiptFile,
  downloadDriveReceiptChunk,
  finishDriveUpload,
  getDriveUploadStatus,
  isDriveBridgeConfigured,
  makeDriveReceiptRef,
  parseDriveReceiptRef,
  startDriveUpload,
  uploadDriveChunk,
  verifyDriveUploadSessionId,
} from "./driveBridge";
import { DEFAULT_RECEIPT_NAME_TEMPLATE, renderReceiptName } from "./receiptNaming";

const MAX_RECEIPT = 6 * 1024 * 1024;
const CHUNK_BYTES = 1024 * 1024;

/**
 * Template nama berkas nota. Bisa diatur lewat env `RECEIPT_NAME_TEMPLATE`
 * tanpa mengubah kode. Token yang tersedia:
 * {date} {date8} {tahun} {bulan} {hari} {branch} {category} {description}
 * {amount} {user} {seq} {ext}
 */
function receiptNameTemplate(env: Record<string, unknown>): string {
  const raw = env.RECEIPT_NAME_TEMPLATE;
  return typeof raw === "string" && raw.trim() ? raw.trim() : DEFAULT_RECEIPT_NAME_TEMPLATE;
}

/**
 * Ambil nomor urut berikutnya secara atomik. Satu INSERT ... ON CONFLICT DO UPDATE
 * membuat dua upload bersamaan tidak pernah mendapat nomor yang sama.
 */
async function reserveSequence(ctx: Context, branchId: number | null, expenseDate: string): Promise<number> {
  // Nota tanpa cabang (pengeluaran umum) memakai penanda 0 agar tetap unik.
  const laneKey = branchId ?? 0;
  const rows = await ctx.db.execute(sql`
    insert into receipt_sequence ("expenseDate", "branchId", "lastSeq", "updatedAt")
    values (${expenseDate}, ${laneKey}, 1, now())
    on conflict ("expenseDate", "branchId") do update
      set "lastSeq" = receipt_sequence."lastSeq" + 1, "updatedAt" = now()
    returning "lastSeq" as seq
  `);
  const seq = Number((rows as unknown as { rows?: Array<{ seq: number }> }).rows?.[0]?.seq);
  if (!Number.isFinite(seq) || seq < 1) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Penomoran nota gagal." });
  return seq;
}

async function branchLabel(ctx: Context, branchId: number | null): Promise<string | null> {
  if (branchId === null) return "umum";
  const [row] = await ctx.db.select({ name: branches.name }).from(branches).where(eq(branches.id, branchId)).limit(1);
  return row?.name ?? null;
}
const id = z.number().int().positive();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}, "Invalid date");
const mime = z.enum(RECEIPT_MIME_TYPES);
const name = z.string().trim().min(1).max(255);
const uploadId = z.string().regex(/^[A-Za-z0-9_-]{20,80}$/);

type StorageMode = "supabase_storage" | "google_drive" | "unconfigured";

function supabaseConfig(env: Record<string, unknown>) {
  const values = env as Record<string, string | undefined>;
  const projectUrl = values.SUPABASE_URL;
  const serviceKey = values.SUPABASE_SERVICE_ROLE_KEY;
  const bucket = values.SUPABASE_STORAGE_BUCKET;
  if (!projectUrl || !serviceKey || !bucket) return null;
  let url: URL;
  try { url = new URL(projectUrl); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash) return null;
  if (!/^[a-zA-Z0-9._-]+$/.test(bucket)) return null;
  return { base: `${url.origin}/storage/v1/object`, bucket, key: serviceKey };
}

function storage(env: Record<string, unknown>) {
  const config = supabaseConfig(env);
  if (!config) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Receipt storage is not configured" });
  return config;
}

function receiptStorageMode(env: Record<string, unknown>): StorageMode {
  const requested = typeof env.RECEIPT_STORAGE_MODE === "string" ? env.RECEIPT_STORAGE_MODE : "";
  if (requested === "google_drive") return isDriveBridgeConfigured(env) ? "google_drive" : "unconfigured";
  if (requested === "supabase_storage") return supabaseConfig(env) ? "supabase_storage" : "unconfigured";
  if (supabaseConfig(env)) return "supabase_storage";
  if (isDriveBridgeConfigured(env)) return "google_drive";
  return "unconfigured";
}

function objectPath(bucket: string, key: string) { return `${encodeURIComponent(bucket)}/${key.split("/").map(encodeURIComponent).join("/")}`; }
function storageHeaders(key: string) { return { apikey: key, Authorization: `Bearer ${key}` }; }
function bytesForReceipt(base64: string, type: z.infer<typeof mime>) {
  if (!base64 || base64.length > Math.ceil(MAX_RECEIPT / 3) * 4 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(base64)) throw new TRPCError({ code: "BAD_REQUEST", message: "Invalid or oversized receipt" });
  const bytes = Uint8Array.from(atob(base64), char => char.charCodeAt(0));
  if (!bytes.length || bytes.length > MAX_RECEIPT) throw new TRPCError({ code: "BAD_REQUEST", message: "Invalid or oversized receipt" });
  const match = type === "image/jpeg" ? bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff : type === "image/png" ? [137,80,78,71,13,10,26,10].every((v, i) => bytes[i] === v) : type === "image/webp" ? [82,73,70,70].every((v, i) => bytes[i] === v) && [87,69,66,80].every((v, i) => bytes[i + 8] === v) : [37,80,68,70,45].every((v, i) => bytes[i] === v);
  if (!match) throw new TRPCError({ code: "BAD_REQUEST", message: "Receipt content does not match its type" });
  return bytes;
}
async function authorize(ctx: any, branchId: number | null) {
  await requirePermission(ctx, "expenses");
  // General expenses are reserved for unrestricted users; never pass null to a
  // helper intended for concrete branch IDs.
  if (branchId === null) {
    if (!ctx.access?.authorized || ctx.access.branchIds !== null) throw new TRPCError({ code: "FORBIDDEN" });
  } else await requireBranch(ctx, branchId);
}
async function visible(ctx: any, branchId: number | null) {
  if (branchId === null) return ctx.access?.authorized === true && ctx.access.branchIds === null;
  try { await requireBranch(ctx, branchId); return true; }
  catch (error) { if (error instanceof TRPCError && error.code === "FORBIDDEN") return false; throw error; }
}

/** Resolves the branch an upload session was issued for, rejecting foreign sessions. */
function sessionBranch(ctx: any, uploadIdValue: string): number | null {
  try { return verifyDriveUploadSessionId(ctx.env, uploadIdValue, ctx.user.id).branchId; }
  catch { throw new TRPCError({ code: "FORBIDDEN", message: "Sesi upload tidak berlaku atau bukan milik akun ini." }); }
}

/** A session must target a branch the caller can actually reach. */
function requireSessionAccess(ctx: any, branchId: number | null): void {
  if (branchId === null) {
    if (ctx.access?.authorized !== true || ctx.access.branchIds !== null) throw new TRPCError({ code: "FORBIDDEN", message: "Sesi upload tidak memiliki cabang yang dapat diakses akun ini." });
    return;
  }
  requireBranch(ctx, branchId);
}

const selection = { id: expenses.id, branchId: expenses.branchId, expenseDate: expenses.expenseDate, category: expenses.category, description: expenses.description, amount: expenses.amount, vendor: expenses.vendor, receiptName: expenses.receiptName, createdBy: expenses.createdBy, branchName: branches.name };
async function listRows(ctx: Context, startDate: string, endDate: string, branchId?: number) {
  await requirePermission(ctx, "expenses");
  if (branchId !== undefined) await requireBranch(ctx, branchId);
  const rows = await ctx.db.select(selection).from(expenses).leftJoin(branches, eq(expenses.branchId, branches.id)).where(and(gte(expenses.expenseDate, startDate), lte(expenses.expenseDate, endDate), branchId === undefined ? undefined : eq(expenses.branchId, branchId), fresh));
  if (branchId !== undefined) return rows;
  const allowed = await Promise.all(rows.map((row: { branchId: number | null }) => visible(ctx, row.branchId)));
  return rows.filter((_: unknown, index: number) => allowed[index]);
}
const createInput = z.object({
  branchId: id.optional(),
  expenseDate: date,
  category: z.string().trim().min(1).max(120),
  description: z.string().trim().min(1).max(5000),
  amount: z.number().positive().finite().max(999999999999.99).refine(n => Math.abs(n * 100 - Math.round(n * 100)) < 0.00001),
  vendor: z.string().max(180).nullable(),
  receiptBase64: z.string().max(Math.ceil(MAX_RECEIPT / 3) * 4).optional(),
  receiptName: name.optional(),
  receiptMimeType: mime.optional(),
  receiptDriveFileId: z.string().regex(/^[A-Za-z0-9_-]{10,256}$/).optional(),
  receiptUploadId: uploadId.optional(),
  receiptSize: z.number().int().positive().max(MAX_DRIVE_RECEIPT_BYTES).optional(),
}).strict();

export const expensesRouter = router({
  list: protectedProcedure.input(z.object({ date, branchId: id.optional() })).query(({ ctx, input }) => listRows(ctx, input.date, input.date, input.branchId)),
  exportRange: protectedProcedure.input(z.object({ startDate: date, endDate: date, branchId: id.optional() }).refine(v => v.startDate <= v.endDate && (Date.parse(v.endDate) - Date.parse(v.startDate)) / 86400000 <= 365, "Invalid date range")).query(({ ctx, input }) => listRows(ctx, input.startDate, input.endDate, input.branchId)),
  receiptStorageInfo: protectedProcedure.query(async ({ ctx }) => {
    await requirePermission(ctx, "expenses");
    const mode = receiptStorageMode(ctx.env);
    if (mode === "unconfigured") throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Penyimpanan nota belum dikonfigurasi." });
    return { mode, chunkBytes: mode === "google_drive" ? DRIVE_CHUNK_BYTES : CHUNK_BYTES };
  }),
  create: protectedProcedure.input(createInput).mutation(async ({ ctx, input }) => {
    await authorize(ctx, input.branchId ?? null);
    const mode = receiptStorageMode(ctx.env);
    const hasDriveReference = input.receiptDriveFileId !== undefined || input.receiptUploadId !== undefined || input.receiptSize !== undefined;
    if (input.receiptBase64 !== undefined && hasDriveReference) throw new TRPCError({ code: "BAD_REQUEST", message: "Pilih satu sumber bukti saja." });

    let receiptKey: string | null = null;
    let receiptName: string | null = null;
    let config: ReturnType<typeof storage> | undefined;

    if (input.receiptBase64 !== undefined) {
      if (mode !== "supabase_storage") throw new TRPCError({ code: "BAD_REQUEST", message: "Penyimpanan Supabase belum dikonfigurasi. Unggah ulang nota setelah pengelola menyiapkan storage." });
      if (input.receiptName === undefined || input.receiptMimeType === undefined) throw new TRPCError({ code: "BAD_REQUEST", message: "Incomplete receipt" });
      const bytes = bytesForReceipt(input.receiptBase64, input.receiptMimeType);
      config = storage(ctx.env);
      receiptKey = `receipts/${crypto.randomUUID()}`;
      const response = await fetch(`${config.base}/${objectPath(config.bucket, receiptKey)}`, { method: "POST", headers: { ...storageHeaders(config.key), "Content-Type": input.receiptMimeType, "x-upsert": "false" }, body: bytes as BodyInit });
      if (!response.ok) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Receipt upload failed" });
      receiptName = input.receiptName;
    } else if (hasDriveReference) {
      if (mode !== "google_drive") throw new TRPCError({ code: "BAD_REQUEST", message: "Penyimpanan Google Drive belum dikonfigurasi." });
      if (!input.receiptDriveFileId || !input.receiptUploadId || !input.receiptSize || !input.receiptMimeType) throw new TRPCError({ code: "BAD_REQUEST", message: "Data upload Drive tidak lengkap atau tidak valid." });
      requireSessionAccess(ctx, sessionBranch(ctx, input.receiptUploadId));
      const state = await getDriveUploadStatus(ctx.env, input.receiptUploadId).catch(() => null);
      if (!state || !state.complete || state.fileId !== input.receiptDriveFileId || state.size !== input.receiptSize || state.mimeType !== input.receiptMimeType) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Bukti Drive tidak cocok dengan sesi upload yang selesai." });
      }
      receiptKey = makeDriveReceiptRef({ fileId: input.receiptDriveFileId, size: input.receiptSize, mimeType: input.receiptMimeType });

      // Nama berkas sudah ditetapkan saat upload dimulai; pakai nama nyata dari Drive
      // supaya DB dan Drive selalu sama. Fallback ke nama kiriman bila tidak ada.
      receiptName = (state.name || input.receiptName || "bukti-pengeluaran").replace(/[\\/\u0000-\u001f\u007f]/g, "_").trim().slice(0, 255) || "bukti-pengeluaran";
    }

    try {
      const [result] = await ctx.db.insert(expenses).values({ branchId: input.branchId ?? null, expenseDate: input.expenseDate, category: input.category, description: input.description, amount: input.amount.toFixed(2), vendor: input.vendor, receiptKey, receiptName, createdBy: ctx.user.email || ctx.user.name || String(ctx.user.id) }).returning();
      if (input.receiptUploadId) await finishDriveUpload(ctx.env, input.receiptUploadId).catch(() => undefined);
      return { id: result.id };
    } catch (error) {
      if (config && receiptKey) { try { await fetch(`${config.base}/${objectPath(config.bucket, receiptKey)}`, { method: "DELETE", headers: storageHeaders(config.key) }); } catch { /* best-effort orphan cleanup */ } }
      if (input.receiptDriveFileId) await deleteDriveReceiptFile(ctx.env, input.receiptDriveFileId).catch(() => undefined);
      throw error;
    }
  }),
  receiptUrl: protectedProcedure.input(z.object({ id })).query(async ({ ctx, input }) => {
    await requirePermission(ctx, "expenses");
    const [row] = await ctx.db.select({ branchId: expenses.branchId, receiptKey: expenses.receiptKey, receiptName: expenses.receiptName }).from(expenses).where(eq(expenses.id, input.id)).limit(1);
    if (!row) throw new TRPCError({ code: "NOT_FOUND" });
    if (row.branchId === null) { if (ctx.access?.authorized !== true || ctx.access.branchIds !== null) throw new TRPCError({ code: "FORBIDDEN" }); }
    else await requireBranch(ctx, row.branchId);
    if (!row.receiptKey) return { unavailable: true, url: undefined, drive: undefined };

    const driveRef = parseDriveReceiptRef(row.receiptKey);
    if (driveRef) {
      if (!isDriveBridgeConfigured(ctx.env)) return { unavailable: true, url: undefined, drive: undefined };
      return { url: undefined, unavailable: false, drive: { name: row.receiptName || "bukti-pengeluaran", size: driveRef.size, mimeType: driveRef.mimeType } };
    }

    if (!/^receipts\/[0-9a-f-]{36}$/i.test(row.receiptKey)) return { unavailable: true, url: undefined, drive: undefined };
    const config = supabaseConfig(ctx.env);
    if (!config) return { unavailable: true, url: undefined, drive: undefined };
    const response = await fetch(`${config.base}/sign/${objectPath(config.bucket, row.receiptKey)}`, { method: "POST", headers: { ...storageHeaders(config.key), "Content-Type": "application/json" }, body: JSON.stringify({ expiresIn: 60 }) });
    if (!response.ok) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Receipt unavailable" });
    const result = await response.json() as { signedURL?: unknown };
    if (typeof result.signedURL !== "string" || !result.signedURL.startsWith("/object/sign/")) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Invalid receipt URL" });
    return { url: `${new URL(config.base).origin}/storage/v1${result.signedURL}`, unavailable: false, drive: undefined };
  }),
  receiptUploadStart: protectedProcedure.input(z.object({
    name,
    mimeType: mime,
    size: z.number().int().positive().max(MAX_DRIVE_RECEIPT_BYTES),
    branchId: id.optional(),
    /** Metadata opsional untuk penamaan otomatis; bila lengkap, nama berkas dibuat sendiri. */
    expenseDate: date.optional(),
    category: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().min(1).max(5000).optional(),
    amount: z.number().positive().finite().optional(),
  })).mutation(async ({ ctx, input }) => {
    await authorize(ctx, input.branchId ?? null);
    if (receiptStorageMode(ctx.env) !== "google_drive") throw new TRPCError({ code: "BAD_REQUEST", message: "Penyimpanan Google Drive belum dikonfigurasi." });

    // Tentukan nama final sebelum upload agar berkas di Drive langsung rapi.
    let uploadedName = input.name;
    if (input.expenseDate && input.category && input.description && input.amount) {
      uploadedName = renderReceiptName(receiptNameTemplate(ctx.env), {
        date: input.expenseDate,
        branchName: await branchLabel(ctx, input.branchId ?? null),
        category: input.category,
        description: input.description,
        amount: input.amount,
        userEmail: ctx.user.email,
        sequence: await reserveSequence(ctx, input.branchId ?? null, input.expenseDate),
        mimeType: input.mimeType,
      }, input.name);
    }

    const sessionId = createDriveUploadSessionId(ctx.env, ctx.user.id, input.branchId ?? null);
    return startDriveUpload(ctx.env, { uploadId: sessionId, name: uploadedName, mimeType: input.mimeType, size: input.size }).catch(() => { throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Google Drive tidak dapat memulai upload." }); });
  }),
  receiptUploadChunk: protectedProcedure.input(z.object({ uploadId, offset: z.number().int().nonnegative().max(MAX_DRIVE_RECEIPT_BYTES), dataBase64: z.string().min(4).max(Math.ceil(DRIVE_CHUNK_BYTES / 3) * 4 + 16) })).mutation(async ({ ctx, input }) => {
    await requirePermission(ctx, "expenses");
    if (receiptStorageMode(ctx.env) !== "google_drive") throw new TRPCError({ code: "BAD_REQUEST", message: "Penyimpanan Google Drive belum dikonfigurasi." });
    requireSessionAccess(ctx, sessionBranch(ctx, input.uploadId));
    return uploadDriveChunk(ctx.env, { uploadId: input.uploadId, offset: input.offset, dataBase64: input.dataBase64 }).catch(() => { throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Bagian nota gagal diunggah ke Google Drive." }); });
  }),
  receiptUploadStatus: protectedProcedure.input(z.object({ uploadId })).query(async ({ ctx, input }) => {
    await requirePermission(ctx, "expenses");
    if (receiptStorageMode(ctx.env) !== "google_drive") throw new TRPCError({ code: "BAD_REQUEST", message: "Penyimpanan Google Drive belum dikonfigurasi." });
    requireSessionAccess(ctx, sessionBranch(ctx, input.uploadId));
    return getDriveUploadStatus(ctx.env, input.uploadId).catch(() => { throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Status upload Drive tidak tersedia." }); });
  }),
  receiptDownloadChunk: protectedProcedure.input(z.object({ id, offset: z.number().int().nonnegative().max(MAX_DRIVE_RECEIPT_BYTES) })).query(async ({ ctx, input }) => {
    await requirePermission(ctx, "expenses");
    const [row] = await ctx.db.select({ branchId: expenses.branchId, receiptKey: expenses.receiptKey }).from(expenses).where(eq(expenses.id, input.id)).limit(1);
    if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Bukti pengeluaran tidak ditemukan." });
    if (row.branchId === null) { if (ctx.access?.authorized !== true || ctx.access.branchIds !== null) throw new TRPCError({ code: "FORBIDDEN" }); }
    else await requireBranch(ctx, row.branchId);
    const driveRef = parseDriveReceiptRef(row.receiptKey);
    if (!driveRef || !isDriveBridgeConfigured(ctx.env)) throw new TRPCError({ code: "BAD_REQUEST", message: "Bukti ini belum tersedia pada Google Drive." });
    return downloadDriveReceiptChunk(ctx.env, { fileId: driveRef.fileId, offset: input.offset, totalSize: driveRef.size }).catch(() => { throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Bukti tidak dapat diunduh dari Google Drive." }); });
  }),
});
