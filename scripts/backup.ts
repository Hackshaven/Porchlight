// Copies the records database into one SQL file, and the private files into a folder.
//
//   npm run backup -- --remote --config ../my-settings/wrangler.jsonc --out ../backups/2027-01-31.sql
//   npm run backup -- --remote --config ... --out ... --files ../backups/files --bucket my-private-files
//
// `--local` copies the database `npm run dev` uses instead. The copy holds people's names, addresses
// and requests, so keep it somewhere private and never in git. docs/running.md says how to put one back.
//
// Cloudflare's own `wrangler d1 export` can't copy this database, because document search uses a
// virtual table. What a deploy or a daily job puts back by itself is left out (see SKIP).

import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { today } from '../src/clocks.ts';
import { fileKey } from '../src/files.ts';
import { questionFileKey } from '../src/question-files.ts';
import { recordingKey } from '../src/recordings.ts';
import { timeZoneOf } from '../src/requests.ts';
import type { Pack } from '../src/types.ts';
import { ADDED, SUMS } from '../src/visits.ts';

type Row = Record<string, string | number | null>;
/** Runs some statements at once and gives back the rows of each. */
export type Query = (statements: string[]) => Promise<Row[][]>;

/** Tables that fill themselves again: the documents, the weather, sign-ins that would have run out, and today's visits. */
const SKIP = /^(sqlite_|_cf_|d1_migrations$|library_|weather_days$|weather_facts$|sessions$|signin_attempts$|visits_today$|visit_salts$)/;

/** Counts that change with every page someone opens. A copy has only the days that are over, or two reads would never agree. */
const COUNTED = /^(visit_days|staff_days)$/;

/** Tables a new database comes with rows in. A copy's own rows take their place, so a role someone deleted stays deleted. */
const FILLED = ['staff_roles'];

// D1 takes statements of up to 100,000 bytes, so a longer row is written in pieces. A character takes
// up to 3 bytes for each unit of its length, and twice that in a piece written as hex (see literal).
const STATEMENT = 90_000;
const PIECE = 14_000;
const PAGE = 250;

const name = (s: string) => `"${s.replace(/"/g, '""')}"`;

function literal(v: string | number | null): string {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return String(v);
  // A NUL would end the statement early.
  if (v.includes('\0')) return `CAST(X'${Buffer.from(v).toString('hex')}' AS TEXT)`;
  return `'${v.replace(/'/g, "''")}'`;
}

/** Cuts a text into pieces without cutting a character in two. */
function pieces(text: string): string[] {
  const out: string[] = [];
  for (let at = 0; at < text.length; ) {
    let end = Math.min(at + PIECE, text.length);
    if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) end--;
    out.push(text.slice(at, end));
    at = end;
  }
  return out;
}

/** The statements that put one row back. */
export function rowSql(table: string, { rowid, ...row }: Row): string[] {
  const columns = Object.keys(row);
  const insert = (values: Row) => `INSERT INTO ${name(table)} (rowid, ${columns.map(name).join(', ')}) VALUES (${[rowid, ...columns.map((c) => values[c])].map(literal).join(', ')});`;
  const whole = insert(row);
  if (Buffer.byteLength(whole) <= STATEMENT) return [whole];
  const long = columns.filter((c) => typeof row[c] === 'string' && (row[c] as string).length > 2_000);
  return [
    insert({ ...row, ...Object.fromEntries(long.map((c) => [c, ''])) }),
    ...long.flatMap((c) => pieces(row[c] as string).map((p) => `UPDATE ${name(table)} SET ${name(c)} = ${name(c)} || ${literal(p)} WHERE rowid = ${rowid};`)),
  ];
}

export interface Backup {
  sql: string;
  /** How many rows came from each table that has any. */
  rows: Record<string, number>;
  /** Where the private files are in the bucket. */
  files: string[];
}

// Someone can save something between two reads, such as an answer after its versions were read. A copy
// counts only once the next one is the same, so it's how the records stood at one moment.
const TRIES = 5;

/** Reads every record, until two reads in a row agree. `now` goes in the first line of the file, and says with `zone` which day isn't over yet. */
export async function backup(query: Query, now = new Date(), zone = 'UTC'): Promise<Backup> {
  let before = await readAll(query, now, zone);
  for (let i = 1; i < TRIES; i++) {
    const again = await readAll(query, now, zone);
    if (again.sql === before.sql) return again;
    before = again;
  }
  throw new Error("The records kept changing while they were being copied, so nothing was saved. Try again when the site is quieter.");
}

async function readAll(query: Query, now: Date, zone: string): Promise<Backup> {
  const [tables, applied] = await query([
    "SELECT name FROM sqlite_master WHERE type = 'table' AND sql NOT LIKE 'CREATE VIRTUAL%' ORDER BY rowid",
    "SELECT name FROM sqlite_master WHERE name = 'd1_migrations'",
  ]);
  const last = applied.length ? (await query(['SELECT name FROM d1_migrations ORDER BY id DESC LIMIT 1']))[0][0]?.name : undefined;
  const names = tables.map((t) => String(t.name)).filter((t) => !SKIP.test(t));

  const day = today(zone, now);
  const sizes = await query(names.map((t) => `SELECT MAX(rowid) AS top FROM ${name(t)}`));
  const page = (t: string, after: number, top: number) => `SELECT rowid AS rowid, * FROM ${name(t)} WHERE rowid > ${after} AND rowid <= ${top}${COUNTED.test(t) ? ` AND day < ${literal(day)}` : ''} ORDER BY rowid LIMIT ${PAGE}`;
  const found = new Map<string, Row[]>(names.map((t) => [t, []]));
  let left = names.map((t, i) => ({ t, after: -1, top: Number(sizes[i][0].top ?? -1) })).filter((x) => x.top >= 0);
  while (left.length) {
    // A few tables in each go, so no answer gets too big.
    const few = left.slice(0, 8);
    const answers = await query(few.map((x) => page(x.t, x.after, x.top)));
    const more = few.filter((x, i) => {
      found.get(x.t)!.push(...answers[i]);
      if (answers[i].length < PAGE) return false;
      x.after = Number(answers[i].at(-1)!.rowid);
      return true;
    });
    left = [...more, ...left.slice(8)];
  }

  // The site adds up a day when the next one's first visitor comes. Until then, the copy does it.
  if (found.has('visit_days')) {
    const [open] = await query([`SELECT day, who, ${ADDED} FROM visits_today WHERE day < ${literal(day)} GROUP BY day, who`]);
    for (const sums of open) {
      const row = found.get('visit_days')!.find((r) => r.day === sums.day && r.who === sums.who);
      if (row) for (const c of SUMS) row[c] = Number(row[c]) + Number(sums[c]);
    }
  }

  // The last number each table gave out. Without it, a new row could take the number of one deleted
  // before the copy, and a calendar app would take a new date for the old one.
  const given = tables.some((t) => t.name === 'sqlite_sequence') ? (await query(['SELECT name, seq FROM sqlite_sequence ORDER BY name']))[0].filter((s) => found.has(String(s.name))) : [];

  const rows = Object.fromEntries([...found].filter(([, r]) => r.length).map(([t, r]) => [t, r.length]));
  const of = (t: string) => (found.get(t) || []).filter((r) => !r.removed_at);
  return {
    sql: [
      `-- Porchlight records, copied ${now.toISOString().slice(0, 19)}Z${last ? `, after migration ${last}` : ''}. Private: this names people.`,
      '-- To put them back, see "Backups" in docs/running.md.',
      'PRAGMA defer_foreign_keys = true;',
      ...FILLED.filter((t) => found.has(t)).map((t) => `DELETE FROM ${name(t)};`),
      ...[...found].flatMap(([t, r]) => r.flatMap((row) => rowSql(t, row))),
      ...given.flatMap((s) => [`DELETE FROM sqlite_sequence WHERE name = ${literal(s.name)};`, `INSERT INTO sqlite_sequence (name, seq) VALUES (${literal(s.name)}, ${literal(s.seq)});`]),
      '',
    ].join('\n'),
    rows,
    files: [
      ...of('request_files').map((f) => fileKey(String(f.request_id), String(f.id))),
      ...of('board_question_files').map((f) => questionFileKey(Number(f.question_id), String(f.id))),
      ...of('board_recordings').map((f) => recordingKey(String(f.id))),
      ...of('mail_messages').filter((f) => f.stored).map((f) => String(f.stored)),
      // Two years can share one copy.
      ...new Set(of('board_files').map((f) => String(f.stored))),
    ],
  };
}

const USAGE = 'Usage: npm run backup -- --remote|--local --config <your wrangler.jsonc> --out <file.sql> [--files <folder> --bucket <its name>]';

async function main(args: string[]): Promise<void> {
  const option = (flag: string) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
  const where = args.includes('--remote') ? '--remote' : args.includes('--local') ? '--local' : undefined;
  const [out, folder, bucket] = [option('--out'), option('--files'), option('--bucket')];
  if (!where || !out || Boolean(folder) !== Boolean(bucket)) throw new Error(USAGE);
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const config = resolve(option('--config') || join(root, 'wrangler.jsonc'));
  if (existsSync(out)) throw new Error(`${out} is already there. Name a new file, so an older copy isn't lost.`);

  const run = promisify(execFile);
  // Its own file, run by this Node: Windows can't start the one in node_modules/.bin from here.
  const program = join(root, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
  const wrangler = async (...rest: string[]) =>
    (await run(process.execPath, [program, ...rest, where, '--config', config], { maxBuffer: 512 * 1024 * 1024 }).catch((err: Error & { stdout?: string; stderr?: string }) => {
      throw new Error(`wrangler couldn't do it:\n${[err.stderr, err.stdout].filter(Boolean).join('\n').slice(0, 2_000) || err.message}`);
    })).stdout;
  const query: Query = async (statements) => {
    const answer = JSON.parse(await wrangler('d1', 'execute', 'DB', '--json', '--command', statements.join('; '))) as Array<{ results: Row[] }>;
    if (answer.length !== statements.length) throw new Error(`Asked the database ${statements.length} things and got ${answer.length} answers.`);
    return answer.map((a) => a.results);
  };

  // The preview leaves the pack here. Without it a day ends by London's clock, and the copy has that much less of the last one.
  const built = join(root, 'src', 'generated', 'pack.json');
  const zone = existsSync(built) ? timeZoneOf(JSON.parse(readFileSync(built, 'utf8')) as Pack) : undefined;
  const copy = await backup(query, new Date(), zone);
  mkdirSync(dirname(resolve(out)), { recursive: true });
  writeFileSync(out, copy.sql, { mode: 0o600, flag: 'wx' });
  const total = Object.values(copy.rows).reduce((a, b) => a + b, 0);
  console.log(`Wrote ${out}: ${total} rows from ${Object.keys(copy.rows).length} tables.`);

  if (!folder) {
    if (copy.files.length) console.log(`Not copied: ${copy.files.length} photo(s), PDF(s) or recording(s). Add --files <folder> --bucket <its name> for those.`);
    return;
  }
  const missing: string[] = [];
  let kept = 0;
  for (const key of copy.files) {
    const path = join(folder, key);
    // Files never change once they are stored, so an earlier copy still holds.
    if (existsSync(path)) {
      kept++;
      continue;
    }
    mkdirSync(dirname(path), { recursive: true });
    await wrangler('r2', 'object', 'get', `${bucket}/${key}`, '--file', path).catch(() => missing.push(key));
  }
  console.log(`Copied ${copy.files.length - kept - missing.length} file(s) to ${folder}${kept ? `; ${kept} were there already` : ''}.`);
  if (missing.length) throw new Error(`${missing.length} file(s) didn't copy:\n${missing.map((m) => `  - ${m}`).join('\n')}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((err: Error) => {
    console.error(err.message);
    process.exit(1);
  });
}
