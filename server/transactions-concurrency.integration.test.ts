// Opt in only with a disposable local database whose name ends in _it.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { eq } from "drizzle-orm";
import { branches, dailyTransactions } from "../drizzle/schema";
import { transactionsRouter } from "./ops-basic";
import type { Context } from "./_core/context";

const url = process.env.SECERCA_TEST_DATABASE_URL;
(url ? describe : describe.skip)("transaction optimistic concurrency on PostgreSQL", () => {
  let pool: Pool;
  let db: Context["db"];
  let branchId: number;
  let caller: ReturnType<typeof transactionsRouter.createCaller>;
  beforeAll(async () => {
    const parsed = new URL(url!);
    if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(parsed.hostname) || !parsed.pathname.endsWith("_it")) throw new Error("Integration database must be local and end in _it");
    pool = new Pool({ connectionString: url, max: 10 });
    db = drizzle(pool);
    [branchId] = (await db.insert(branches).values({ name: `concurrency-${crypto.randomUUID()}` }).returning()).map(row => row.id);
    caller = transactionsRouter.createCaller({ db, user: { id: 1, email: "admin@test.invalid" }, access: { authorized: true, permissions: ["transactions"], branchIds: null } } as Context);
  });
  afterAll(async () => { if (pool) { if (branchId) await db.delete(branches).where(eq(branches.id, branchId)); await pool.end(); } });
  it("rejects a concurrent create and stale update without losing the winning values", async () => {
    const base = { branchId, date: "2026-02-01", cash: 10, qris: 0, ovo: 0, shopeePay: 0, gopay: 0, orderCount: 1, expectedVersion: null };
    const creates = await Promise.allSettled([caller.save(base), caller.save({ ...base, cash: 20 })]);
    expect(creates.filter(x => x.status === "fulfilled")).toHaveLength(1);
    expect(creates.filter(x => x.status === "rejected").map(x => (x as PromiseRejectedResult).reason.code)).toEqual(["CONFLICT"]);
    const [snapshot] = await caller.list({ date: base.date, branchId });
    const updates = await Promise.allSettled([caller.save({ ...base, cash: 30, expectedVersion: snapshot.version }), caller.save({ ...base, cash: 40, expectedVersion: snapshot.version })]);
    expect(updates.filter(x => x.status === "fulfilled")).toHaveLength(1);
    expect(updates.filter(x => x.status === "rejected").map(x => (x as PromiseRejectedResult).reason.code)).toEqual(["CONFLICT"]);
    const [saved] = await caller.list({ date: base.date, branchId });
    expect(["30.00", "40.00"]).toContain(saved.cash);
    expect(saved.version).toBe(snapshot.version + 1);
    await expect(caller.save({ ...base, expectedVersion: snapshot.version })).rejects.toMatchObject({ code: "CONFLICT" });
    const { expectedVersion: _ignored, ...legacy } = base;
    await expect(caller.save(legacy as typeof base)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect((await caller.list({ date: base.date, branchId }))[0].cash).toBe(saved.cash);
  });
});
