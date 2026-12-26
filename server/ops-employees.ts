import { TRPCError } from "@trpc/server";
import { and, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { branches, employeeBranches, employees, localCredentials, localSessions, users } from "../drizzle/schema";
import { permissions } from "./_core/context";
import { hashPassword } from "./_core/password";
import { protectedProcedure, router } from "./_core/trpc";
import { fresh } from "./db";

const id = z.number().int().positive();
const email = z.string().trim().email().max(320).transform(v => v.toLowerCase());
const role = z.enum(["manager", "shift_lead", "barista"]);
const grants = z.array(z.enum(permissions));
const password = z.string().min(8).max(128);
const avatar = z.string().max(380_000).refine(v => /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(v), "Format foto tidak didukung").nullable();
const admin = (ctx: { user: { role: string }; access: { authorized: boolean } }) => {
  if (!ctx.access.authorized || ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN" });
};
const fields = { name: z.string().trim().min(1).max(160), email, phone: z.string().max(50).nullable().optional(), role, permissions: grants, branchIds: z.array(id), allBranches: z.boolean(), avatarUrl: avatar.optional() };
const scopeValid = (all: boolean, ids: number[]) => { if (!all && !ids.length) throw new TRPCError({ code: "BAD_REQUEST", message: "Select at least one branch" }); };

// Drizzle wraps the PostgreSQL error in a cause; only translate known email indexes.
function emailConflict(error: unknown): never {
  let current: unknown = error;
  const seen = new Set<unknown>();
  while (current && typeof current === "object" && !seen.has(current)) {
    seen.add(current);
    const e = current as { code?: unknown; constraint?: unknown; cause?: unknown };
    if (e.code === "23505" && (e.constraint === "users_email_lower_unique" || e.constraint === "employees_email_unique")) {
      throw new TRPCError({ code: "CONFLICT", message: "Email already in use", cause: error });
    }
    current = e.cause;
  }
  throw error;
}

export const employeesRouter = router({
  list: protectedProcedure.query(async ({ ctx }) => {
    admin(ctx);
    const rows = await ctx.db.select({ employee: employees, branchName: branches.name }).from(employees).leftJoin(branches, eq(employees.branchId, branches.id)).where(and(isNull(employees.deletedAt), fresh));
    const links = await ctx.db.select().from(employeeBranches).where(fresh);
    return rows.map(({ employee, branchName }) => ({ ...employee, branchName, branchIds: [...new Set([...links.filter(l => l.employeeId === employee.id).map(l => l.branchId), ...(employee.branchId ? [employee.branchId] : [])])] }));
  }),
  create: protectedProcedure.input(z.object({ ...fields, password }).strict()).mutation(async ({ ctx, input }) => {
    admin(ctx); scopeValid(input.allBranches, input.branchIds);
    return ctx.db.transaction(async tx => {
      const existing = await tx.select({ id: users.id }).from(users).where(sql`lower(${users.email}) = ${input.email}`).limit(1);
      if (existing.length) throw new TRPCError({ code: "CONFLICT", message: "Email already in use" });
      const [employee] = await tx.insert(employees).values({ name: input.name, email: input.email, phone: input.phone ?? null, role: input.role, permissions: JSON.stringify(input.permissions), allBranches: input.allBranches, branchId: input.allBranches ? null : input.branchIds[0], avatarUrl: input.avatarUrl ?? null }).returning();
      if (!input.allBranches) await tx.insert(employeeBranches).values([...new Set(input.branchIds)].map(branchId => ({ employeeId: employee.id, branchId })));
      const [user] = await tx.insert(users).values({ openId: randomUUID(), email: input.email, name: input.name, role: "user", loginMethod: "local" }).returning();
      await tx.insert(localCredentials).values({ userId: user.id, passwordHash: hashPassword(input.password) });
      return employee;
    }).catch(emailConflict);
  }),
  update: protectedProcedure.input(z.object(fields).partial().extend({ id, newPassword: password.optional(), active: z.boolean().optional() }).strict()).mutation(async ({ ctx, input }) => {
    admin(ctx);
    return ctx.db.transaction(async tx => {
      const [employee] = await tx.select().from(employees).where(and(eq(employees.id, input.id), isNull(employees.deletedAt))).for("update");
      if (!employee) throw new TRPCError({ code: "NOT_FOUND" });
      const photoOnly = Object.keys(input).every(key => key === "id" || key === "avatarUrl");
      if (photoOnly) {
        const [photo] = await tx.update(employees).set({ avatarUrl: input.avatarUrl }).where(eq(employees.id, employee.id)).returning();
        return photo;
      }
      const linked = await tx.select().from(users).where(sql`lower(${users.email}) = ${employee.email.toLowerCase()}`).for("update");
      if (linked.length > 1) throw new TRPCError({ code: "FORBIDDEN", message: "Account identity is ambiguous" });
      // Employees imported from the legacy app have no account row yet; adopt them on first edit.
      let user = linked[0];
      if (user && (user.role !== "user" || user.id === ctx.user.id)) throw new TRPCError({ code: "FORBIDDEN", message: "Account identity is ambiguous or protected" });
      if (!user) [user] = await tx.insert(users).values({ openId: randomUUID(), email: employee.email.toLowerCase(), name: input.name ?? employee.name, role: "user", loginMethod: "local" }).returning();
      if (input.email && input.email !== employee.email.toLowerCase()) {
        const conflicts = await tx.select({ id: users.id }).from(users).where(sql`lower(${users.email}) = ${input.email}`).limit(1);
        if (conflicts.length) throw new TRPCError({ code: "CONFLICT" });
      }
      const links = await tx.select().from(employeeBranches).where(eq(employeeBranches.employeeId, employee.id));
      const ids = input.branchIds ?? [...new Set([...links.map(l => l.branchId), ...(employee.branchId ? [employee.branchId] : [])])];
      const all = input.allBranches ?? employee.allBranches;
      scopeValid(all, ids);
      const [updated] = await tx.update(employees).set({ name: input.name, email: input.email, phone: input.phone, role: input.role, active: input.active, permissions: input.permissions && JSON.stringify(input.permissions), allBranches: all, branchId: all ? null : ids[0], avatarUrl: input.avatarUrl }).where(eq(employees.id, employee.id)).returning();
      if (input.branchIds !== undefined || input.allBranches !== undefined) {
        await tx.delete(employeeBranches).where(eq(employeeBranches.employeeId, employee.id));
        if (!all) await tx.insert(employeeBranches).values([...new Set(ids)].map(branchId => ({ employeeId: employee.id, branchId })));
      }
      if (input.name !== undefined || input.email !== undefined) await tx.update(users).set({ name: input.name, email: input.email }).where(eq(users.id, user.id));
      if (input.newPassword) await tx.insert(localCredentials).values({ userId: user.id, passwordHash: hashPassword(input.newPassword) }).onConflictDoUpdate({ target: localCredentials.userId, set: { passwordHash: hashPassword(input.newPassword) } });
      if (input.newPassword || input.email !== undefined || input.active === false) await tx.delete(localSessions).where(eq(localSessions.userId, user.id));
      return updated;
    }).catch(emailConflict);
  }),
  delete: protectedProcedure.input(z.object({ id }).strict()).mutation(async ({ ctx, input }) => {
    admin(ctx);
    return ctx.db.transaction(async tx => {
      const [employee] = await tx.select().from(employees).where(and(eq(employees.id, input.id), isNull(employees.deletedAt))).for("update");
      if (!employee) throw new TRPCError({ code: "NOT_FOUND" });
      const linked = await tx.select().from(users).where(sql`lower(${users.email}) = ${employee.email.toLowerCase()}`).for("update");
      if (linked.length > 1 || (linked[0] && (linked[0].role !== "user" || linked[0].id === ctx.user.id))) throw new TRPCError({ code: "FORBIDDEN" });
      if (linked[0]) {
        await tx.delete(localSessions).where(eq(localSessions.userId, linked[0].id));
        await tx.delete(localCredentials).where(eq(localCredentials.userId, linked[0].id));
      }
      await tx.update(employees).set({ active: false, deletedAt: new Date() }).where(eq(employees.id, employee.id));
      return { success: true };
    });
  }),
});

export const accountRouter = router({
  updateOwnName: protectedProcedure.input(z.object({ name: z.string().trim().min(2).max(160) }).strict()).mutation(async ({ ctx, input }) => {
    if (!ctx.access.authorized) throw new TRPCError({ code: "FORBIDDEN" });
    await ctx.db.transaction(async tx => {
      await tx.update(users).set({ name: input.name }).where(eq(users.id, ctx.user.id));
      if (ctx.access.employeeId !== null) await tx.update(employees).set({ name: input.name }).where(eq(employees.id, ctx.access.employeeId));
    });
    return { success: true };
  }),
  updateOwnAvatar: protectedProcedure.input(z.object({ avatarUrl: avatar }).strict()).mutation(async ({ ctx, input }) => {
    if (!ctx.access.authorized) throw new TRPCError({ code: "FORBIDDEN" });
    let employeeId = ctx.access.employeeId;
    if (employeeId === null) {
      const email = ctx.user.email?.trim().toLowerCase();
      const matches = email ? await ctx.db.select({ id: employees.id }).from(employees).where(and(sql`lower(${employees.email}) = ${email}`, isNull(employees.deletedAt))).limit(2) : [];
      if (matches.length !== 1) throw new TRPCError({ code: "NOT_FOUND", message: "Profil karyawan tidak ditemukan untuk akun ini" });
      employeeId = matches[0].id;
    }
    const [updated] = await ctx.db.update(employees).set({ avatarUrl: input.avatarUrl }).where(eq(employees.id, employeeId)).returning({ id: employees.id });
    if (!updated) throw new TRPCError({ code: "NOT_FOUND" });
    return { success: true, avatarUrl: input.avatarUrl };
  }),
});
