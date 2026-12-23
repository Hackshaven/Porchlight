// The addresses for each person's inbox and for what they filed, under /desk/board. board-routes.ts
// has read the form and checked who's asking before this runs. Every inbox query names that person.

import type { Database } from './db.ts';
import type { Pack } from './types.ts';
import type { BoardHttp } from './board-routes.ts';
import type { BoardContext } from './pages-board.ts';
import { getItem, isMeeting, listItems as listBoardItems, readDate, type BoardItem } from './board.ts';
import { forwardedFrom } from './intake-email.ts';
import {
  addItem, changeAddress, cleanItem, currentAddress, deleteItem, fileItem, findItem, getFiled, isKind, ITEM_MAX, listItems, moveFiled, readPlace, removeFiled, suggestPlace,
  type IntakeKind,
} from './intake.ts';
import { filedHref, filedPage, INBOX, inboxPage, itemPage, type AddValues } from './pages-intake.ts';
import { mayName } from './private-text.ts';
import { field, knownNames } from './report-routes.ts';
import { readTranscript } from './transcript.ts';

/** Names that stay in what staff file and in the minutes: the reports' list, and whoever leads a project. */
export async function boardNames(db: Database, pack: Pack): Promise<string[]> {
  const leads = (await listBoardItems(db, 'project')).map((p) => p.owner || '');
  return [...new Set([...(await knownNames(db, pack)), ...leads])].filter(Boolean);
}

/** The words of a text file chosen in a form, or a problem. Empty when none was chosen. */
export async function readTextFile(form: FormData, key: string): Promise<{ text: string; name: string; problem?: string }> {
  const file: unknown = form.get(key);
  if (!file || typeof file !== 'object' || !('text' in file) || !(file as File).size) return { text: '', name: '' };
  const { name } = file as File;
  const text = await (file as File).text();
  // A Word file or a PDF read as text is noise.
  if (text.includes('\u0000') || /^(?:PK|%PDF)/.test(text)) return { text: '', name, problem: `"${name}" isn't a text file. Export the transcript as plain text (.txt), or open it, copy the words and paste them.` };
  return { text: text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n'), name };
}

/** The meetings and projects something can be filed with. */
async function places(db: Database, pack: Pack): Promise<{ projects: BoardItem[]; dates: BoardItem[] }> {
  return { projects: await listBoardItems(db, 'project'), dates: (await listBoardItems(db, 'date')).filter((d) => d.on_date && isMeeting(pack, d)) };
}

async function inbox(form: FormData | null, url: URL, db: Database, pack: Pack, ctx: BoardContext, http: BoardHttp, now: Date): Promise<Response> {
  const show = async (problems: string[] = [], values: AddValues = {}, notice = '') =>
    http.page(inboxPage(pack, ctx, { base: http.intake, address: ctx.canAct ? await currentAddress(db, ctx.staff) : null, items: ctx.canAct ? await listItems(db, ctx.staff) : [] }, problems, values, notice), problems.length ? 422 : 200);
  if (!form) {
    const notices: Record<string, string> = { added: 'Added.', deleted: 'Deleted.', address: 'Your new address is ready.', off: 'The address is turned off.' };
    return show([], {}, notices[url.searchParams.get('done') || ''] || '');
  }
  const done = (what: string) => http.redirect(`${INBOX}?done=${what}`);
  switch (field(form, 'form-action')) {
    case 'address':
      if (!http.intake) return http.refused(503, "Forwarding isn't turned on for this site.");
      await changeAddress(db, ctx.staff, true, now);
      return done('address');
    case 'off':
      await changeAddress(db, ctx.staff, false, now);
      return done('off');
    case 'add': {
      const values = { title: field(form, 'title').trim(), text: field(form, 'text') };
      const file = await readTextFile(form, 'file');
      const text = (file.text || values.text).trim();
      if (file.problem) return show([file.problem], values);
      if (!text) return show(['Choose a text file, or paste some text.'], values);
      if (text.length > ITEM_MAX) return show([`That's more than ${ITEM_MAX.toLocaleString('en-US')} characters, about a four-hour meeting. Split it in two.`], file.text ? values : { title: values.title });
      const sent = forwardedFrom(text);
      const kind: IntakeKind = readTranscript(text) ? 'recording' : sent ? 'email' : 'notes';
      const title = values.title || file.name.replace(/\.\w+$/, '') || { recording: 'Recording', email: 'Email', notes: 'Notes' }[kind];
      const kept = await addItem(db, ctx.staff, { kind, title, sender: sent?.sender || null, sentOn: sent?.sentOn || readDate(title), text, via: 'added' }, now);
      return kept ? done('added') : show(['Your inbox is full. File or delete some of what is in it first.'], values);
    }
  }
  return http.refused(400, 'That form could not be read.');
}

async function oneItem(form: FormData | null, id: number, db: Database, pack: Pack, ctx: BoardContext, http: BoardHttp, now: Date): Promise<Response> {
  const item = ctx.canAct ? await findItem(db, ctx.staff, id) : null;
  if (!item) return http.notFound();
  const { projects, dates } = await places(db, pack);
  const known = await boardNames(db, pack);
  if (!form) {
    const cleaned = cleanItem(item, known);
    const place = suggestPlace(pack, item, projects, dates);
    return http.page(itemPage(pack, ctx, item, { ...cleaned, kind: item.kind, about: place ? `${place.kind}:${place.id}` : '' }, cleaned.unsure || mayName(`${cleaned.title}\n${cleaned.text}`, known), projects, dates));
  }
  const action = field(form, 'form-action');
  if (action === 'delete') {
    await deleteItem(db, ctx.staff, id);
    return http.redirect(`${INBOX}?done=deleted`);
  }
  if (action !== 'file') return http.refused(400, 'That form could not be read.');
  const kind = field(form, 'kind');
  const typed = { title: field(form, 'title').trim(), sender: field(form, 'sender').trim(), text: field(form, 'text').trim(), kind: isKind(kind) ? kind : item.kind };
  const about = await readPlace(db, field(form, 'about'));
  const problems = [
    about && (about.kind === 'project' || about.on_date) ? '' : 'Choose the project or meeting to file it with.',
    typed.title ? '' : 'Give it a title.',
    typed.text ? '' : 'There is no text to file. Delete the item instead.',
  ].filter(Boolean);
  if (problems.length) return http.page(itemPage(pack, ctx, item, { ...typed, removed: 0, held: 0, unsure: false, about: field(form, 'about') }, mayName(typed.text, known), projects, dates, problems), 422);
  const filed = await fileItem(db, ctx.staff, id, typed, about!, now);
  return filed === null ? http.notFound() : http.redirect(`${filedHref(filed)}?filed=1`);
}

async function oneFiled(form: FormData | null, url: URL, id: number, db: Database, pack: Pack, ctx: BoardContext, http: BoardHttp, now: Date): Promise<Response> {
  const filed = await getFiled(db, id);
  if (!filed) return http.notFound();
  const { projects, dates } = await places(db, pack);
  const about = await getItem(db, filed.about_kind, filed.about_id);
  const show = (notice = '', problems: string[] = []) => http.page(filedPage(pack, ctx, filed, about?.kind === 'date' && !about.on_date ? null : about, projects, dates, notice, problems), problems.length ? 422 : 200);
  if (!form) return show(url.searchParams.has('filed') ? 'Filed. The rest of the staff can read it now.' : url.searchParams.has('moved') ? 'Moved.' : '');
  const action = field(form, 'form-action');
  if (action === 'remove') {
    await removeFiled(db, id, ctx.staff, now);
    return http.redirect(filed.about_kind === 'project' ? `/desk/board/projects/${encodeURIComponent(filed.about_id)}` : '/desk/board/calendar');
  }
  if (action !== 'move') return http.refused(400, 'That form could not be read.');
  const to = await readPlace(db, field(form, 'about'));
  if (!to || (to.kind === 'date' && !to.on_date)) return show('', ['Choose the project or meeting to file it with.']);
  await moveFiled(db, id, to);
  return http.redirect(`${filedHref(id)}?moved=1`);
}

/** Answers an inbox or filed-record address. Null when the path isn't one. */
export async function intakeRoutes(form: FormData | null, url: URL, path: string, db: Database, pack: Pack, ctx: BoardContext, http: BoardHttp, now: Date): Promise<Response | null> {
  if (path === INBOX) return inbox(form, url, db, pack, ctx, http, now);
  const one = /^\/desk\/board\/(inbox|filed)\/(\d{1,9})$/.exec(path);
  if (!one) return null;
  return one[1] === 'inbox' ? oneItem(form, Number(one[2]), db, pack, ctx, http, now) : oneFiled(form, url, Number(one[2]), db, pack, ctx, http, now);
}
