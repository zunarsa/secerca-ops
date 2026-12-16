// Opt in with SECERCA_TEST_DATABASE_URL pointing to a disposable, migrated local *_it database.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { eq } from "drizzle-orm";
import { branches, employees, localCredentials, localSessions, users, inventoryItems, stockCounts, dailyTransactions } from "../drizzle/schema";
import { employeesRouter } from "./ops-employees";
import { inventoryRouter } from "./ops-inventory";
import { transactionsRouter } from "./ops-basic";
import { createContext } from "./_core/context";
import { withRequestDatabase } from "./db";
import { withRuntimeEnv } from "./_core/runtimeEnv";
import { hashSessionToken, verifyPassword } from "./_core/password";
import type { Context } from "./_core/context";

const url = process.env.SECERCA_TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;
suite("PostgreSQL integration (disposable local database)", () => {
  let pool: Pool; let db: Context['db'];
  let admin: Context; let branch1: number; let branch2: number;
  const suffix = crypto.randomUUID();
  const token = crypto.randomUUID().replaceAll('-', '') + crypto.randomUUID().replaceAll('-', '');
  beforeAll(async () => {
    const parsed = new URL(url!);
    if (!['localhost', '127.0.0.1', '::1', '[::1]'].includes(parsed.hostname) || !parsed.pathname.endsWith('_it')) throw new Error('Integration database must be local and end in _it');
    pool = new Pool({ connectionString: url, max: 10 }); db = drizzle(pool);
    const bs = await db.insert(branches).values([{ name: `A-${suffix}` }, { name: `B-${suffix}` }]).returning();
    [branch1, branch2] = bs.map(b => b.id);
    const [u] = await db.insert(users).values({ openId: suffix, email: `admin-${suffix}@test.invalid`, role: 'admin' }).returning();
    await db.insert(localSessions).values({ userId: u.id, tokenHash: hashSessionToken(token), expiresAt: new Date(Date.now() + 3600000) });
    admin = await context(token);
  });
  afterAll(async () => { if (pool) await pool.end(); });
  async function context(t: string) {
    return withRequestDatabase(url!, () => withRuntimeEnv({}, () => createContext({ req: new Request('http://localhost', { headers: { cookie: `secerca_local_session=${t}` } }), resHeaders: new Headers(), ipAddress: '127.0.0.1' })));
  }
  // createContext closes its request-scoped pool; callers use the shared test pool instead.
  function live(ctx: Context): Context { return { ...ctx, db }; }
  it('enforces employee scope and revokes sessions through lifecycle changes', async () => {
    const caller = employeesRouter.createCaller(live(admin));
    const email = `staff-${suffix}@test.invalid`;
    const employee = await caller.create({ name: 'Staff', email, role: 'barista', permissions: ['inventory', 'transactions'], branchIds: [branch1], allBranches: false, password: 'password123' });
    const [u] = await db.select().from(users).where(eq(users.email, email));
    const [credential] = await db.select().from(localCredentials).where(eq(localCredentials.userId, u.id));
    expect(verifyPassword('password123', credential.passwordHash)).toBe(true);
    const staffToken = 'b'.repeat(64);
    await db.insert(localSessions).values({ userId: u.id, tokenHash: hashSessionToken(staffToken), expiresAt: new Date(Date.now() + 3600000) });
    const staff = live(await context(staffToken));
    expect(staff.access.branchIds).toEqual([branch1]);
    await expect(employeesRouter.createCaller(staff).list()).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(inventoryRouter.createCaller(staff).list({ branchId: branch2, date: '2026-01-01' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await caller.update({ id: employee.id, newPassword: 'password456', branchIds: [branch2] });
    expect((await context(staffToken)).user).toBeNull();
    const [changed] = await db.select().from(localCredentials).where(eq(localCredentials.userId, u.id));
    expect(verifyPassword('password456', changed.passwordHash)).toBe(true);
    await db.insert(localSessions).values({ userId: u.id, tokenHash: hashSessionToken(staffToken), expiresAt: new Date(Date.now() + 3600000) });
    expect((await context(staffToken)).access.branchIds).toEqual([branch2]);
    await caller.delete({ id: employee.id });
    expect((await context(staffToken)).user).toBeNull();
    expect(await db.select().from(localCredentials).where(eq(localCredentials.userId, u.id))).toHaveLength(0);
  });
  it('prevents concurrent case-insensitive duplicate user emails', async () => {
    const email = `race-${suffix}@test.invalid`;
    const client1 = await pool.connect();
    const client2 = await pool.connect();
    try {
      await client1.query('BEGIN');
      await client2.query('BEGIN');
      await client1.query('INSERT INTO users ("openId", email) VALUES ($1, $2)', [`race-a-${suffix}`, email]);
      const competing = client2.query('INSERT INTO users ("openId", email) VALUES ($1, $2)', [`race-b-${suffix}`, email.toUpperCase()]);
      await client1.query('COMMIT');
      await expect(competing).rejects.toMatchObject({ code: '23505', constraint: 'users_email_lower_unique' });
      await client2.query('ROLLBACK');
      const result = await pool.query('SELECT count(*)::int AS count FROM users WHERE lower(email) = $1', [email]);
      expect(result.rows[0].count).toBe(1);
    } finally {
      await client1.query('ROLLBACK');
      await client2.query('ROLLBACK');
      client1.release(); client2.release();
    }
  });
  it('reports a conflict when an email belongs to a deleted employee', async () => {
    const email = `deleted-${suffix}@test.invalid`;
    await db.insert(employees).values({ name: 'Deleted', email, role: 'barista', permissions: '[]', allBranches: true, deletedAt: new Date() });
    await expect(employeesRouter.createCaller(live(admin)).create({ name: 'New', email, role: 'barista', permissions: [], branchIds: [], allBranches: true, password: 'password123' })).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(await db.select().from(users).where(eq(users.email, email))).toHaveLength(0);
  });
  it('rolls back employee creation on an invalid branch', async () => {
    const email = `rollback-${suffix}@test.invalid`;
    await expect(employeesRouter.createCaller(live(admin)).create({ name: 'Invalid', email, role: 'barista', permissions: [], branchIds: [2147483647], allBranches: false, password: 'password123' })).rejects.toThrow();
    expect(await db.select().from(employees).where(eq(employees.email, email))).toHaveLength(0);
    expect(await db.select().from(users).where(eq(users.email, email))).toHaveLength(0);
  });
  it('serializes competing stock writes and rejects stale previous versions', async () => {
    const [item] = await db.insert(inventoryItems).values({ name: `Item-${suffix}`, unit: 'pcs' }).returning();
    const caller = inventoryRouter.createCaller(live(admin));
    const base = { branchId: branch1, itemId: item.id, countDate: '2026-01-02', openingStock: 10, stockIn: 0, quantity: 7, note: '', expected: null, expectedPrevious: null };
    const outcomes = await Promise.allSettled([caller.saveCount(base), caller.saveCount({ ...base, quantity: 6 })]);
    expect(outcomes.filter(x => x.status === 'fulfilled')).toHaveLength(1);
    expect(outcomes.filter(x => x.status === 'rejected').map(x => (x as PromiseRejectedResult).reason.code)).toEqual(['CONFLICT']);
    expect(await db.select().from(stockCounts).where(eq(stockCounts.itemId, item.id))).toHaveLength(1);
    await caller.saveCount({ ...base, countDate: '2026-01-01' });
    await expect(caller.saveCount({ ...base, countDate: '2026-01-03' })).rejects.toMatchObject({ code: 'CONFLICT' });
  });
  it('upserts daily transactions and restricts branch visibility', async () => {
    const caller = transactionsRouter.createCaller(live(admin));
    const row = { branchId: branch1, date: '2026-01-04', cash: 10, qris: 0, ovo: 0, shopeePay: 0, gopay: 0, orderCount: 1, expectedVersion: null };
    const first = await caller.save(row); await caller.save({ ...row, cash: 25, expectedVersion: first.version }); await caller.save({ ...row, branchId: branch2 });
    expect((await db.select().from(dailyTransactions).where(eq(dailyTransactions.branchId, branch1))).filter(r => r.transactionDate === row.date)).toHaveLength(1);
    const restricted = { ...live(admin), access: { ...admin.access, branchIds: [branch1] } };
    const visible = await transactionsRouter.createCaller(restricted).list({ date: row.date });
    expect(visible.map(x => x.branchId)).toEqual([branch1]);
    expect(visible[0].cash).toBe('25.00');
    await expect(transactionsRouter.createCaller(restricted).save({ ...row, branchId: branch2 })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});
