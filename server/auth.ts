import { createHash, randomBytes } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { and, eq, ne, sql } from "drizzle-orm";
import { router, publicProcedure, protectedProcedure } from "./_core/trpc";
import { getDb } from "./db";
import { users, localCredentials, localSessions } from "../drizzle/schema";
import { appendCookie, getSessionCookieOptions, readCookie } from "./_core/cookies";
import { hashPassword, verifyPassword, hashSessionToken } from "./_core/password";
import { LOCAL_SESSION_COOKIE_NAME } from "../shared/const";

const SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const passwordSchema = z.string().min(8).max(128);
// A fixed, valid scrypt hash keeps unknown-account verification comparable without
// calling randomBytes during Workers module initialization.
const dummyHash = "$scrypt$16384$8$1$00000000000000000000000000000000$00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000";

export const authRouter = router({
  me: publicProcedure.query(({ ctx }) => ctx.user),
  localLogin: publicProcedure.input(z.object({ email: z.string().email().max(320), password: z.string().min(1).max(128) })).mutation(async ({ ctx, input }) => {
    const db = getDb();
    const email = input.email.trim().toLowerCase();
    const key = createHash("sha256").update(`login:${email}`).digest("hex");
    const ipKey = createHash("sha256").update(`ip:${ctx.ipAddress}`).digest("hex");
    const token = randomBytes(32).toString("hex");
    const result = await db.transaction(async tx => {
      // Lock keys in a stable order, including nonexistent accounts, before checking limits.
      for (const k of [key, ipKey].sort()) await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${k}, 0))`);
      const attempts = await tx.execute(sql`select "attemptKey", failures, "windowStartedAt", "lockedUntil" from local_login_attempts where "attemptKey" in (${key}, ${ipKey})`);
      if (attempts.rows.some(row => row.lockedUntil && new Date(row.lockedUntil as string).getTime() > Date.now())) return "limited";
      const matches = await tx.select({ user: users, passwordHash: localCredentials.passwordHash }).from(users).innerJoin(localCredentials, eq(users.id, localCredentials.userId))
        .where(sql`lower(${users.email}) = ${email}`).limit(2).for("update");
      const match = matches.length === 1 ? matches[0] : undefined;
      if (!verifyPassword(input.password, match?.passwordHash ?? dummyHash) || !match) {
        for (const [k, limit] of [[key, 5], [ipKey, 30]] as const) await tx.execute(sql`
          insert into local_login_attempts ("attemptKey", failures, "windowStartedAt", "lockedUntil", "updatedAt") values (${k}, 1, now(), null, now())
          on conflict ("attemptKey") do update set
            failures = case when local_login_attempts."windowStartedAt" <= now() - interval '15 minutes' then 1 else local_login_attempts.failures + 1 end,
            "windowStartedAt" = case when local_login_attempts."windowStartedAt" <= now() - interval '15 minutes' then now() else local_login_attempts."windowStartedAt" end,
            "lockedUntil" = case when local_login_attempts."windowStartedAt" > now() - interval '15 minutes' and local_login_attempts.failures + 1 >= ${limit} then now() + interval '15 minutes' else null end,
            "updatedAt" = now()`);
        return "invalid";
      }
      await tx.execute(sql`delete from local_login_attempts where "attemptKey" = ${key}`);
      await tx.insert(localSessions).values({ tokenHash: hashSessionToken(token), userId: match.user.id, expiresAt: new Date(Date.now() + SESSION_MAX_AGE_MS) });
      return "ok";
    });
    if (result === "limited") throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Terlalu banyak percobaan. Coba lagi nanti." });
    if (result === "invalid") throw new TRPCError({ code: "UNAUTHORIZED", message: "Email atau kata sandi tidak valid." });
    appendCookie(ctx.resHeaders, LOCAL_SESSION_COOKIE_NAME, token, { ...getSessionCookieOptions(ctx.req), maxAge: SESSION_MAX_AGE_MS });
    return { success: true };
  }),
  logout: publicProcedure.mutation(async ({ ctx }) => {
    const token = readCookie(ctx.req, LOCAL_SESSION_COOKIE_NAME);
    if (token && /^[a-f0-9]{64}$/.test(token)) await getDb().delete(localSessions).where(eq(localSessions.tokenHash, hashSessionToken(token)));
    appendCookie(ctx.resHeaders, LOCAL_SESSION_COOKIE_NAME, "", { ...getSessionCookieOptions(ctx.req), maxAge: 0 });
    return { success: true };
  }),
  localPasswordStatus: protectedProcedure.query(async ({ ctx }) => {
    const [cred] = await getDb().select({ userId: localCredentials.userId }).from(localCredentials).where(eq(localCredentials.userId, ctx.user.id));
    return { hasLocalPassword: !!cred };
  }),
  setOwnLocalPassword: protectedProcedure.input(z.object({ newPassword: passwordSchema })).mutation(async ({ ctx, input }) => {
    await getDb().transaction(async tx => {
      await tx.select({ id: users.id }).from(users).where(eq(users.id, ctx.user.id)).for("update");
      const [session] = ctx.sessionTokenHash ? await tx.select({ tokenHash: localSessions.tokenHash }).from(localSessions).where(and(eq(localSessions.userId, ctx.user.id), eq(localSessions.tokenHash, ctx.sessionTokenHash), sql`${localSessions.expiresAt} > now()`)).for("update") : [];
      if (!session) throw new TRPCError({ code: "UNAUTHORIZED" });
      const rows = await tx.insert(localCredentials).values({ userId: ctx.user.id, passwordHash: hashPassword(input.newPassword) }).onConflictDoNothing().returning({ userId: localCredentials.userId });
      if (!rows.length) throw new TRPCError({ code: "CONFLICT", message: "Kata sandi lokal sudah ada." });
    });
    return { success: true };
  }),
  changeOwnLocalPassword: protectedProcedure.input(z.object({ currentPassword: z.string().min(1).max(128), newPassword: passwordSchema })).mutation(async ({ ctx, input }) => {
    const db = getDb();
    await db.transaction(async tx => {
      await tx.select({ id: users.id }).from(users).where(eq(users.id, ctx.user.id)).for("update");
      const [session] = ctx.sessionTokenHash ? await tx.select({ tokenHash: localSessions.tokenHash }).from(localSessions).where(and(eq(localSessions.userId, ctx.user.id), eq(localSessions.tokenHash, ctx.sessionTokenHash), sql`${localSessions.expiresAt} > now()`)) : [];
      if (!session) throw new TRPCError({ code: "UNAUTHORIZED" });
      const [cred] = await tx.select().from(localCredentials).where(eq(localCredentials.userId, ctx.user.id)).for("update");
      if (!cred || !verifyPassword(input.currentPassword, cred.passwordHash)) throw new TRPCError({ code: "UNAUTHORIZED", message: "Kata sandi saat ini tidak valid." });
      await tx.update(localCredentials).set({ passwordHash: hashPassword(input.newPassword) }).where(eq(localCredentials.userId, ctx.user.id));
      await tx.delete(localSessions).where(ctx.sessionTokenHash ? and(eq(localSessions.userId, ctx.user.id), ne(localSessions.tokenHash, ctx.sessionTokenHash)) : eq(localSessions.userId, ctx.user.id));
    });
    return { success: true };
  }),
});
