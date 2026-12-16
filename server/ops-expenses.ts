import { TRPCError } from "@trpc/server";
import { and, eq, gte, lte } from "drizzle-orm";
import { z } from "zod";
import { branches, expenses } from "../drizzle/schema";
import type { Context } from "./_core/context";
import { router, protectedProcedure, requirePermission, requireBranch } from "./_core/trpc";

const MAX_RECEIPT = 6 * 1024 * 1024;
const CHUNK_BYTES = 1024 * 1024;
const id = z.number().int().positive();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}, "Invalid date");
const mime = z.enum(["image/jpeg", "image/png", "image/webp", "application/pdf"]);
const name = z.string().trim().min(1).max(255);
const unsupported = () => { throw new TRPCError({ code: "NOT_IMPLEMENTED", message: "Google Drive receipts are not supported" }); };

function storage(env: any) {
  if (env.RECEIPT_STORAGE_MODE && env.RECEIPT_STORAGE_MODE !== "supabase_storage") unsupported();
  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_STORAGE_BUCKET } = env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !SUPABASE_STORAGE_BUCKET) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Receipt storage is not configured" });
  let url: URL;
  try { url = new URL(SUPABASE_URL); } catch { throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Invalid receipt storage configuration" }); }
  if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash || !/^[a-zA-Z0-9._-]+$/.test(SUPABASE_STORAGE_BUCKET)) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Invalid receipt storage configuration" });
  return { base: `${url.origin}/storage/v1/object`, bucket: SUPABASE_STORAGE_BUCKET as string, key: SUPABASE_SERVICE_ROLE_KEY as string };
}
function objectPath(bucket: string, key: string) { return `${encodeURIComponent(bucket)}/${key.split("/").map(encodeURIComponent).join("/")}`; }
function headers(key: string) { return { apikey: key, Authorization: `Bearer ${key}` }; }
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
const selection = { id: expenses.id, branchId: expenses.branchId, expenseDate: expenses.expenseDate, category: expenses.category, description: expenses.description, amount: expenses.amount, vendor: expenses.vendor, receiptName: expenses.receiptName, createdBy: expenses.createdBy, branchName: branches.name };
async function listRows(ctx: Context, startDate: string, endDate: string, branchId?: number) {
  await requirePermission(ctx, "expenses");
  if (branchId !== undefined) await requireBranch(ctx, branchId);
  const rows = await ctx.db.select(selection).from(expenses).leftJoin(branches, eq(expenses.branchId, branches.id)).where(and(gte(expenses.expenseDate, startDate), lte(expenses.expenseDate, endDate), branchId === undefined ? undefined : eq(expenses.branchId, branchId)));
  if (branchId !== undefined) return rows;
  const allowed = await Promise.all(rows.map((row: { branchId: number | null }) => visible(ctx, row.branchId)));
  return rows.filter((_: unknown, index: number) => allowed[index]);
}
const createInput = z.object({ branchId: id.optional(), expenseDate: date, category: z.string().trim().min(1).max(120), description: z.string().trim().min(1).max(5000), amount: z.number().positive().finite().max(999999999999.99).refine(n => Math.abs(n * 100 - Math.round(n * 100)) < 0.00001), vendor: z.string().max(180).nullable(), receiptBase64: z.string().max(Math.ceil(MAX_RECEIPT / 3) * 4).optional(), receiptName: name.optional(), receiptMimeType: mime.optional(), receiptDriveFileId: z.string().optional(), receiptUploadId: z.string().optional(), receiptSize: z.number().optional() }).strict();

export const expensesRouter = router({
  list: protectedProcedure.input(z.object({ date, branchId: id.optional() })).query(({ ctx, input }) => listRows(ctx, input.date, input.date, input.branchId)),
  exportRange: protectedProcedure.input(z.object({ startDate: date, endDate: date, branchId: id.optional() }).refine(v => v.startDate <= v.endDate && (Date.parse(v.endDate) - Date.parse(v.startDate)) / 86400000 <= 365, "Invalid date range")).query(({ ctx, input }) => listRows(ctx, input.startDate, input.endDate, input.branchId)),
  receiptStorageInfo: protectedProcedure.query(async ({ ctx }) => { await requirePermission(ctx, "expenses"); storage(ctx.env); return { mode: "supabase_storage" as const, chunkBytes: CHUNK_BYTES }; }),
  create: protectedProcedure.input(createInput).mutation(async ({ ctx, input }) => {
    await authorize(ctx, input.branchId ?? null);
    if (input.receiptDriveFileId !== undefined || input.receiptUploadId !== undefined || input.receiptSize !== undefined) unsupported();
    const hasReceipt = input.receiptBase64 !== undefined || input.receiptName !== undefined || input.receiptMimeType !== undefined;
    let receiptKey: string | null = null;
    let config: ReturnType<typeof storage> | undefined;
    if (hasReceipt) {
      if (input.receiptBase64 === undefined || input.receiptName === undefined || input.receiptMimeType === undefined) throw new TRPCError({ code: "BAD_REQUEST", message: "Incomplete receipt" });
      const bytes = bytesForReceipt(input.receiptBase64, input.receiptMimeType);
      config = storage(ctx.env);
      receiptKey = `receipts/${crypto.randomUUID()}`;
      const response = await fetch(`${config.base}/${objectPath(config.bucket, receiptKey)}`, { method: "POST", headers: { ...headers(config.key), "Content-Type": input.receiptMimeType, "x-upsert": "false" }, body: bytes as BodyInit });
      if (!response.ok) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Receipt upload failed" });
    }
    try {
      const [result] = await ctx.db.insert(expenses).values({ branchId: input.branchId ?? null, expenseDate: input.expenseDate, category: input.category, description: input.description, amount: input.amount.toFixed(2), vendor: input.vendor, receiptKey, receiptName: hasReceipt ? input.receiptName : null, createdBy: ctx.user.email || ctx.user.name || String(ctx.user.id) }).returning();
      return { id: result.id };
    } catch (error) {
      if (config && receiptKey) { try { await fetch(`${config.base}/${objectPath(config.bucket, receiptKey)}`, { method: "DELETE", headers: headers(config.key) }); } catch { /* best-effort orphan cleanup */ } }
      throw error;
    }
  }),
  receiptUrl: protectedProcedure.input(z.object({ id })).query(async ({ ctx, input }) => {
    await requirePermission(ctx, "expenses");
    const [row] = await ctx.db.select({ branchId: expenses.branchId, receiptKey: expenses.receiptKey }).from(expenses).where(eq(expenses.id, input.id)).limit(1);
    if (!row) throw new TRPCError({ code: "NOT_FOUND" });
    if (row.branchId === null) { if (ctx.access?.authorized !== true || ctx.access.branchIds !== null) throw new TRPCError({ code: "FORBIDDEN" }); }
    else await requireBranch(ctx, row.branchId);
    if (!row.receiptKey) return { unavailable: true, url: undefined, drive: undefined };
    if (!/^receipts\/[0-9a-f-]{36}$/i.test(row.receiptKey)) return { unavailable: true, url: undefined, drive: undefined };
    const config = storage(ctx.env);
    const response = await fetch(`${config.base}/sign/${objectPath(config.bucket, row.receiptKey)}`, { method: "POST", headers: { ...headers(config.key), "Content-Type": "application/json" }, body: JSON.stringify({ expiresIn: 60 }) });
    if (!response.ok) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Receipt unavailable" });
    const result = await response.json() as { signedURL?: unknown };
    if (typeof result.signedURL !== "string" || !result.signedURL.startsWith("/object/sign/")) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Invalid receipt URL" });
    return { url: `${new URL(config.base).origin}/storage/v1${result.signedURL}`, unavailable: false, drive: undefined };
  }),
  receiptUploadStart: protectedProcedure.input(z.object({ name, mimeType: mime, size: z.number().int().positive().max(MAX_RECEIPT), branchId: id.optional() })).mutation(async ({ ctx }) => { await requirePermission(ctx, "expenses"); return unsupported(); }),
  receiptUploadChunk: protectedProcedure.input(z.object({ uploadId: z.string(), offset: z.number().int().nonnegative(), dataBase64: z.string().max(Math.ceil(CHUNK_BYTES / 3) * 4) })).mutation(async ({ ctx }) => { await requirePermission(ctx, "expenses"); return unsupported(); }),
  receiptUploadStatus: protectedProcedure.input(z.object({ uploadId: z.string() })).query(async ({ ctx }) => { await requirePermission(ctx, "expenses"); return unsupported(); }),
  receiptDownloadChunk: protectedProcedure.input(z.object({ id, offset: z.number().int().nonnegative() })).query(async ({ ctx }) => { await requirePermission(ctx, "expenses"); return unsupported(); }),
});
