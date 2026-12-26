// The addresses of the files kept with things in the board room (board-files.ts): each is under its
// record's own page. board-routes.ts has read the form and checked who's asking before this runs, and a
// role that can't open the page never gets here.

import type { Database } from './db.ts';
import type { Pack } from './types.ts';
import type { BoardHttp } from './board-routes.ts';
import type { BoardContext } from './pages-board.ts';
import { findBoardFile, removeBoardFile, renameBoardFile, type FiledWith } from './board-files.ts';
import { DISCLOSURE } from './disclosures.ts';
import { listMoney } from './money-records.ts';
import { errorCode } from './notices.ts';
import { getRecords, stillShared } from './records.ts';
import { sharedOnly } from './roles.ts';

const BOARD = '/desk/board';
const FILE = /^(\/desk\/board\/.+)\/f\/(f_[A-Za-z0-9_-]{16})$/;

/** The pages whose form can bring files: each record's own page, and the one that adds it. */
export const takesFiles = (path: string): boolean =>
  /^\/desk\/board\/(?:(?:projects|calendar|contracts|money\/insurance|money\/accounts|records\/requests|records\/(?:19|20)\d\d)\/[^/]+|money\/reserves\/[^/]+(?:\/work\/[^/]+)?)$/.test(path);

/** The record a page is about, or null for any other page. */
async function recordAt(db: Database, pack: Pack, page: string): Promise<FiledWith | null> {
  const [, part, rest] = /^\/([a-z]+)\/(.+)$/.exec(page.slice(BOARD.length)) || [];
  if (!part) return null;
  let id: string;
  try {
    id = decodeURIComponent(rest);
  } catch {
    return null;
  }
  const number = /^[1-9]\d{0,9}$/;
  if (part === 'projects') return { record: 'project', id };
  if (part === 'calendar') return { record: 'date', id };
  if (part === 'contracts') return number.test(id) ? { record: 'contract', id } : null;
  if (part === 'money' && pack.board?.reports) {
    if (id.startsWith('accounts/')) {
      // An account's page is named by its code in the report, whatever the case.
      const code = id.slice('accounts/'.length).toLowerCase();
      const row = (await listMoney(db, 'account')).find((a) => a.code.toLowerCase() === code);
      return row ? { record: 'account', id: String(row.id) } : null;
    }
    const [, fund, work, cover] = /^(?:reserves\/(\d+)(?:\/work\/(\d+))?|insurance\/(\d+))$/.exec(id) || [];
    return cover ? { record: 'cover', id: cover } : work ? { record: 'work', id: work } : fund ? { record: 'fund', id: fund } : null;
  }
  if (part === 'records' && pack.board?.records) {
    if (id.startsWith('requests/')) return number.test(id.slice('requests/'.length)) ? { record: 'records', id: id.slice('requests/'.length) } : null;
    return /^\d{4}\/[a-z0-9-]+$/.test(id) ? { record: DISCLOSURE, id } : null;
  }
  return null;
}

export async function fileRoutes(form: FormData | null, path: string, db: Database, pack: Pack, ctx: BoardContext, http: BoardHttp, now: Date): Promise<Response | null> {
  const [, page, fileId] = FILE.exec(path) || [];
  const at = page ? await recordAt(db, pack, page) : null;
  if (!at) return null;
  const file = await findBoardFile(db, at, fileId);
  // A request that was sent to only the board stays hidden from a role that leaves those out, and so do its files.
  const limited = at.record === 'records' && Boolean(ctx.user && sharedOnly(ctx.user));
  const hidden = async () => at.record === 'records' && !(await getRecords(db, Number(at.id), limited));
  const only = limited ? stillShared(at.id) : undefined;
  if (await hidden()) return http.notFound();
  if (!form) {
    if (!file) return http.notFound();
    const sent = await http.sendFile(file.stored, file, file.name);
    // Asked again: the board may have kept its request to itself while the file was fetched.
    return (await hidden()) ? http.notFound() : sent;
  }
  const step = String(form.get('form-action') || '');
  if (step === 'rename') await renameBoardFile(db, at, fileId, String(form.get('name') || ''), ctx.staff, now, only);
  else if (step === 'remove') {
    if (!http.files) return http.refused(503, "Files can't be removed right now.");
    try {
      await removeBoardFile(db, http.files, at, fileId, ctx.staff, now, only);
    } catch (err) {
      http.log({ event: 'files', step: 'remove-failed', about: at.record, reason: errorCode(err) });
      return http.refused(503, "That file couldn't be removed just now, so it's still there. Go back and try again in a minute.");
    }
  } else return http.refused(400, 'That form could not be read.');
  return http.redirect(`${page}?saved=1`);
}
