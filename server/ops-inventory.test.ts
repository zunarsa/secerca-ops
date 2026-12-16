import { describe, it, expect } from 'vitest';
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { mkdir, writeFile } from 'node:fs/promises';

async function loadRouter() {
  const result = await build({ entryPoints: ['server/ops-inventory.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, plugins: [{ name: 'trpc-test', setup(build) {
    build.onResolve({ filter: /_core\/trpc$/ }, () => ({ path: 'trpc', namespace: 'test' }));
    build.onLoad({ filter: /.*/, namespace: 'test' }, () => ({ contents: `import { initTRPC, TRPCError } from '@trpc/server'; const t = initTRPC.create(); export const router=t.router; export const protectedProcedure=t.procedure; export function requirePermission(ctx, p) { if (!ctx.permissions.includes(p)) throw new TRPCError({code:'FORBIDDEN'}); } export function requireBranch(ctx, id) { if (!ctx.branches.includes(id)) throw new TRPCError({code:'FORBIDDEN'}); }`, loader: 'js', resolveDir: process.cwd() }));
  }}] });
  await mkdir('node_modules/.cache/inventory-test', { recursive: true });
  const path = 'node_modules/.cache/inventory-test/router.mjs';
  await writeFile(path, result.outputFiles[0].text);
  return (await import(pathToFileURL(`${process.cwd()}/${path}`).href + `?v=${Date.now()}`)).inventoryRouter;
}

describe('inventory access', () => {
  it('rejects global catalog writes for branch-scoped users before touching the database', async () => {
    const inventory = await loadRouter();
    const caller = inventory.createCaller({ permissions: ['inventory'], branches: [1], access: { branchIds: [1] }, db: {} });
    await expect(caller.addItem({ name: 'Coffee', unit: 'kg' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
  it('rejects list for an unauthorized branch before touching the database', async () => {
    const inventory = await loadRouter();
    const caller = inventory.createCaller({ permissions: ['inventory'], branches: [1], db: {} });
    await expect(caller.list({ date: '2026-01-01', branchId: 2 })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

describe('inventory behavior', () => {
  it('inserts a new count with server-computed stockOut', async () => {
    const inventory = await loadRouter();
    const rows: any[] = [];
    const qb = { where: () => qb, orderBy: () => qb, limit: () => qb, for: async () => [{ id: 3, active: true }], returning: async () => [{ ...rows.at(-1), id: 1 }], then: (r: any) => Promise.resolve(rows).then(r) };
    const db = { select: () => ({ from: () => qb }), insert: () => ({ values: (v: any) => ({ returning: async () => { const row = { ...v, id: 1, createdAt: new Date(0) }; return [row]; } }) }), update: () => ({ set: () => ({ where: () => ({ returning: async () => [rows[0]] }) }) }), transaction: (fn: any) => fn({ execute: async () => {}, select: db.select, insert: db.insert, update: db.update }) };
    const caller = inventory.createCaller({ permissions: ['inventory'], branches: [1], db, user: { id: 9, email: 'a@b.test' } });
    const saved = await caller.saveCount({ branchId: 1, itemId: 3, countDate: '2026-01-02', openingStock: 5, stockIn: 4, quantity: 7, note: 'x', expected: null, expectedPrevious: null });
    expect(saved.stockOut).toBe('2');
    expect(saved.createdBy).toBe('a@b.test');
  });
});
