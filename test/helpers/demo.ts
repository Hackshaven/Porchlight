// The public demo in a test: its storage on Node's own SQLite, and a browser that keeps cookies.

import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { DemoSandbox, type DemoBuild, type DemoEnv, type SandboxStorage } from '../../demo/sandbox.ts';
import { demo, type WorkerEnv } from '../../demo/worker.ts';

export const build = JSON.parse(readFileSync(new URL('../../src/generated/demo.json', import.meta.url), 'utf8')) as DemoBuild;
export const origin = 'https://demo.example.org';

/** A stand-in for a Durable Object's storage, on Node's own SQLite. */
export function storage(): SandboxStorage & { alarm: number | null } {
  let db = new DatabaseSync(':memory:');
  return {
    alarm: null,
    sql: {
      exec(query, ...values) {
        if (!values.length && !/^\s*SELECT/i.test(query)) {
          db.exec(query);
          return { toArray: () => [] };
        }
        const rows = db.prepare(query).all(...(values as never[])) as Record<string, unknown>[];
        return { toArray: () => rows };
      },
    },
    transactionSync(work) {
      db.exec('BEGIN');
      try {
        const out = work();
        db.exec('COMMIT');
        return out;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
    async setAlarm(at) {
      this.alarm = at;
    },
    async deleteAll() {
      db = new DatabaseSync(':memory:');
    },
  };
}

export function setup(extra: DemoEnv = {}) {
  const copies = new Map<string, DemoSandbox>();
  const env: WorkerEnv = {
    ...extra,
    SANDBOX: {
      idFromName: (name) => name,
      get: (id) => {
        const name = String(id);
        if (!copies.has(name)) copies.set(name, new DemoSandbox({ storage: storage() }, env, build));
        return copies.get(name)!;
      },
    },
  };
  return { env, copies };
}

/** A browser: keeps cookies and follows nothing. `more` is what else it sends with every request. */
export function visitor(env: WorkerEnv, more: Record<string, string> = {}) {
  const jar = new Map<string, string>();
  const go = async (path: string, fields?: Record<string, string>, from = origin) => {
    const headers: Record<string, string> = { ...more, origin: from, cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') };
    const request = fields ? new Request(origin + path, { method: 'POST', headers, body: new URLSearchParams(fields) }) : new Request(origin + path, { headers });
    const res = await demo(request, env);
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      jar.set(pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1));
    }
    return { status: res.status, location: res.headers.get('location') || '', headers: res.headers, body: await res.text() };
  };
  return { go, jar };
}
