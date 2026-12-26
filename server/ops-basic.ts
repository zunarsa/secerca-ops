import { TRPCError } from "@trpc/server";
import { and, asc, desc, eq, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { z } from "zod";
import { activity, attendance, branches, dailyTransactions, employees, expenses, stockCounts } from "../drizzle/schema";
import { router, protectedProcedure, requirePermission, requireBranch } from "./_core/trpc";
import { fresh } from "./db";

const id = z.number().int().positive();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}, "Invalid date");
const range = z.object({ startDate: date, endDate: date, branchId: id.optional() }).refine(v => v.startDate <= v.endDate, { message: "Invalid date range" });
const day = z.object({ date, branchId: id.optional() });
const money = z.number().finite().nonnegative().max(999999999999.99).refine(n => Math.abs(n * 100 - Math.round(n * 100)) < 0.00001, "At most two decimal places");
const forbidden = (): never => { throw new TRPCError({ code: "FORBIDDEN" }); };
const notFound = () => { throw new TRPCError({ code: "NOT_FOUND" }); };

// branchIds === null denotes unrestricted access; an empty array permits none.
function scope(ctx: any, column: any, branchId?: number, includeGeneral = false) {
  if (branchId !== undefined) {
    requireBranch(ctx, branchId);
    return eq(column, branchId);
  }
  if (!ctx.access || !ctx.access.authorized) forbidden();
  const ids: number[] | null = ctx.access.branchIds;
  if (ids === null) return includeGeneral ? undefined : sql`${column} is not null`;
  if (!Array.isArray(ids) || ids.length === 0) return sql`false`;
  return inArray(column, ids);
}
function todayJakarta() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
function actor(ctx: any) { return ctx.user.email || ctx.user.name || String(ctx.user.id); }

export const branchesRouter = router({
  list: protectedProcedure.query(async ({ ctx }) => {
    const filter = scope(ctx, branches.id);
    return ctx.db.select().from(branches).where(and(eq(branches.active, true), filter, fresh)).orderBy(asc(branches.name));
  }),
  create: protectedProcedure.input(z.object({ name: z.string().trim().min(1).max(160), address: z.string().trim().nullable().optional() })).mutation(async ({ ctx, input }) => {
    requirePermission(ctx, "branches");
    if (ctx.access.branchIds !== null) forbidden();
    const [row] = await ctx.db.insert(branches).values({ name: input.name, address: input.address || null }).returning();
    return row;
  }),
});

export const attendanceRouter = router({
  list: protectedProcedure.input(day).query(async ({ ctx, input }) => {
    requirePermission(ctx, "attendance");
    return ctx.db.select({ id: attendance.id, employeeId: attendance.employeeId, branchId: attendance.branchId, attendanceDate: attendance.attendanceDate, checkIn: attendance.checkIn, checkOut: attendance.checkOut, note: attendance.note, employeeName: employees.name, branchName: branches.name }).from(attendance).innerJoin(employees, eq(attendance.employeeId, employees.id)).innerJoin(branches, eq(attendance.branchId, branches.id)).where(and(eq(attendance.attendanceDate, input.date), scope(ctx, attendance.branchId, input.branchId), fresh)).orderBy(asc(attendance.checkIn));
  }),
  exportRange: protectedProcedure.input(range).query(async ({ ctx, input }) => {
    requirePermission(ctx, "attendance");
    return ctx.db.select({ id: attendance.id, employeeId: attendance.employeeId, branchId: attendance.branchId, attendanceDate: attendance.attendanceDate, checkIn: attendance.checkIn, checkOut: attendance.checkOut, note: attendance.note, employeeName: employees.name, branchName: branches.name }).from(attendance).innerJoin(employees, eq(attendance.employeeId, employees.id)).innerJoin(branches, eq(attendance.branchId, branches.id)).where(and(gte(attendance.attendanceDate, input.startDate), lte(attendance.attendanceDate, input.endDate), scope(ctx, attendance.branchId, input.branchId), fresh)).orderBy(asc(attendance.attendanceDate), asc(attendance.checkIn));
  }),
  checkIn: protectedProcedure.input(z.object({ branchId: id })).mutation(async ({ ctx, input }) => {
    requirePermission(ctx, "attendance");
    requireBranch(ctx, input.branchId);
    const employeeId = ctx.access.employeeId;
    if (!employeeId) return forbidden();
    const [row] = await ctx.db.insert(attendance).values({ branchId: input.branchId, employeeId, attendanceDate: todayJakarta() }).onConflictDoNothing().returning();
    if (!row) throw new TRPCError({ code: "CONFLICT", message: "Already checked in today" });
    return row;
  }),
  checkOut: protectedProcedure.input(z.object({ attendanceId: id })).mutation(async ({ ctx, input }) => {
    requirePermission(ctx, "attendance");
    const employeeId = ctx.access.employeeId;
    if (!employeeId) return forbidden();
    // Include ownership and branch scope in the write itself to prevent IDOR and races.
    const [row] = await ctx.db.update(attendance).set({ checkOut: new Date() }).where(and(eq(attendance.id, input.attendanceId), eq(attendance.employeeId, employeeId), isNull(attendance.checkOut), scope(ctx, attendance.branchId))).returning();
    if (!row) notFound();
    return row;
  }),
});

const transactionSelect = { version: dailyTransactions.version, id: dailyTransactions.id, branchId: dailyTransactions.branchId, transactionDate: dailyTransactions.transactionDate, cash: dailyTransactions.cash, qris: dailyTransactions.qris, ovo: dailyTransactions.ovo, shopeePay: dailyTransactions.shopeePay, gopay: dailyTransactions.gopay, orderCount: dailyTransactions.orderCount, note: dailyTransactions.note, branchName: branches.name };
export const transactionsRouter = router({
  list: protectedProcedure.input(day).query(async ({ ctx, input }) => {
    requirePermission(ctx, "transactions");
    return ctx.db.select(transactionSelect).from(dailyTransactions).innerJoin(branches, eq(dailyTransactions.branchId, branches.id)).where(and(eq(dailyTransactions.transactionDate, input.date), scope(ctx, dailyTransactions.branchId, input.branchId), fresh)).orderBy(asc(branches.name));
  }),
  exportRange: protectedProcedure.input(range).query(async ({ ctx, input }) => {
    requirePermission(ctx, "transactions");
    return ctx.db.select(transactionSelect).from(dailyTransactions).innerJoin(branches, eq(dailyTransactions.branchId, branches.id)).where(and(gte(dailyTransactions.transactionDate, input.startDate), lte(dailyTransactions.transactionDate, input.endDate), scope(ctx, dailyTransactions.branchId, input.branchId), fresh)).orderBy(asc(dailyTransactions.transactionDate), asc(branches.name));
  }),
  save: protectedProcedure.input(z.object({ branchId: id, date, cash: money, qris: money, ovo: money, shopeePay: money, gopay: money, orderCount: z.number().int().min(0).max(2147483647), note: z.string().nullable().optional(), expectedVersion: z.number().int().positive().max(2147483646).nullable() })).mutation(async ({ ctx, input }) => {
    requirePermission(ctx, "transactions");
    requireBranch(ctx, input.branchId);
    const values = { cash: input.cash.toFixed(2), qris: input.qris.toFixed(2), ovo: input.ovo.toFixed(2), shopeePay: input.shopeePay.toFixed(2), gopay: input.gopay.toFixed(2), orderCount: input.orderCount, note: input.note || null, createdBy: actor(ctx) };
    const [row] = input.expectedVersion === null
      ? await ctx.db.insert(dailyTransactions).values({ branchId: input.branchId, transactionDate: input.date, ...values }).onConflictDoNothing({ target: [dailyTransactions.branchId, dailyTransactions.transactionDate] }).returning()
      : await ctx.db.update(dailyTransactions).set({ ...values, version: sql`${dailyTransactions.version} + 1` }).where(and(eq(dailyTransactions.branchId, input.branchId), eq(dailyTransactions.transactionDate, input.date), eq(dailyTransactions.version, input.expectedVersion))).returning();
    if (!row) throw new TRPCError({ code: "CONFLICT", message: "Data transaksi telah berubah. Muat versi terbaru sebelum menyimpan." });
    return row;
  }),
});

export const dashboardRouter = router({
  summary: protectedProcedure.input(range).query(async ({ ctx, input }) => {
    requirePermission(ctx, "dashboard");
    const branchScope = (column: any, general = false) => scope(ctx, column, input.branchId, general);
    const [transactions, expenseRows, attendanceRows, stockRows, branchRows, activityRows] = await Promise.all([
      ctx.db.select().from(dailyTransactions).where(and(gte(dailyTransactions.transactionDate, input.startDate), lte(dailyTransactions.transactionDate, input.endDate), branchScope(dailyTransactions.branchId), fresh)),
      ctx.db.select().from(expenses).where(and(gte(expenses.expenseDate, input.startDate), lte(expenses.expenseDate, input.endDate), branchScope(expenses.branchId, true), fresh)),
      ctx.db.select({ id: attendance.id }).from(attendance).where(and(gte(attendance.attendanceDate, input.startDate), lte(attendance.attendanceDate, input.endDate), branchScope(attendance.branchId), fresh)),
      ctx.db.select({ itemId: stockCounts.itemId }).from(stockCounts).where(and(gte(stockCounts.countDate, input.startDate), lte(stockCounts.countDate, input.endDate), branchScope(stockCounts.branchId), fresh)),
      ctx.db.select({ id: branches.id }).from(branches).where(and(eq(branches.active, true), branchScope(branches.id), fresh)),
      ctx.db.select().from(activity).where(and(gte(activity.createdAt, new Date(`${input.startDate}T00:00:00+07:00`)), lte(activity.createdAt, new Date(`${input.endDate}T23:59:59.999+07:00`)), branchScope(activity.branchId, true), fresh)).orderBy(desc(activity.createdAt)),
    ]);
    const totals = { cash: 0, qris: 0, ovo: 0, shopeePay: 0, gopay: 0, total: 0, expenses: 0 };
    for (const row of transactions) for (const key of ["cash", "qris", "ovo", "shopeePay", "gopay"] as const) totals[key] += Number(row[key]);
    totals.total = totals.cash + totals.qris + totals.ovo + totals.shopeePay + totals.gopay;
    totals.expenses = expenseRows.reduce((sum: number, row: typeof expenses.$inferSelect) => sum + Number(row.amount), 0);
    return { totals, attendanceCount: attendanceRows.length, stockItemCount: new Set(stockRows.map((row: { itemId: number }) => row.itemId)).size, branchCount: branchRows.length, activityCount: activityRows.length, recentActivity: activityRows.slice(0, 10) };
  }),
});
