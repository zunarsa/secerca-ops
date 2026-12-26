import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import { Pool } from "pg";
import { AsyncLocalStorage } from "node:async_hooks";

const dbContext = new AsyncLocalStorage<NodePgDatabase>();

export async function withRequestDatabase<T>(connectionString: string, fn: () => T | Promise<T>): Promise<T> {
  const pool = new Pool({ connectionString, max: 1 });
  try { return await dbContext.run(drizzle(pool), fn); }
  finally { await pool.end(); }
}

export function getDb(): NodePgDatabase {
  const db = dbContext.getStore();
  if (!db) throw new Error("Database context not initialized");
  return db;
}

// Cloudflare Hyperdrive caches read queries for max_age (60s default) and does
// not invalidate them on writes, so a read issued right after a save could
// return pre-write rows. Hyperdrive skips queries that use a STABLE/VOLATILE
// function, so `fresh` is appended to reads that must see the caller's own
// writes (and to session/permission lookups). `now() is not null` is always
// true, so results are unchanged.
export const fresh = sql`now() is not null`;
