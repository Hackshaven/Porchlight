// Answers from the manager, and the photos and PDFs that came with them, such as a signed contract.
// The board writes down an answer that came by email. A manager who signs in writes a reply instead,
// which is kept apart: the manager sees only that, and never what the board wrote down.
// Files are checked and cleaned the way the ones sent with requests are (files.ts), and live in the
// same private bucket. Only staff can open them. See docs/reports.md.

import type { Database } from './db.ts';
import { FILE_ID, FILE_LIMITS, prepareFiles, type FileKind, type FileStore, type PreparedFile } from './files.ts';
import { base64url } from './requests.ts';
import { stamp } from './signin.ts';
import { tidyQuestion } from './reports.ts';

/** Most files one question holds. */
export const FILES_PER_QUESTION = 12;
const NAME_MAX = 80;

export interface QuestionFile {
  id: string;
  question_id: number;
  name: string;
  kind: FileKind;
  content_type: string;
  bytes: number;
  created_at: string;
  created_by: string;
  /** 1 when the manager sent it. */
  from_reply: number;
}

export const questionFileKey = (questionId: number, fileId: string) => `questions/${questionId}/${fileId}`;

/** A file's own name without its folder and ending, or "PDF" or "Photo" when it has none. */
export function tidyName(name: string, kind: FileKind): string {
  const base = name.split(/[\\/]/).pop()!.replace(/\.[A-Za-z0-9]{1,5}$/, '');
  // Control and direction marks could make a name look like something else.
  const clean = base.replace(/[\p{Cc}\p{Cf}]/gu, '').replace(/[\s_]+/g, ' ').trim();
  return [...clean].slice(0, NAME_MAX).join('').trim() || (kind === 'pdf' ? 'PDF' : 'Photo');
}

const SHOWN = 'id, question_id, name, kind, content_type, bytes, created_at, created_by, from_reply';

/** The files of these questions that haven't been removed, oldest first. */
export async function questionFiles(db: Database, ids: number[]): Promise<QuestionFile[]> {
  if (!ids.length) return [];
  return (await db
    .prepare(`SELECT ${SHOWN} FROM board_question_files WHERE removed_at IS NULL AND question_id IN (SELECT value FROM json_each(?)) ORDER BY created_at, rowid`)
    .bind(JSON.stringify(ids))
    .all<QuestionFile>()).results;
}

export async function findQuestionFile(db: Database, questionId: number, fileId: string): Promise<QuestionFile | null> {
  if (!FILE_ID.test(fileId)) return null;
  return db.prepare(`SELECT ${SHOWN} FROM board_question_files WHERE id = ? AND question_id = ? AND removed_at IS NULL`).bind(fileId, questionId).first<QuestionFile>();
}

export interface Answer {
  text: string;
  files: File[];
  /** Keeps the question on the list of ones still to be answered, for when only part has come. */
  waiting: boolean;
  /** Whether the manager wrote it, on their own page. Then it's for the board to read, and only a question that is still out takes one. */
  reply?: boolean;
}

/** The questions a reply can go to. */
const OUT = "status = 'asked' AND asked_on IS NOT NULL";

/**
 * Saves an answer, the files that came with it, or both. Returns the problems, or [] when saved: the
 * files and the answer are saved together or not at all.
 */
export async function answerQuestion(db: Database, store: FileStore | undefined, id: number, answer: Answer, actor: string, now = new Date()): Promise<string[]> {
  const text = tidyQuestion(answer.text);
  const chosen = store ? answer.files : [];
  const takes = answer.reply ? OUT : '1';
  const isOpen = async () => Boolean(await db.prepare(`SELECT id FROM board_questions WHERE id = ? AND ${takes}`).bind(id).first());
  const closed = [answer.reply ? "The board isn't waiting for an answer to that one any more, so nothing was saved." : "That question isn't on the list any more."];
  if (!(await isOpen())) return closed;
  const held = await questionFiles(db, [id]);
  const already = held.length;
  const empty = [store ? 'Write an answer or choose a file.' : 'Write an answer.'];
  if (!text && !chosen.length && !held.some((f) => !answer.reply || f.from_reply)) return empty;
  const full = [`A question can hold up to ${FILES_PER_QUESTION} files. Remove one first.`];
  if (already + chosen.length > FILES_PER_QUESTION) return full;
  const { files, problems } = chosen.length ? await prepareFiles(chosen) : { files: [] as PreparedFile[], problems: [] };
  if (problems.length) return problems;

  const at = stamp(now);
  const rows: Array<Record<string, unknown> & { id: string }> = [];
  const undo = () => Promise.all(rows.map((r) => store!.delete(questionFileKey(id, r.id)).catch(() => {})));
  try {
    for (const [i, f] of files.entries()) {
      const fileId = `f_${base64url(crypto.getRandomValues(new Uint8Array(12)))}`;
      await store!.put(questionFileKey(id, fileId), f.bytes, { httpMetadata: { contentType: f.contentType } });
      rows.push({ id: fileId, name: tidyName(chosen[i].name || '', f.kind), kind: f.kind, type: f.contentType, bytes: f.bytes.length, sha256: f.sha256 });
    }
    // The room is counted again as the rows go in: someone else may have added files meanwhile.
    // Either all of them go in or none, and the answer is saved only if they did. One with no words
    // needs a file that is still there: the only one may have been taken away meanwhile.
    const [added, saved] = await db.batch<{ id: string }>([
      db.prepare(`INSERT INTO board_question_files (id, question_id, name, kind, content_type, bytes, sha256, created_at, created_by, from_reply)
        SELECT value ->> 'id', ?, value ->> 'name', value ->> 'kind', value ->> 'type', value ->> 'bytes', value ->> 'sha256', ?, ?, ? FROM json_each(?)
        WHERE (SELECT COUNT(*) FROM board_question_files WHERE question_id = ? AND removed_at IS NULL) + ? <= ?
          AND EXISTS (SELECT 1 FROM board_questions WHERE id = ? AND ${takes}) ORDER BY key RETURNING id`)
        .bind(id, at, actor, answer.reply ? 1 : 0, JSON.stringify(rows), id, rows.length, FILES_PER_QUESTION, id),
      // A reply leaves `updated_at` alone: that says when the board last went through its questions.
      db.prepare(`UPDATE board_questions SET ${answer.reply ? 'reply_done = NOT ?, reply = ?, reply_at = ?, reply_by = ?' : "status = CASE WHEN ? THEN status ELSE 'answered' END, answer = ?, updated_at = ?, updated_by = ?"}
        WHERE id = ? AND ${takes} AND (? = 0 OR EXISTS (SELECT 1 FROM board_question_files WHERE id = ?))
          AND (? <> '' OR EXISTS (SELECT 1 FROM board_question_files WHERE question_id = ? AND removed_at IS NULL${answer.reply ? ' AND from_reply' : ''})) RETURNING id`)
        .bind(answer.waiting ? 1 : 0, text || null, at, actor, id, rows.length, rows[0]?.id ?? '', text, id),
    ]);
    if (added.results.length === rows.length && saved.results.length) return [];
  } catch (err) {
    await undo();
    throw err;
  }
  await undo();
  // The board may have settled it while the files were on their way.
  if (!(await isOpen())) return closed;
  return rows.length ? full : empty;
}

const logRemoval = (db: Database, key: string, actor: string, at: string) =>
  db.prepare('INSERT INTO audit_log (at, actor, action, target) VALUES (?, ?, ?, ?)').bind(at, actor, 'file:remove', key);

/** A reply that was only files isn't one any more when the last of them goes. */
const unanswer = (db: Database, questionId: number) =>
  db.prepare(`UPDATE board_questions SET reply_done = 0 WHERE id = ? AND reply_done AND COALESCE(reply, '') = ''
    AND NOT EXISTS (SELECT 1 FROM board_question_files WHERE question_id = ? AND from_reply AND removed_at IS NULL)`).bind(questionId, questionId);

/**
 * Removes a file and its stored copy. The copy goes first: if either step fails the file stays on the
 * page, and removing it again finishes the job. An answer that was only files goes back to waiting
 * when the last one goes.
 */
export async function removeQuestionFile(db: Database, store: FileStore, questionId: number, fileId: string, actor: string, now = new Date()): Promise<void> {
  if (!(await findQuestionFile(db, questionId, fileId))) return;
  const key = questionFileKey(questionId, fileId);
  await store.delete(key);
  const at = stamp(now);
  await db.batch([
    db.prepare('UPDATE board_question_files SET removed_at = ?, removed_by = ? WHERE id = ? AND removed_at IS NULL').bind(at, actor, fileId),
    logRemoval(db, key, actor, at),
    db.prepare(`UPDATE board_questions SET status = 'asked', updated_at = ?, updated_by = ? WHERE id = ? AND status = 'answered' AND COALESCE(answer, '') = '' AND COALESCE(reply, '') = ''
      AND NOT EXISTS (SELECT 1 FROM board_question_files WHERE question_id = ? AND removed_at IS NULL)`).bind(at, actor, questionId, questionId),
    unanswer(db, questionId),
  ]);
}

/**
 * The same for the manager, who can take away only what they sent, and only while the question is still
 * out. The board may be settling it at that moment, so here the page lets go of the file first, in one
 * step with that check. If the stored copy can't be deleted the file comes back, and a reply that was
 * only files waits until the manager sends it again. False when the file wasn't theirs to take away.
 */
export async function removeReplyFile(db: Database, store: FileStore, questionId: number, fileId: string, actor: string, now = new Date()): Promise<boolean> {
  const at = stamp(now);
  const [gone] = await db.batch<{ id: string }>([
    db.prepare(`UPDATE board_question_files SET removed_at = ?, removed_by = ? WHERE id = ? AND question_id = ? AND from_reply AND removed_at IS NULL
      AND EXISTS (SELECT 1 FROM board_questions WHERE id = ? AND ${OUT}) RETURNING id`).bind(at, actor, fileId, questionId, questionId),
    unanswer(db, questionId),
  ]);
  // Pressed twice, it has already gone.
  if (!gone.results.length) return !(await findQuestionFile(db, questionId, fileId));
  const key = questionFileKey(questionId, fileId);
  try {
    await store.delete(key);
  } catch (err) {
    await db.prepare('UPDATE board_question_files SET removed_at = NULL, removed_by = NULL WHERE id = ?').bind(fileId).run();
    throw err;
  }
  await logRemoval(db, key, actor, at).run();
  return true;
}

/** What the file box says it takes, for the manager and for the board. */
export const REPLY_FILES_HINT = `Optional. Up to ${FILE_LIMITS.perSend} at a time, ${FILE_LIMITS.eachBytes / 1_000_000} MB each. Leave out pages about owners.`;
export const FILES_HINT = `${REPLY_FILES_HINT} This is a copy, so keep the original with the board's other records too.`;
