import { describe, it, expect } from 'vitest';
import { sql } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { fresh } from './db';

// Cloudflare Hyperdrive does not invalidate cached reads on writes and skips
// queries that use a STABLE/VOLATILE function. `fresh` must therefore render as
// a stable function call while still evaluating to TRUE, otherwise stock reads
// can serve pre-write rows for up to max_age (60s) after a save.
describe('fresh cache-buster', () => {
  it('renders a STABLE function predicate with no bind parameters', () => {
    const { sql: text, params } = new PgDialect().sqlToQuery(sql`now() is not null`);
    expect(text).toBe('now() is not null');
    expect(params).toEqual([]);
    const composed = new PgDialect().sqlToQuery(sql`select 1 as ok where ${fresh}`);
    expect(composed.sql).toContain('now()');
    expect(composed.params).toEqual([]);
  });
});
