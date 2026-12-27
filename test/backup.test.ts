import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { loadSamples } from '../demo/samples.ts';
import { backup, rowSql, type Query } from '../scripts/backup.ts';
import type { Pack } from '../src/types.ts';
import { closeDays } from '../src/visits.ts';
import { testDatabase } from './helpers/d1.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
type Db = ReturnType<typeof testDatabase>;
const ask = (db: Db): Query => async (statements) => {
  const out = [];
  for (const s of statements) out.push((await db.prepare(s).all<Record<string, string | number | null>>()).results);
  return out;
};

/** Every row of every table a backup keeps, to compare two databases. */
async function everything(db: Db, tables: string[]): Promise<Record<string, unknown[]>> {
  const out: Record<string, unknown[]> = {};
  for (const t of tables) out[t] = (await db.prepare(`SELECT rowid AS rowid, * FROM "${t}" ORDER BY rowid`).all()).results;
  return out;
}

test('a backup of the demo goes back into an empty database unchanged', async () => {
  const db = testDatabase();
  db.exec('CREATE TABLE demo_links (request_id TEXT PRIMARY KEY, token TEXT NOT NULL)');
  await loadSamples(db, pack, 'manager@example.org', 'desk@example.org', new Date('2026-12-15T18:00:00Z'));
  // Longer than D1 takes in one statement, with quotes and characters of two halves at every cut.
  const long = `It's "${'🏡'.repeat(70_000)}"\n-- not a comment; really`;
  await db.prepare('UPDATE requests SET body = ? WHERE id = ?').bind(long, 'M-0001').run();
  await db.prepare("INSERT INTO sessions (id_hash, person_id, created_at, expires_at) SELECT 'x', id, '2026-12-15', '2027-01-15' FROM people LIMIT 1").run();

  const copy = await backup(ask(db), new Date('2026-12-15T18:00:00Z'));
  assert.match(copy.sql, /^-- Porchlight records, copied 2026-12-15T18:00:00Z\. Private/);
  assert.ok(copy.rows.requests > 5 && copy.rows.board_items > 5, JSON.stringify(copy.rows));
  assert.equal(copy.rows.sessions, undefined, 'nobody stays signed in through a backup');
  assert.ok(!Object.keys(copy.rows).some((t) => t.startsWith('library_')), 'a deploy loads the documents');

  const empty = testDatabase();
  empty.exec('CREATE TABLE demo_links (request_id TEXT PRIMARY KEY, token TEXT NOT NULL)');
  empty.exec(`BEGIN;${copy.sql}COMMIT;`);
  const tables = Object.keys(copy.rows);
  assert.deepEqual(await everything(empty, tables), await everything(db, tables));
  assert.equal((await empty.prepare('SELECT body FROM requests WHERE id = ?').bind('M-0001').first<{ body: string }>())!.body, long);
  assert.deepEqual((await empty.prepare('PRAGMA foreign_key_check').all()).results, []);
});

test('a number given out before a backup is never given out again after it goes back', async () => {
  const [db, empty] = [testDatabase(), testDatabase()];
  const add = async (to: Db, title: string) => (await to.prepare("INSERT INTO public_dates (title, on_date, created_at, created_by, updated_at, updated_by) VALUES (?, '2027-02-01', '', '', '', '') RETURNING id").bind(title).first<{ id: number }>())!.id;
  assert.deepEqual([await add(db, 'Picnic'), await add(db, 'Called off')], [1, 2]);
  // One table with a row left and one with none.
  db.exec("DELETE FROM public_dates WHERE id = 2; INSERT INTO announcements (title, body, show_from, show_until, created_at, created_by, updated_at, updated_by) VALUES ('', '', '', '', '', '', '', ''); DELETE FROM announcements");
  empty.exec(`BEGIN;${(await backup(ask(db))).sql}COMMIT;`);
  assert.equal(await add(empty, 'New'), 3, 'a calendar app would take date 2 for the one called off');
  assert.equal((await empty.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'announcements'").first<{ seq: number }>())!.seq, 1);
});

test('roles come back as the board left them, with none of the ones a new database starts with', async () => {
  const [db, empty] = [testDatabase(), testDatabase()];
  db.exec("DELETE FROM staff_roles WHERE id = 'review'; UPDATE staff_roles SET name = 'Director' WHERE id = 'board'");
  empty.exec(`BEGIN;${(await backup(ask(db))).sql}COMMIT;`);
  assert.deepEqual(await everything(empty, ['staff_roles']), await everything(db, ['staff_roles']));
});

test('a backup keeps every table, except what fills itself again', async () => {
  const db = testDatabase();
  const seen: string[] = [];
  await backup(async (statements) => {
    seen.push(...statements.flatMap((s) => /MAX\(rowid\).*FROM "(.+)"/.exec(s)?.[1] ?? []));
    return ask(db)(statements);
  });
  const all = (await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all<{ name: string }>()).results.map((t) => t.name);
  const left = all.filter((t) => !seen.includes(t) && !/^(library_|sqlite_)/.test(t));
  // A new table is copied without anyone thinking of it. Add one here only if losing it doesn't matter.
  assert.deepEqual(left.sort(), ['sessions', 'signin_attempts', 'visit_salts', 'visits_today', 'weather_days', 'weather_facts']);
});

test('a copy has the count of every day that is over, and leaves out the one that is still changing', async () => {
  const db = testDatabase();
  // Nobody has come since the 2nd ended, so the site hasn't added that day up. Two people came, one for a single page.
  db.exec(`INSERT INTO visit_days (day, who, people, visits, seconds, counts) VALUES ('2026-03-01', 'visitor', 7, 9, 600, '{"page:faq":9}'), ('2026-03-02', 'visitor', 0, 0, 0, '{"page:faq":4}');
    INSERT INTO visits_today (day, code, nth, who, pages, first_at, last_at) VALUES ('2026-03-02', 'a', 1, 'visitor', 3, 1000, 1090), ('2026-03-02', 'b', 1, 'visitor', 1, 1000, 1000);
    INSERT INTO staff_days (day, email, who, pages) VALUES ('2026-03-01', 'board@example.org', 'board', 3), ('2026-03-02', 'board@example.org', 'board', 1);
    INSERT INTO visit_salts (day, salt, counted) VALUES ('2026-03-02', 'x', 4)`);
  const kept = async (now: string) => {
    const copy = await backup(ask(db), new Date(now), 'America/Denver');
    const empty = testDatabase();
    empty.exec(`BEGIN;${copy.sql}COMMIT;`);
    return { days: (await empty.prepare('SELECT day, people, visits, seconds, one_page, under_5, counts FROM visit_days ORDER BY day').all()).results.map((r) => Object.values(r as object)), staff: copy.rows.staff_days, codes: copy.sql.includes('visits_today') || copy.sql.includes('visit_salts') };
  };
  const first = ['2026-03-01', 7, 9, 600, 0, 0, '{"page:faq":9}'];
  // Past midnight in London, and still the 2nd where the community is.
  assert.deepEqual(await kept('2026-03-03T05:00:00Z'), { days: [first], staff: 1, codes: false });
  const both = { days: [first, ['2026-03-02', 2, 2, 90, 1, 1, '{"page:faq":4}']], staff: 2, codes: false };
  assert.deepEqual(await kept('2026-03-03T08:00:00Z'), both);
  // Once the site has added the day up, the copy is the same.
  await closeDays(db, '2026-03-03');
  assert.deepEqual(await kept('2026-03-03T08:00:00Z'), both);
});

test('a table longer than one page is read to its end', async () => {
  const db = testDatabase();
  for (let i = 0; i < 620; i++) await db.prepare("INSERT INTO people (id, email) VALUES (?, ?)").bind(`p${i}`, `p${i}@example.org`).run();
  assert.equal((await backup(ask(db))).rows.people, 620);
});

test('a save in the middle of a copy is in it whole, never in part', async () => {
  const db = testDatabase();
  db.exec("INSERT INTO answers (id, created_at, updated_at) VALUES ('gate', '2026-12-01', '2026-12-01')");
  let saved = false;
  const copy = await backup(async (statements) => {
    const answer = await ask(db)(statements);
    // Right after the size of each table is read, staff publish a new version of an answer.
    if (!saved && statements.some((s) => s.includes('MAX(rowid)'))) {
      saved = true;
      db.exec(`INSERT INTO answer_versions (id, answer_id, save_id, question, topic, body, how, at, actor) VALUES (9, 'gate', 's', 'Who opens the gate?', 'Home', 'The manager.', 'typed', '2026-12-02', 'desk@example.org');
        UPDATE answers SET live_version = 9 WHERE id = 'gate'`);
    }
    return answer;
  });
  assert.match(copy.sql, /INSERT INTO "answers" .* 'gate', 9,/);
  assert.equal(copy.rows.answer_versions, 1, 'the version the answer points at is there too');
});

test('records that never hold still are not saved as a copy', async () => {
  const db = testDatabase();
  let n = 0;
  const busy = backup(async (statements) => {
    db.exec(`INSERT INTO people (id, email) VALUES ('p${++n}', 'p${n}@example.org')`);
    return ask(db)(statements);
  });
  await assert.rejects(busy, /kept changing/);
});

test('no statement in a backup is longer than D1 takes', () => {
  const statements = rowSql('t', { rowid: 7, id: 7, a: "'".repeat(150_000), b: `${'🏡'.repeat(60_000)}${'漢'.repeat(60_000)}\0${'漢'.repeat(60_000)}`, c: null, d: 1.5 });
  for (const s of statements) assert.ok(Buffer.byteLength(s) < 100_000, String(Buffer.byteLength(s)));
  assert.match(statements[0], /^INSERT INTO "t" \(rowid, "id", "a", "b", "c", "d"\) VALUES \(7, 7, '', '', NULL, 1\.5\);$/);
  assert.deepEqual(rowSql('t', { rowid: 1, a: 'x\0y' }), ["INSERT INTO \"t\" (rowid, \"a\") VALUES (1, CAST(X'780079' AS TEXT));"]);
});

test('a backup lists the files to copy, without the ones that were removed', async () => {
  const db = testDatabase();
  db.exec(`INSERT INTO requests (id, kind, tracking_hash, title, body) VALUES ('M-0001', 'maintenance', 'h', 'Gate', 'Stuck');
    INSERT INTO request_files (id, request_id, added_by, kind, content_type, bytes, sha256, created_at) VALUES ('f_1', 'M-0001', 'requester', 'photo', 'image/jpeg', 1, 's', '2026-12-01'), ('f_2', 'M-0001', 'requester', 'photo', 'image/jpeg', 1, 's', '2026-12-01');
    UPDATE request_files SET removed_at = '2026-12-02' WHERE id = 'f_2';
    INSERT INTO mail_threads (id, key, office, subject, who, started_at, last_at) VALUES (1, 'k', 'secretary', 'The gate', 'Jane', '2026-12-01', '2026-12-01');
    INSERT INTO mail_messages (thread_id, direction, sender, sender_email, subject, stored, at) VALUES (1, 'in', 'Jane', 'jane@example.org', 'The gate', 'mail/2026/12/a.eml', '2026-12-01'), (1, 'out', 'Robin', 'secretary@example.org', 'Re: The gate', NULL, '2026-12-01');`);
  assert.deepEqual((await backup(ask(db))).files, ['requests/M-0001/f_1', 'mail/2026/12/a.eml'], 'and the email the board was sent, as it came');
});
