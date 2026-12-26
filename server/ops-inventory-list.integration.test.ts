// Verifies inventory.list against real PostgreSQL: the window-function query
// must preserve the exact current/previous selection the old full-history scan
// produced, and must work through drizzle's node-postgres `execute` shape.
import { describe, it, expect } from "vitest";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { eq } from "drizzle-orm";
import { branches, users, localSessions, inventoryItems, stockCounts } from "../drizzle/schema";
import { inventoryRouter } from "./ops-inventory";
import { withRequestDatabase } from "./db";
import { withRuntimeEnv } from "./_core/runtimeEnv";
import { createContext } from "./_core/context";
import { hashSessionToken } from "./_core/password";
import type { Context } from "./_core/context";

const url = process.env.SECERCA_TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;
suite("inventory.list selection", () => {
  it("returns current row plus latest earlier row per item", async () => {
    const pool = new Pool({ connectionString: url, max: 4 });
    const db = drizzle(pool);
    const suffix = crypto.randomUUID();
    const token = crypto.randomUUID().replaceAll("-", "").repeat(2).slice(0, 64);
    const [branch] = await db.insert(branches).values({ name: `S-${suffix}` }).returning();
    const [other] = await db.insert(branches).values({ name: `O-${suffix}` }).returning();
    const [user] = await db.insert(users).values({ openId: suffix, email: `inv-${suffix}@test.invalid`, role: "admin" }).returning();
    await db.insert(localSessions).values({ userId: user.id, tokenHash: hashSessionToken(token), expiresAt: new Date(Date.now() + 60_000) });
    const [item] = await db.insert(inventoryItems).values({ name: `Item ${suffix}`, unit: "gr" }).returning();
    const [quiet] = await db.insert(inventoryItems).values({ name: `Quiet ${suffix}`, unit: "gr" }).returning();
    const mk = (id: number, countDate: string, quantity: string) => ({ branchId: branch.id, itemId: id, countDate, openingStock: "0", stockIn: "0", stockOut: "0", quantity, createdBy: "test" });
    // history for `item`: 1st, 2nd, 3rd of Jan; a later row beyond `date` must be ignored
    await db.insert(stockCounts).values([
      mk(item.id, "2026-01-01", "100"), mk(item.id, "2026-01-02", "90"),
      { ...mk(item.id, "2026-01-04", "70"), openingStock: "90", stockIn: "0" }, mk(item.id, "2026-01-05", "60"),
      mk(quiet.id, "2026-01-01", "5"),
      { ...mk(item.id, "2026-01-03", "80"), branchId: other.id },
    ]);
    const ctx: Context = await withRequestDatabase(url!, () => withRuntimeEnv({}, () => createContext({ req: new Request("http://localhost", { headers: { cookie: "secerca_local_session=" + token } }), resHeaders: new Headers(), ipAddress: "127.0.0.1" })));
    const result = await inventoryRouter.createCaller({ ...ctx, db }).list({ branchId: branch.id, date: "2026-01-04" });
    const a = result.counts.find(row => row.itemId === item.id)!;
    expect(Number(a.quantity)).toBe(70);            // row for the requested date
    expect(Number(a.openingStock)).toBe(90);        // the date's own opening stock
    expect(a.openingDate).toBe("2026-01-02");
    expect(a.previousVersion).toMatchObject({ countDate: "2026-01-02" });
    expect(Number(a.previousVersion!.quantity)).toBe(90);
    const q = result.counts.find(row => row.itemId === quiet.id)!;
    expect(q.quantity).toBeNull();            // no row for the requested date
    expect(Number(q.openingStock)).toBe(5);
    await pool.end();
  }, 60_000);
});
