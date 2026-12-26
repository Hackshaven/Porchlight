// Copies the deeds a county recorded for the community's homes into its database, for the page of
// recorded sales. The pack's property.json says which homes and which table (docs/property.md).
//
//   PACK_DIR=../my-settings/pack node scripts/sales.ts --out sales.sql [--have have.json]
//
//     --have    what the database holds now, as `wrangler d1 execute --json` prints it for the
//               query in HAVE below (--have-query prints it). With it, corrections are written too,
//               and deeds the county took back are marked.
//     --try     only read the county's table and say how much is there. It writes nothing, even with --out.
//
// It asks for the account number, the day, the price, the kind of deed and the deed's number, and
// for nobody's name. What it prints has counts only, since a log may be read by more people than the page.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PropertyPack } from '../src/types.ts';
import { propertyProblems } from '../src/validate.ts';

export const HAVE = 'SELECT account, paper, day, deed, price_cents, gone_at FROM property_sales';

export interface Deed {
  account: string;
  paper: string;
  day: string;
  deed: string;
  price_cents: number | null;
}
type Kept = Deed & { gone_at: string | null };
type Source = NonNullable<PropertyPack['sales']>;
type Row = Record<string, unknown>;

/** Homes asked about at once. A table gives back so many rows at a time, often 1,000. */
const HOMES = 100;
const WAITS = [0, 2000, 10_000, 30_000];

/** One question to the county's table, tried a few times. */
async function ask(sales: Source, accounts: string[]): Promise<{ rows: Row[]; cut: boolean }> {
  const { fields, source } = sales;
  const body = new URLSearchParams({ where: `${fields.account} IN (${accounts.map((a) => `'${a}'`).join(',')})`, outFields: Object.values(fields).join(','), returnGeometry: 'false', f: 'json' });
  let problem = '';
  for (const ms of WAITS) {
    if (ms) await new Promise((done) => setTimeout(done, ms));
    try {
      const res = await fetch(`${source}/query`, { method: 'POST', body, signal: AbortSignal.timeout(60_000) });
      if (!res.ok) {
        problem = `it answered ${res.status}`;
        continue;
      }
      // A table says what's wrong with a question in an ordinary answer.
      const answer = (await res.json()) as { features?: Array<{ attributes: Row }>; exceededTransferLimit?: boolean; error?: { message?: string; details?: string[] } };
      if (Array.isArray(answer.features)) return { rows: answer.features.map((f) => f.attributes), cut: Boolean(answer.exceededTransferLimit) };
      problem = [answer.error?.message, ...(answer.error?.details || [])].filter(Boolean).join(' ') || 'its answer had no rows in it';
    } catch (err) {
      problem = err instanceof Error ? (err.cause instanceof Error ? err.cause.message : err.message) : String(err);
    }
  }
  throw new Error(`${new URL(source).hostname} couldn't be read: ${problem}`);
}

/** Every row about these homes. When a table gives back only part of them, each half is asked for by itself. */
async function rowsFor(sales: Source, accounts: string[]): Promise<Row[]> {
  const { rows, cut } = await ask(sales, accounts);
  if (!cut) return rows;
  if (accounts.length === 1) throw new Error('The table gives back only part of what it has about one home.');
  const half = Math.ceil(accounts.length / 2);
  return [...(await rowsFor(sales, accounts.slice(0, half))), ...(await rowsFor(sales, accounts.slice(half)))];
}

/** A day as the table has it: milliseconds since 1970, or already written out. */
function dayFrom(value: unknown): string | null {
  if (typeof value === 'number' && Number.isFinite(value)) return new Date(value).toISOString().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}/.exec(String(value ?? ''))?.[0] ?? null;
}

/** The deeds in the rows from `from` on, one for each home and deed number. */
export function deedsIn(rows: Row[], { fields, from }: Pick<Source, 'fields' | 'from'>): Deed[] {
  const out = new Map<string, Deed>();
  for (const row of rows) {
    const day = dayFrom(row[fields.day]);
    const account = String(row[fields.account] ?? '').trim();
    if (!account || !day || day < from) continue;
    const price = Number(row[fields.price]);
    const deed: Deed = {
      account,
      paper: String(row[fields.paper] ?? '').trim() || day,
      day,
      deed: fields.deed ? String(row[fields.deed] ?? '').trim() : '',
      price_cents: price > 0 ? Math.round(price * 100) : null,
    };
    // A deed listed twice counts once, with its price when only one of them has it.
    const key = `${deed.account} ${deed.paper}`;
    if (!out.has(key) || (deed.price_cents ?? 0) > (out.get(key)!.price_cents ?? 0)) out.set(key, deed);
  }
  return [...out.values()].sort((a, b) => a.day.localeCompare(b.day) || a.account.localeCompare(b.account));
}

const quote = (v: string | number | null) => (v === null ? 'NULL' : typeof v === 'number' ? String(v) : `'${v.replace(/'/g, "''")}'`);
const same = (a: Deed, b: Deed) => a.day === b.day && a.deed === b.deed && a.price_cents === b.price_cents;

/** The SQL that brings what the database has in line with the county, and says when it was read. */
export function changes(deeds: Deed[], have: Kept[], at: string): { sql: string; added: number; changed: number; gone: number } {
  const kept = new Map(have.map((k) => [`${k.account} ${k.paper}`, k]));
  const sql: string[] = [];
  let [added, changed] = [0, 0];
  for (const d of deeds) {
    const old = kept.get(`${d.account} ${d.paper}`);
    kept.delete(`${d.account} ${d.paper}`);
    if (!old) {
      added++;
      sql.push(`INSERT INTO property_sales (account, paper, day, deed, price_cents, added_at) VALUES (${[d.account, d.paper, d.day, d.deed, d.price_cents, at].map(quote).join(', ')}) ON CONFLICT (account, paper) DO NOTHING;`);
    } else if (old.gone_at || !same(old, d)) {
      changed++;
      // Someone looked at it as it was, so it's worth another look.
      sql.push(`UPDATE property_sales SET day = ${quote(d.day)}, deed = ${quote(d.deed)}, price_cents = ${quote(d.price_cents)}, gone_at = NULL${same(old, d) ? '' : ', checked_on = NULL, checked_by = NULL'}, revision = revision + 1 WHERE account = ${quote(d.account)} AND paper = ${quote(d.paper)};`);
    }
  }
  const gone = [...kept.values()].filter((k) => !k.gone_at);
  for (const g of gone) sql.push(`UPDATE property_sales SET gone_at = ${quote(at)}, revision = revision + 1 WHERE account = ${quote(g.account)} AND paper = ${quote(g.paper)};`);
  sql.push(`INSERT INTO property_reads (id, at) VALUES ('sales', ${quote(at)}) ON CONFLICT (id) DO UPDATE SET at = excluded.at;`);
  return { sql: `${sql.join('\n')}\n`, added, changed, gone: gone.length };
}

function readHave(file: string): Kept[] {
  const answers = JSON.parse(readFileSync(file, 'utf8')) as Array<{ results?: Kept[] }>;
  if (!Array.isArray(answers) || !Array.isArray(answers[0]?.results)) throw new Error(`${file} doesn't hold what the database has. Make it with --have-query.`);
  return answers[0].results;
}

async function main(args: string[]): Promise<void> {
  if (args.includes('--have-query')) return console.log(HAVE);
  const value = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const file = join(resolve(process.env.PACK_DIR || 'packs/demo'), 'property.json');
  const property = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as PropertyPack) : null;
  if (!property?.sales) return console.log('This pack has no sales in property.json, so there is nothing to read.');
  const problems = propertyProblems(property);
  if (problems.length) throw new Error(problems.join('\n'));
  const out = value('--out');
  const trying = args.includes('--try');
  if (!out && !trying) throw new Error('Say where to write the changes, with --out sales.sql, or use --try.');

  const accounts = Object.values(property.accounts);
  const rows: Row[] = [];
  for (let i = 0; i < accounts.length; i += HOMES) rows.push(...(await rowsFor(property.sales, accounts.slice(i, i + HOMES))));
  // Every home was sold once. A table with nothing about any of them is the wrong one, or was half loaded.
  if (!rows.length) throw new Error("The county's table has nothing about any of these homes, so nothing was changed. Check its address and the account numbers.");
  const known = new Set(rows.map((r) => String(r[property.sales!.fields.account] ?? '').trim()));
  const missing = accounts.filter((a) => !known.has(a)).length;
  const deeds = deedsIn(rows, property.sales);
  console.log(`Read ${rows.length} deeds for ${accounts.length - missing} of ${accounts.length} homes. ${deeds.length} are from ${property.sales.from} or later, ${deeds.filter((d) => d.price_cents).length} of them with a price.`);
  if (missing) console.log(`${missing} account number(s) aren't in the table at all. Check them.`);
  if (trying || !out) return;
  const have = value('--have');
  const plan = changes(deeds, have ? readHave(have) : [], `${new Date().toISOString().slice(0, 19)}Z`);
  writeFileSync(out, plan.sql);
  console.log(`${plan.added} new, ${plan.changed} changed, ${plan.gone} no longer listed.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
}
