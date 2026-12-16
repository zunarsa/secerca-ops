import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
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
