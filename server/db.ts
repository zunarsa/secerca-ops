import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import { Pool } from "pg";
import { AsyncLocalStorage } from "node:async_hooks";

const dbContext = new AsyncLocalStorage<NodePgDatabase>();

// Cloudflare forbids reusing I/O objects across requests, so the pool is still
// created per request; Hyperdrive owns the real connection pool to the origin.
// `max` must stay above 1: handlers issue independent reads (dashboard fires
// six, inventory two) and a single-connection pool serialises them, adding a
// full origin round trip each.
export async function withRequestDatabase<T>(connectionString: string, fn: () => T | Promise<T>): Promise<T> {
  const pool = new Pool({ connectionString, max: 4 });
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
