// Photos and PDFs that staff keep with something in the board room: a project, a contract, something
// on the Money pages, what owners get each year, or a request to see records. A link to a document kept
// somewhere else goes in the record's own "links" box, as before. Files are checked and cleaned the way
// the ones sent with requests are (files.ts) and live in the same private bucket. A file's address is
// under the address of the page it's on, so a role that can't open the page can't open the file.
// Nothing here renders HTML. See docs/board.md#files.

import type { Database } from './db.ts';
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

const SHOWN = 'id, record_id, name, kind, content_type, bytes, stored, created_at, created_by';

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
 * or null for a new one. `save` gives back the id once it has saved, or the problems.
 */
export async function saveWithFiles(db: Database, site: FileSite, form: FormData, record: ChangeKind, id: string | null, actor: string, now: Date, save: () => Promise<{ id?: string; problems?: string[] }>): Promise<Saved> {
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
  const held = id === null ? 0 : (await boardFiles(db, record, [id])).length;
  if (held + chosen.length > FILES_PER_RECORD) return refused([`This can hold up to ${FILES_PER_RECORD} files${held ? `, and has ${held}. Remove some first` : ''}.`]);
  const { files, problems } = await prepareFiles(chosen);
  if (problems.length) return refused(problems);

  const rows: Array<{ id: string; name: string; kind: FileKind; type: string; bytes: number; sha256: string; stored: string }> = [];
  const forget = (some: typeof rows) => Promise.all(some.map((r) => store.delete(r.stored).catch(() => {})));
  try {
    for (const [i, f] of files.entries()) {
      // The same file chosen twice is one file.
      if (rows.some((r) => r.sha256 === f.sha256)) continue;
      const row = { id: newId(), name: tidyName(chosen[i].name || '', f.kind), kind: f.kind, type: f.contentType, bytes: f.bytes.length, sha256: f.sha256, stored: '' };
      row.stored = `board/${row.id}`;
      await store.put(row.stored, f.bytes, { httpMetadata: { contentType: f.contentType } });
      rows.push(row);
    }
  } catch (err) {
    await forget(rows);
    site.log({ event: 'files', step: 'store-failed', about: record, reason: errorCode(err) });
    return refused(["The files couldn't be saved just now, so nothing was. Try again in a minute."], 503);
  }

  let kept: Set<string>;
  let saved: { id?: string; problems?: string[] };
  try {
    saved = await save();
    kept = saved.id === undefined ? new Set() : await addRows(db, { record, id: saved.id }, rows, actor, now);
  } catch (err) {
    await forget(rows);
    throw err;
  }
  // Without a saved record there are no rows. One that is already there, as when Save is pressed twice, isn't added again.
  await forget(rows.filter((r) => !kept.has(r.id)));
  if (saved.id === undefined) return refused(saved.problems || []);
  site.log({ event: 'files', step: 'saved', about: record, count: kept.size });
  return { id: saved.id, problems: [], status: 200 };
}

/** Writes the rows of stored files and a line in the history for each. Gives back the ids that went in. */
async function addRows(db: Database, at: FiledWith, rows: Array<{ id: string }>, actor: string, now: Date): Promise<Set<string>> {
  const when = stamp(now);
  const [added] = await db.batch<{ id: string }>([
    db.prepare(`INSERT INTO board_files (id, record, record_id, name, kind, content_type, bytes, sha256, stored, created_at, created_by)
        SELECT value ->> 'id', ?, ?, value ->> 'name', value ->> 'kind', value ->> 'type', value ->> 'bytes', value ->> 'sha256', value ->> 'stored', ?, ? FROM json_each(?)
        WHERE NOT EXISTS (SELECT 1 FROM board_files f WHERE f.record = ? AND f.record_id = ? AND f.removed_at IS NULL AND f.sha256 = value ->> 'sha256') ORDER BY key RETURNING id`)
      .bind(at.record, at.id, when, actor, JSON.stringify(rows), at.record, at.id),
    db.prepare(`INSERT INTO board_changes (kind, item_id, at, actor, what, field, new)
        SELECT record, record_id, ?, ?, 'changed', '${FILE_CHANGE}', name FROM board_files WHERE id IN (SELECT value ->> 'id' FROM json_each(?)) ORDER BY rowid`)
      .bind(when, actor, JSON.stringify(rows)),
  ]);
  return new Set(added.results.map((r) => r.id));
}

/** Keeps a record's files with another one too, such as next year's bylaws with last year's. Both share the stored copy. */
export async function carryFiles(db: Database, from: FiledWith, to: FiledWith, actor: string, now = new Date()): Promise<void> {
  const files = await boardFiles(db, from.record, [from.id]);
  if (!files.length) return;
  const rows = files.map((f) => ({ id: newId(), from: f.id }));
  const when = stamp(now);
  await db.batch([
    // One that was removed a moment ago stays behind, since its copy is gone.
    db.prepare(`INSERT INTO board_files (id, record, record_id, name, kind, content_type, bytes, sha256, stored, created_at, created_by)
        SELECT j.value ->> 'id', ?, ?, f.name, f.kind, f.content_type, f.bytes, f.sha256, f.stored, ?, ? FROM json_each(?) j JOIN board_files f ON f.id = j.value ->> 'from'
        WHERE f.removed_at IS NULL ORDER BY j.key`)
      .bind(to.record, to.id, when, actor, JSON.stringify(rows)),
    db.prepare(`INSERT INTO board_changes (kind, item_id, at, actor, what, field, new)
        SELECT record, record_id, ?, ?, 'changed', '${FILE_CHANGE}', name FROM board_files WHERE id IN (SELECT value ->> 'id' FROM json_each(?)) ORDER BY rowid`)
      .bind(when, actor, JSON.stringify(rows)),
  ]);
}

/** Gives a file another name. An empty one, or the same one, changes nothing. */
export async function renameBoardFile(db: Database, at: FiledWith, fileId: string, name: string, actor: string, now = new Date()): Promise<void> {
  const file = await findBoardFile(db, at, fileId);
  const next = [...name.replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim()].slice(0, NAME_MAX).join('').trim();
  if (!file || !next || next === file.name) return;
  await db.batch([
    db.prepare(`INSERT INTO board_changes (kind, item_id, at, actor, what, field, old, new)
        SELECT record, record_id, ?, ?, 'changed', '${FILE_CHANGE}', name, ? FROM board_files WHERE id = ? AND name = ? AND removed_at IS NULL`).bind(stamp(now), actor, next, file.id, file.name),
    db.prepare('UPDATE board_files SET name = ? WHERE id = ? AND name = ? AND removed_at IS NULL').bind(next, file.id, file.name),
  ]);
}

/**
 * Takes a file off a record, and deletes the stored copy unless another year still uses it. The page
 * lets go of it first, in one step with that check. If the copy can't be deleted the file comes back.
 */
export async function removeBoardFile(db: Database, store: FileStore, at: FiledWith, fileId: string, actor: string, now = new Date()): Promise<void> {
  const file = await findBoardFile(db, at, fileId);
  if (!file) return;
  const when = stamp(now);
  const [gone, others] = await db.batch<{ id: string }>([
    db.prepare('UPDATE board_files SET removed_at = ?, removed_by = ? WHERE id = ? AND removed_at IS NULL RETURNING id').bind(when, actor, file.id),
    db.prepare('SELECT id FROM board_files WHERE stored = ? AND removed_at IS NULL LIMIT 1').bind(file.stored),
  ]);
  // Pressed twice, it has already gone.
  if (!gone.results.length) return;
  if (!others.results.length) {
    try {
      await store.delete(file.stored);
    } catch (err) {
      await db.prepare('UPDATE board_files SET removed_at = NULL, removed_by = NULL WHERE id = ?').bind(file.id).run();
      throw err;
    }
  }
  await db.batch([
    db.prepare(`INSERT INTO board_changes (kind, item_id, at, actor, what, field, old) VALUES (?, ?, ?, ?, 'changed', '${FILE_CHANGE}', ?)`).bind(at.record, at.id, when, actor, file.name),
    db.prepare('INSERT INTO audit_log (at, actor, action, target) VALUES (?, ?, ?, ?)').bind(when, actor, 'file:remove', file.stored),
  ]);
}
