import { TRPCError } from "@trpc/server";
import { and, asc, desc, eq, gte, lt, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { inventoryItems, stockCounts } from "../drizzle/schema";
import { fresh } from "./db";
import { router, protectedProcedure, requirePermission, requireBranch } from "./_core/trpc";

const id = z.number().int().positive();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v => { const d = new Date(`${v}T00:00:00Z`); return !Number.isNaN(d.valueOf()) && d.toISOString().slice(0, 10) === v; }, "Invalid date");
const amount = z.number().int().nonnegative().max(99999999999);
const version = z.object({ id, openingStock: z.string(), stockIn: z.string(), stockOut: z.string(), quantity: z.string(), note: z.string().nullable() });
const previousVersion = z.object({ id, countDate: date, quantity: z.string() });
const itemDetails = { name: z.string().trim().min(1).max(160), description: z.string().trim().max(1000).optional(), unit: z.string().trim().min(1).max(40) };
type StockRow = { id: number; itemId: number; countDate: string; openingStock: string; stockIn: string; stockOut: string; quantity: string; note: string | null };
const conflict = () => new TRPCError({ code: "CONFLICT", message: "Data stok telah berubah. Muat ulang sebelum menyimpan." });
const prior = (row: StockRow | undefined) => row ? { id: row.id, countDate: row.countDate, quantity: row.quantity } : null;
const numericEqual = (a: string, b: string) => Number(a) === Number(b);
const samePrevious = (a: ReturnType<typeof prior>, b: z.infer<typeof previousVersion> | null) => a === null ? b === null : b !== null && a.id === b.id && a.countDate === b.countDate && numericEqual(a.quantity, b.quantity);
const sameCurrent = (a: typeof stockCounts.$inferSelect | undefined, b: z.infer<typeof version> | null) => !a ? b === null : b !== null && a.id === b.id && numericEqual(a.openingStock, b.openingStock) && numericEqual(a.stockIn, b.stockIn) && numericEqual(a.stockOut, b.stockOut) && numericEqual(a.quantity, b.quantity) && a.note === b.note;

export const inventoryRouter = router({
  list: protectedProcedure.input(z.object({ branchId: id, date })).query(async ({ ctx, input }) => {
    await requirePermission(ctx, "inventory"); await requireBranch(ctx, input.branchId);
    const items = await ctx.db.select().from(inventoryItems).where(and(eq(inventoryItems.active, true), fresh)).orderBy(asc(inventoryItems.name));
    // Only the row for `date` and the latest earlier row per item are used, so
    // fetch at most two rows per item instead of the branch's whole history.
    const ranked = await ctx.db.execute(sql`
      select id, "itemId", "countDate", "openingStock", "stockIn", "stockOut", quantity, note
      from (
        select id, "itemId", "countDate", "openingStock", "stockIn", "stockOut", quantity, note,
               row_number() over (partition by "itemId" order by "countDate" desc) as rn
        from stock_counts
        where "branchId" = ${input.branchId} and "countDate" <= ${input.date} and now() is not null
      ) ranked
      where rn <= 2
    `);
    const rows = (ranked as unknown as { rows: StockRow[] }).rows ?? (ranked as unknown as StockRow[]);
    const current = new Map<number, StockRow>(); const previous = new Map<number, StockRow>();
    for (const row of rows) { if (row.countDate === input.date) current.set(row.itemId, row); else if (!previous.has(row.itemId)) previous.set(row.itemId, row); }
    return { inventoryWriteCapabilitiesVersion: 3 as const, items, counts: items.map(item => { const row = current.get(item.id); const old = previous.get(item.id); return { itemId: item.id, itemName: item.name, description: item.description, unit: item.unit, id: row?.id ?? null, openingStock: row?.openingStock ?? old?.quantity ?? "0", stockIn: row?.stockIn ?? "0", stockOut: row?.stockOut ?? "0", quantity: row?.quantity ?? null, note: row?.note ?? null, persistedOpeningStock: row?.openingStock ?? null, persistedStockIn: row?.stockIn ?? null, persistedStockOut: row?.stockOut ?? null, openingDate: old?.countDate ?? null, previousVersion: prior(old) }; }) };
  }),
  addItem: protectedProcedure.input(z.object(itemDetails)).mutation(async ({ ctx, input }) => {
    await requirePermission(ctx, "inventory");
    if (ctx.access?.branchIds !== null) throw new TRPCError({ code: "FORBIDDEN" });
    const [item] = await ctx.db.insert(inventoryItems).values({ ...input, description: input.description || null }).returning(); return item;
  }),
  updateItem: protectedProcedure.input(z.object({ itemId: id, ...itemDetails })).mutation(async ({ ctx, input }) => {
    await requirePermission(ctx, "inventory");
    if (ctx.access?.branchIds !== null) throw new TRPCError({ code: "FORBIDDEN" });
    const [item] = await ctx.db.update(inventoryItems).set({ name: input.name, description: input.description || null, unit: input.unit }).where(and(eq(inventoryItems.id, input.itemId), eq(inventoryItems.active, true))).returning();
    if (!item) throw new TRPCError({ code: "NOT_FOUND" }); return item;
  }),
  removeItem: protectedProcedure.input(z.object({ itemId: id })).mutation(async ({ ctx, input }) => {
    await requirePermission(ctx, "inventory");
    if (ctx.access?.branchIds !== null) throw new TRPCError({ code: "FORBIDDEN" });
    const [item] = await ctx.db.update(inventoryItems).set({ active: false }).where(and(eq(inventoryItems.id, input.itemId), eq(inventoryItems.active, true))).returning();
    if (!item) throw new TRPCError({ code: "NOT_FOUND" }); return item;
  }),
  saveCount: protectedProcedure.input(z.object({ branchId: id, itemId: id, countDate: date, openingStock: amount, stockIn: amount, quantity: amount, note: z.string().max(1000), expected: version.nullable(), expectedPrevious: previousVersion.nullable() })).mutation(async ({ ctx, input }) => {
    await requirePermission(ctx, "inventory"); await requireBranch(ctx, input.branchId);
    return ctx.db.transaction(async tx => {
      // All dates for a branch/item share a lock: inserting an intervening prior
      // count must not race the optimistic previous-version check.
      await tx.execute(sql`select pg_advisory_xact_lock(${input.branchId}::int, ${input.itemId}::int)`);
      const [item] = await tx.select().from(inventoryItems).where(and(eq(inventoryItems.id, input.itemId), eq(inventoryItems.active, true))).for("update");
      if (!item) throw new TRPCError({ code: "NOT_FOUND" });
      const [current] = await tx.select().from(stockCounts).where(and(eq(stockCounts.branchId, input.branchId), eq(stockCounts.itemId, input.itemId), eq(stockCounts.countDate, input.countDate)));
      const [old] = await tx.select().from(stockCounts).where(and(eq(stockCounts.branchId, input.branchId), eq(stockCounts.itemId, input.itemId), lt(stockCounts.countDate, input.countDate))).orderBy(desc(stockCounts.countDate)).limit(1);
      if (!sameCurrent(current, input.expected) || !samePrevious(prior(old), input.expectedPrevious)) throw conflict();
      const values = { openingStock: String(input.openingStock), stockIn: String(input.stockIn), stockOut: String(input.openingStock + input.stockIn - input.quantity), quantity: String(input.quantity), note: input.note || null };
      if (current) { const [saved] = await tx.update(stockCounts).set(values).where(eq(stockCounts.id, current.id)).returning(); return saved; }
      const [saved] = await tx.insert(stockCounts).values({ ...values, branchId: input.branchId, itemId: input.itemId, countDate: input.countDate, createdBy: ctx.user.email || String(ctx.user.id) }).returning(); return saved;
    });
  }),
  exportRange: protectedProcedure.input(z.object({ branchId: id, startDate: date, endDate: date }).refine(v => { const span = Date.parse(`${v.endDate}T00:00:00Z`) - Date.parse(`${v.startDate}T00:00:00Z`); return span >= 0 && span < 366 * 86400000; }, "Invalid date range" )).query(async ({ ctx, input }) => {
    await requirePermission(ctx, "inventory"); await requireBranch(ctx, input.branchId);
    return ctx.db.select({ itemId: stockCounts.itemId, itemName: inventoryItems.name, unit: inventoryItems.unit, countDate: stockCounts.countDate, openingStock: stockCounts.openingStock, stockIn: stockCounts.stockIn, quantity: stockCounts.quantity, stockOut: stockCounts.stockOut }).from(stockCounts).innerJoin(inventoryItems, eq(stockCounts.itemId, inventoryItems.id)).where(and(eq(stockCounts.branchId, input.branchId), gte(stockCounts.countDate, input.startDate), lte(stockCounts.countDate, input.endDate), fresh)).orderBy(asc(stockCounts.countDate), asc(inventoryItems.name));
  }),
});
