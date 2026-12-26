// Photos and PDFs that staff keep with something in the board room: a project, a contract, something
// on the Money pages, what owners get each year, or a request to see records. A link to a document kept
// somewhere else goes in the record's own "links" box, as before. Files are checked and cleaned the way
// the ones sent with requests are (files.ts) and live in the same private bucket. A file's address is
// under the address of the page it's on, so a role that can't open the page can't open the file.
// Nothing here renders HTML. See docs/board.md#files.

import type { Database, Statement } from './db.ts';
import { FILE_CHANGE, STALE_EDIT, type ChangeKind } from './board.ts';
import { chosenFiles, FILE_ID, prepareFiles, type FileKind, type FileStore } from './files.ts';
import { errorCode } from './notices.ts';
import { tidyName } from './question-files.ts';
import { base64url } from './requests.ts';
import { stamp } from './signin.ts';

/** Most files one record holds. */
export const FILES_PER_RECORD = 12;
/** The box's name in a form. The dash keeps it apart from a community's own columns. */
export const FILES_BOX = 'form-files';
const NAME_MAX = 80;

/** What a file is kept with, named as in the history (board_changes). */
export interface FiledWith {
  record: ChangeKind;
  id: string;
}

export interface BoardFile {
  id: string;
  record_id: string;
  name: string;
  kind: FileKind;
  content_type: string;
  bytes: number;
  sha256: string;
  /** Its key in the bucket. */
  stored: string;
  created_at: string;
  created_by: string;
}

/** What saving needs from the site. */
export interface FileSite {
  /** Where files are kept. Without it, forms take none. */
  files?: FileStore;
  log(data: Record<string, unknown>): void;
}

const SHOWN = 'id, record_id, name, kind, content_type, bytes, sha256, stored, created_at, created_by';

/** The files of these records that haven't been removed, oldest first. */
export async function boardFiles(db: Database, record: ChangeKind, ids: string[]): Promise<BoardFile[]> {
  if (!ids.length) return [];
  return (await db
    .prepare(`SELECT ${SHOWN} FROM board_files WHERE record = ? AND removed_at IS NULL AND record_id IN (SELECT value FROM json_each(?)) ORDER BY created_at, rowid`)
    .bind(record, JSON.stringify(ids))
    .all<BoardFile>()).results;
}

/** The same, for each record that has any. */
export async function filesByRecord(db: Database, record: ChangeKind, ids: string[]): Promise<Map<string, BoardFile[]>> {
  const out = new Map<string, BoardFile[]>();
  for (const f of await boardFiles(db, record, ids)) out.set(f.record_id, [...(out.get(f.record_id) || []), f]);
  return out;
}

export async function findBoardFile(db: Database, at: FiledWith, fileId: string): Promise<BoardFile | null> {
  if (!FILE_ID.test(fileId)) return null;
  return db.prepare(`SELECT ${SHOWN} FROM board_files WHERE id = ? AND record = ? AND record_id = ? AND removed_at IS NULL`).bind(fileId, at.record, at.id).first<BoardFile>();
}

/** What a spreadsheet says under Documents: the links, then the names of the files kept here. */
export const documentsText = (links: string | null | undefined, files: BoardFile[] = []): string => [links || '', ...files.map((f) => `${f.name} (${f.kind === 'pdf' ? 'PDF' : 'photo'} in the board room)`)].filter(Boolean).join('\n');

const newId = () => `f_${base64url(crypto.getRandomValues(new Uint8Array(12)))}`;

const CHOOSE_AGAIN = 'Choose the files again too. Browsers let go of them when a form comes back with a problem.';

/** What to add to a form's other problems when it had files, since the browser won't send them again by itself. */
export const chooseAgain = (site: FileSite, form: FormData): string[] => (site.files && chosenFiles(form, FILES_BOX).length ? [CHOOSE_AGAIN] : []);

/** Files that are stored and wait to be listed with a record. `from` is the listed file that one shares its copy with. */
interface NewRow {
  id: string;
  name: string;
  kind: FileKind;
  type: string;
  bytes: number;
  sha256: string;
  stored: string;
  from?: string;
}

/**
 * A form's files, for the function that saves its record. It puts these two in the same batch as its own
 * statements, so the record, its files and its history are saved together or not at all.
 */
export interface Along {
  /**
   * Lists the files with the record that `at` finds. `at` is a query for that record's id, as text. It finds
   * nothing when someone else saved the record since, and then no file is listed.
   */
  keep(at: { sql: string; values: unknown[] }): Statement;
  /** A line in the history for each file that was listed. It goes after `keep`. */
  told: Statement;
}

function along(db: Database, record: ChangeKind, rows: NewRow[], actor: string, now: Date): Along {
  const [when, list] = [stamp(now), JSON.stringify(rows)];
  return {
    // Two forms can add files at once. Where that makes too many the name comes out empty, which the table refuses, and nothing in the batch is saved.
    keep: (at) =>
      db.prepare(`WITH at (id) AS (${at.sql}),
          held AS (SELECT f.sha256 FROM board_files f JOIN at ON at.id = f.record_id WHERE f.record = ? AND f.removed_at IS NULL)
        INSERT INTO board_files (id, record, record_id, name, kind, content_type, bytes, sha256, stored, created_at, created_by)
        SELECT j.value ->> 'id', ?, at.id,
          CASE WHEN (SELECT COUNT(*) FROM (SELECT sha256 FROM held UNION SELECT value ->> 'sha256' FROM json_each(?))) <= ${FILES_PER_RECORD} THEN j.value ->> 'name' END,
          j.value ->> 'kind', j.value ->> 'type', j.value ->> 'bytes', j.value ->> 'sha256', j.value ->> 'stored', ?, ?
        FROM at, json_each(?) j
        WHERE j.value ->> 'sha256' NOT IN (SELECT sha256 FROM held)
          AND (j.value ->> 'from' IS NULL OR EXISTS (SELECT 1 FROM board_files f WHERE f.id = j.value ->> 'from' AND f.removed_at IS NULL))
        ORDER BY j.key`)
        .bind(...at.values, record, record, list, when, actor, list),
    told: db.prepare(`INSERT INTO board_changes (kind, item_id, at, actor, what, field, new)
        SELECT record, record_id, ?, ?, 'changed', '${FILE_CHANGE}', name FROM board_files WHERE id IN (SELECT value ->> 'id' FROM json_each(?)) ORDER BY rowid`)
      .bind(when, actor, list),
  };
}

/** Last year's files, to list with this year's record too, such as the bylaws. Both share the stored copy. One that is removed meanwhile stays behind. */
export async function carryFiles(db: Database, from: FiledWith, actor: string, now = new Date()): Promise<Along | undefined> {
  const files = await boardFiles(db, from.record, [from.id]);
  return files.length ? along(db, from.record, files.map((f) => ({ id: newId(), name: f.name, kind: f.kind, type: f.content_type, bytes: f.bytes, sha256: f.sha256, stored: f.stored, from: f.id })), actor, now) : undefined;
}

export interface Saved {
  /** The record's id. Missing when nothing was saved. */
  id?: string;
  problems: string[];
  /** The status for a page that shows the problems. */
  status: number;
}

/**
 * Saves a record with `save`, and the files its form brought. The files are checked and stored first, so
 * a bad one stops the save, and a save that didn't happen leaves no files behind. `id` is the record's,
 * or null for a new one. `save` saves the record and what it's given along with it, and gives back the
 * id once it has, or the problems.
 */
export async function saveWithFiles(db: Database, site: FileSite, form: FormData, record: ChangeKind, id: string | null, actor: string, now: Date, save: (files?: Along) => Promise<{ id?: string; problems?: string[] }>): Promise<Saved> {
  const statusOf = (problems: string[]) => (problems.includes(STALE_EDIT) ? 409 : 422);
  const store = site.files;
  const chosen = store ? chosenFiles(form, FILES_BOX) : [];
  if (!store || !chosen.length) {
    const { id: saved, problems = [] } = await save();
    return { id: saved, problems, status: statusOf(problems) };
  }
  const refused = (problems: string[], status = statusOf(problems)): Saved => {
    site.log({ event: 'files', step: status === 503 ? 'save-failed' : 'refused', about: record, count: chosen.length });
    return { problems: [...problems, CHOOSE_AGAIN], status };
  };
  const { files, problems } = await prepareFiles(chosen);
  if (problems.length) return refused(problems);
  // The same file chosen twice is one file, and one that is already here isn't added again.
  const heldNow = async () => new Set(id === null ? [] : (await boardFiles(db, record, [id])).map((f) => f.sha256));
  const tooMany = (held: Set<string>): string[] =>
    new Set([...held, ...files.map((f) => f.sha256)]).size > FILES_PER_RECORD ? [`This can hold up to ${FILES_PER_RECORD} files${held.size ? `, and has ${held.size}. Remove some first` : ''}.`] : [];
  const held = await heldNow();
  const over = tooMany(held);
  if (over.length) return refused(over);

  const rows: NewRow[] = [];
  const forget = (some: NewRow[]) => Promise.all(some.map((r) => store.delete(r.stored).catch(() => {})));
  try {
    for (const [i, f] of files.entries()) {
      if (held.has(f.sha256) || rows.some((r) => r.sha256 === f.sha256)) continue;
      const row = { id: newId(), name: tidyName(chosen[i].name || '', f.kind), kind: f.kind, type: f.contentType, bytes: f.bytes.length, sha256: f.sha256, stored: '' };
      row.stored = `board/${row.id}`;
      // Counted before it's stored, so it's tidied up even when the store's answer is what got lost.
      rows.push(row);
      await store.put(row.stored, f.bytes, { httpMetadata: { contentType: f.contentType } });
    }
  } catch (err) {
    await forget(rows);
    site.log({ event: 'files', step: 'store-failed', about: record, reason: errorCode(err) });
    return refused(["The files couldn't be saved just now, so nothing was. Try again in a minute."], 503);
  }

  // The database's answer can get lost after it has saved. So a copy goes only when its file surely isn't listed.
  const tidyUp = async (): Promise<number> => {
    if (!rows.length) return 0;
    const listed = await listedIds(db, rows).catch(() => null);
    if (listed) await forget(rows.filter((r) => !listed.has(r.id)));
    return listed ? listed.size : rows.length;
  };
  let saved: { id?: string; problems?: string[] };
  try {
    saved = await save(rows.length ? along(db, record, rows, actor, now) : undefined);
  } catch (err) {
    const listed = await tidyUp();
    // Another form filled the space while these were going up.
    const full = listed ? [] : tooMany(await heldNow());
    if (full.length) return refused(full);
    throw err;
  }
  const count = await tidyUp();
  if (saved.id === undefined) return refused(saved.problems || []);
  site.log({ event: 'files', step: 'saved', about: record, count });
  return { id: saved.id, problems: [], status: 200 };
}

async function listedIds(db: Database, rows: NewRow[]): Promise<Set<string>> {
  const found = await db.prepare('SELECT id FROM board_files WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(rows.map((r) => r.id))).all<{ id: string }>();
  return new Set(found.results.map((r) => r.id));
}

/** What still has to hold when a file is changed, as SQL. For someone who can't see requests sent to only the board, that this isn't on one. */
export interface Condition {
  sql: string;
  values: unknown[];
}
const ALWAYS: Condition = { sql: '1', values: [] };

/** Gives a file another name. An empty one, or the same one, changes nothing. */
export async function renameBoardFile(db: Database, at: FiledWith, fileId: string, name: string, actor: string, now = new Date(), only = ALWAYS): Promise<void> {
  const file = await findBoardFile(db, at, fileId);
  const next = [...name.replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim()].slice(0, NAME_MAX).join('').trim();
  if (!file || !next || next === file.name) return;
  const same = `WHERE id = ? AND name = ? AND removed_at IS NULL AND ${only.sql}`;
  await db.batch([
    db.prepare(`INSERT INTO board_changes (kind, item_id, at, actor, what, field, old, new)
        SELECT record, record_id, ?, ?, 'changed', '${FILE_CHANGE}', name, ? FROM board_files ${same}`).bind(stamp(now), actor, next, file.id, file.name, ...only.values),
    db.prepare(`UPDATE board_files SET name = ? ${same}`).bind(next, file.id, file.name, ...only.values),
  ]);
}

/**
 * Takes a file off a record, and deletes the stored copy unless another year still uses it. The page
 * lets go of it first, in one step with its history and that check. If the copy can't be deleted the
 * file comes back.
 */
export async function removeBoardFile(db: Database, store: FileStore, at: FiledWith, fileId: string, actor: string, now = new Date(), only = ALWAYS): Promise<void> {
  const file = await findBoardFile(db, at, fileId);
  if (!file) return;
  const when = stamp(now);
  const there = `WHERE id = ? AND removed_at IS NULL AND ${only.sql}`;
  const [line, , , others] = await db.batch<{ id: number | string }>([
    db.prepare(`INSERT INTO board_changes (kind, item_id, at, actor, what, field, old)
        SELECT record, record_id, ?, ?, 'changed', '${FILE_CHANGE}', name FROM board_files ${there} RETURNING id`).bind(when, actor, file.id, ...only.values),
    db.prepare(`INSERT INTO audit_log (at, actor, action, target) SELECT ?, ?, 'file:remove', stored FROM board_files ${there}`).bind(when, actor, file.id, ...only.values),
    db.prepare(`UPDATE board_files SET removed_at = ?, removed_by = ? ${there}`).bind(when, actor, file.id, ...only.values),
    db.prepare('SELECT id FROM board_files WHERE stored = ? AND removed_at IS NULL LIMIT 1').bind(file.stored),
  ]);
  // Pressed twice, it has already gone. Then, or when another year uses the copy, there is nothing to delete.
  if (!line.results.length || others.results.length) return;
  try {
    await store.delete(file.stored);
  } catch (err) {
    await db.batch([
      db.prepare('UPDATE board_files SET removed_at = NULL, removed_by = NULL WHERE id = ?').bind(file.id),
      db.prepare('DELETE FROM board_changes WHERE id = ?').bind(line.results[0].id),
      db.prepare("INSERT INTO audit_log (at, actor, action, target) VALUES (?, ?, 'file:restore', ?)").bind(when, actor, file.stored),
    ]);
    throw err;
  }
}
