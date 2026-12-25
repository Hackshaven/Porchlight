// The addresses for the Records pages: what owners get each year, and their requests to see records.
// board-routes.ts has read the form and checked who's asking before this runs.

import type { Database } from './db.ts';
import type { Pack } from './types.ts';
import type { BoardHttp } from './board-routes.ts';
import type { BoardContext } from './pages-board.ts';
import { changesFor, isMeeting, listItems, STALE_EDIT } from './board.ts';
import { listDocuments } from './library.ts';
import {
  canCarry, carried, DISCLOSURE, disclosureList, disclosuresCsv, itemValues, lastYearsMinutes, readItem, readShare, saveItem, saveShare, sharedIn, workingYear, yearsKept, yearView,
  type DisclosureList, type ItemValues, type ShareValues, type YearView,
} from './disclosures.ts';
import { addRecords, archivedRecords, archiveRecords, emptyRecords, getRecords, readRecords, recordsCsv, recordsValues, recordsView, recordsViews, RECORDS_FIELDS, sentValues, siteRequest, updateRecords, type RecordsRow, type RecordsValues, type SiteRequest } from './records.ts';
import { findById } from './requests.ts';
import { sharedOnly } from './roles.ts';
import { itemAnchor, itemHref, itemPage, newRequestPage, noListPage, RECORDS, requestHref, requestPage, REQUESTS, requestsPage, yearHref, yearPage } from './pages-records.ts';

const CSV = 'text/csv; charset=utf-8';

export async function recordsRoutes(form: FormData | null, url: URL, path: string, db: Database, pack: Pack, ctx: BoardContext, http: BoardHttp, now: Date): Promise<Response | null> {
  if (path !== RECORDS && !path.startsWith(`${RECORDS}/`)) return null;
  if (!pack.board?.records) return http.notFound();
  if (path === REQUESTS || path === `${REQUESTS}.csv` || path.startsWith(`${REQUESTS}/`)) return requestRoutes(form, url, path, db, pack, ctx, http, now);
  const list = disclosureList(pack);
  if (path === RECORDS) {
    if (form) return http.refused(405, 'Nothing to send here.');
    return list ? http.page(await showYear(db, pack, ctx, list, workingYear(list, ctx.today), url)) : http.page(noListPage(pack, ctx));
  }
  const at = /^\/((?:19|20)\d\d)(\.csv|\/([a-z0-9][a-z0-9-]{0,63}))?$/.exec(path.slice(RECORDS.length));
  if (!list || !at) return http.notFound();
  const year = Number(at[1]);
  if (at[2] === '.csv') return form ? http.refused(405, 'Nothing to send here.') : http.download(disclosuresCsv(await yearView(db, list, year)), `disclosures-${year}.csv`, CSV);
  if (at[3]) return itemRoutes(form, url, db, pack, ctx, http, now, list, year, at[3]);

  if (!form) return http.page(await showYear(db, pack, ctx, list, year, url));
  const was = await sharedIn(db, year);
  const { values, problems } = readShare(list, ctx.today, (key) => form.get(key));
  // A form sent back to be corrected (422) keeps the revision it was checked against. Only a page that
  // says someone else changed it (409) carries the latest, or the next save would go over theirs without a word.
  const again = async (text: string[], status: number) => http.page(await showYear(db, pack, ctx, list, year, url, text, values, status === 422 ? { shared: was } : {}), status);
  if (String(form.get('form-seen')) !== String(was?.revision || 0)) return again([STALE_EDIT, ...problems], 409);
  if (problems.length) return again(problems, 422);
  if (!(await saveShare(db, list, year, was, values, ctx.staff, now))) return again([STALE_EDIT], 409);
  return http.redirect(`${yearHref(year)}?saved=given#given`);
}

async function showYear(db: Database, pack: Pack, ctx: BoardContext, list: DisclosureList, year: number, url: URL, problems: string[] = [], values?: ShareValues, checked: Partial<YearView> = {}): Promise<string> {
  const whole = url.searchParams.get('history') === 'all';
  const now = workingYear(list, ctx.today);
  return yearPage(pack, ctx, list, { ...(await yearView(db, list, year)), ...checked }, {
    years: [...new Set([now, year, ...(await yearsKept(db))])].sort((a, b) => b - a),
    docs: await listDocuments(db),
    changes: await changesFor(db, DISCLOSURE, String(year), whole ? 0 : undefined),
    saved: url.searchParams.get('saved') || '',
    problems,
    values,
    wholeHistory: whole,
  });
}

async function itemRoutes(form: FormData | null, url: URL, db: Database, pack: Pack, ctx: BoardContext, http: BoardHttp, now: Date, list: DisclosureList, year: number, id: string): Promise<Response> {
  const load = () => yearView(db, list, year);
  const view = await load();
  const item = view.items.find((v) => v.item.id === id);
  if (!item) return http.notFound();
  const show = async (problems: string[] = [], values?: ItemValues, status = 200) => {
    const whole = url.searchParams.get('history') === 'all';
    // The latest only when the page says it changed. A form to correct stays with the one it was checked against.
    const fresh = status === 409 ? (await load()).items.find((v) => v.item.id === id)! : item;
    const meetings = item.item.from === 'minutes'
      ? await lastYearsMinutes(db, list, year, ctx.today, [...(await listItems(db, 'date')), ...(await listItems(db, 'date', true))].filter((d) => isMeeting(pack, d)))
      : undefined;
    const changes = await changesFor(db, DISCLOSURE, `${year}/${id}`, whole ? 0 : undefined);
    return http.page(itemPage(pack, ctx, list, year, fresh, { docs: await listDocuments(db), changes, meetings, problems, values: values || itemValues(fresh.row), wholeHistory: whole }), status);
  };
  if (!form) return show();
  const back = () => http.redirect(`${yearHref(year)}?saved=${id}#${itemAnchor(id)}`);
  if (form.get('form-action') === 'same') {
    // Someone may have filled it in since the list was opened. Theirs stands.
    if (canCarry(item)) await saveItem(db, year, id, null, carried(item), ctx.staff, now);
    return back();
  }
  const { values, problems } = readItem((key) => form.get(key));
  if (String(form.get('form-seen')) !== String(item.row?.revision || 0)) return show([STALE_EDIT, ...problems], values, 409);
  if (problems.length) return show(problems, values, 422);
  if (!(await saveItem(db, year, id, item.row, values, ctx.staff, now))) return show([STALE_EDIT], values, 409);
  if (form.get('then') !== 'next') return back();
  // The next one that nobody has looked at, starting over at the top after the last. With none left, back to the list.
  const from = view.items.indexOf(item);
  const next = [...view.items.slice(from + 1), ...view.items.slice(0, from)].find((v) => !v.row);
  return next ? http.redirect(itemHref(year, next.item.id)) : back();
}

async function requestRoutes(form: FormData | null, url: URL, path: string, db: Database, pack: Pack, ctx: BoardContext, http: BoardHttp, now: Date): Promise<Response> {
  // One that began as a request to only the board isn't here for someone whose role leaves those out.
  const shared = Boolean(ctx.user && sharedOnly(ctx.user));
  if (path === REQUESTS || path === `${REQUESTS}.csv`) {
    if (form) return http.refused(405, 'Nothing to send here.');
    const views = await recordsViews(db, pack, ctx.today, shared);
    if (path !== REQUESTS) return http.download(recordsCsv(pack, views), `records-requests-${ctx.today}.csv`, CSV);
    const year = /^(?:19|20)\d\d$/.exec(url.searchParams.get('year') || '')?.[0] || ctx.today.slice(0, 4);
    return http.page(requestsPage(pack, ctx, views, await archivedRecords(db, shared), year));
  }
  const show = async (id: number, problems: string[] = [], values?: RecordsValues, status = 200, checked?: RecordsRow) => {
    const whole = url.searchParams.get('history') === 'all';
    // A form to correct stays with the row it was checked against. The latest comes only when the page says it changed.
    const fresh = checked || (await getRecords(db, id, shared));
    if (!fresh) return http.notFound();
    const view = await recordsView(db, pack, ctx.today, fresh);
    const changes = await changesFor(db, 'records', String(id), whole ? 0 : undefined);
    // Asked last: the board may have kept its request to itself meanwhile.
    if (shared && !(await getRecords(db, id, true))) return http.notFound();
    return http.page(requestPage(pack, ctx, view, values || recordsValues(fresh), changes, { problems, saved: !problems.length && url.searchParams.has('saved'), wholeHistory: whole }), status);
  };
  const read = (f: FormData, sent: SiteRequest | null) => {
    const known: Partial<RecordsValues> = sent ? sentValues(pack, sent) : {};
    return readRecords(pack, ctx.today, (key) => known[key as keyof RecordsValues] ?? f.get(key), (key) => f.getAll(key));
  };

  if (path === `${REQUESTS}/new`) {
    const from = url.searchParams.get('from');
    const sent = from ? await siteRequest(db, from.slice(0, 40), shared) : null;
    if (from && !sent) return http.notFound();
    const logged = async () => sent && (await db.prepare('SELECT * FROM records_requests WHERE request_id = ?').bind(sent.id).first<RecordsRow>());
    const known = await logged();
    if (!form) {
      if (known) return http.redirect(requestHref(known.id));
      const values: RecordsValues = sent ? { ...emptyRecords(), ...sentValues(pack, sent), who: sent.contact_name || '', what: sent.title, outcome: 'given' } : emptyRecords();
      return http.page(newRequestPage(pack, ctx, values, sent));
    }
    const { values, row, problems } = read(form, sent);
    // Someone already wrote down the answer to this one. The same form sent twice is fine, and anything else they typed comes back.
    const already = (r: RecordsRow) => {
      const [kept, typed] = [recordsValues(r), row ? recordsValues({ ...r, ...row }) : values];
      return RECORDS_FIELDS.every(([key]) => kept[key] === typed[key]) ? http.redirect(requestHref(r.id)) : show(r.id, [STALE_EDIT, ...problems], values, 409);
    };
    if (known) return already(known);
    if (!row) return http.page(newRequestPage(pack, ctx, values, sent, problems), 422);
    const id = await addRecords(db, row, sent?.id || null, ctx.staff, now, shared);
    if (id) return http.redirect(`${requestHref(id)}?saved=1`);
    if (sent && shared && !(await findById(db, sent.id, true))) return http.notFound();
    const other = await logged();
    return other ? already(other) : http.page(newRequestPage(pack, ctx, values, sent, ["Someone sorted this request as something else since you opened this page, so it can't go on the log. If it is a records request, change how it's sorted on its own page first."]), 409);
  }

  const id = /^[1-9]\d{0,9}$/.exec(path.slice(REQUESTS.length + 1));
  const row = id && (await getRecords(db, Number(id[0]), shared));
  if (!row) return http.notFound();
  if (!form) return show(row.id);
  const step = String(form.get('form-action') || '');
  if (step === 'archive' || step === 'restore') {
    await archiveRecords(db, row.id, step === 'archive', ctx.staff, now, shared);
    if (step === 'restore' && (await getRecords(db, row.id, shared))?.archived) return show(row.id, ["Its request is sorted as something else now, or marked as spam, so this can't go back on the log. If it is a records request, change that on its own page first."], undefined, 409);
    return http.redirect(requestHref(row.id));
  }
  const { values, row: next, problems } = read(form, row.request_id ? await siteRequest(db, row.request_id) : null);
  if (String(form.get('form-seen')) !== String(row.revision)) return show(row.id, [STALE_EDIT, ...problems], values, 409);
  if (!next) return show(row.id, problems, values, 422, row);
  if (!(await updateRecords(db, pack, row, next, ctx.staff, now, shared))) return show(row.id, [STALE_EDIT], values, 409);
  return http.redirect(`${requestHref(row.id)}?saved=1`);
}
