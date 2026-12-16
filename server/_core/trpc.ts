import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import type { Context } from "./context";

const t = initTRPC.context<Context>().create({ transformer: superjson });

export function requirePermission(ctx: Pick<Context, "access">, permission: string): void {
  if (ctx.access?.authorized !== true || !Array.isArray(ctx.access.permissions) || !ctx.access.permissions.includes(permission)) throw new TRPCError({ code: "FORBIDDEN" });
}
export function requireBranch(ctx: Pick<Context, "access">, branchId: number): void {
  const access = ctx.access;
  if (access?.authorized !== true || !Number.isSafeInteger(branchId) || branchId <= 0 || (access.branchIds !== null && (!Array.isArray(access.branchIds) || !access.branchIds.includes(branchId)))) throw new TRPCError({ code: "FORBIDDEN" });
}

export const router = t.router;
export const publicProcedure = t.procedure;
export const protectedProcedure = t.procedure.use(({ ctx, next }) => {
  if (!ctx.user) throw new TRPCError({ code: "UNAUTHORIZED", message: "Please login (10001)" });
  return next({ ctx: { ...ctx, user: ctx.user } });
});
