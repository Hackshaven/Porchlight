// A stand-in for Cloudflare D1 built on Node's own SQLite, so tests run the real
// migrations and queries without a network or a Cloudflare account.

import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import type { Database, Statement } from '../../src/db.ts';

/** A test database. `exec` runs a whole SQL file, the way `wrangler d1 execute --file` does. */
export function testDatabase(): Database & { exec(sql: string): void } {
  const db = new DatabaseSync(':memory:');
  const dir = new URL('../../migrations/', import.meta.url);
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.sql')).sort()) {
    db.exec(readFileSync(new URL(f, dir), 'utf8'));
  }
  const statement = (sql: string, values: unknown[] = []): Statement & { exec(): unknown } => ({
    bind: (...v: unknown[]) => statement(sql, v),
    first: async <T>() => ((db.prepare(sql).get(...(values as never[])) as T) ?? null),
    all: async <T>() => ({ results: db.prepare(sql).all(...(values as never[])) as T[] }),
    run: async () => db.prepare(sql).run(...(values as never[])),
    exec: () => (/\bRETURNING\b/i.test(sql) ? db.prepare(sql).all(...(values as never[])) : db.prepare(sql).run(...(values as never[]))),
  });
  return {
    exec: (sql: string) => db.exec(sql),
    prepare: (sql) => statement(sql),
    batch: async (stmts) => {
      // D1 runs a batch as one transaction.
      db.exec('BEGIN');
      try {
        const out = stmts.map((s) => (s as Statement & { exec(): unknown }).exec());
        db.exec('COMMIT');
        return out;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
  };
}
