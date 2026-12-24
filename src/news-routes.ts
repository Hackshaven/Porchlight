// The addresses for what the site tells everyone: /calendar and its files for people and their
// calendar apps, and /desk/news for staff. index.ts checks the staff sign-in before the desk's
// side runs, and only someone whose role opens news gets there.

import { opens, type DeskUser } from './roles.ts';
import type { AnswerHttp } from './answer-routes.ts';
import type { WeatherAlert } from './alerts.ts';
import type { Database } from './db.ts';
import type { Pack } from './types.ts';
import { getItem, listItems } from './board.ts';
import { dueDate, showDate, today } from './clocks.ts';
import { calendarFile } from './ics.ts';
import { newsMap, placeNames, readOnMap } from './news-map.ts';
import { timeZoneOf } from './requests.ts';
import { stamp } from './signin.ts';
import {
  addAnnouncement, addDates, allAnnouncements, announcement, announcementProblems, dateEvents, dateProblems, datesFrom, deleteDraft, deskDates, detailProblems, drift, fileFrom, NEWS_MAX, notShared, publicDate, removeDate,
  saveAnnouncement, saveDate, SHOW_DAYS, showing, takeDown, timeWords, type AnnouncementText, type DateText,
} from './news.ts';
import { announcementPage, calendarForAll, datePageForAll, HOME_DATES, newsDesk, type HomeNews } from './pages-news.ts';

export const CALENDAR_PATH = /^\/calendar(?:(\.ics)|\/(\d{1,9})\.ics)?$/;

export interface NewsHttp extends AnswerHttp {
  /** A calendar file, which a phone opens in its calendar. */
  calendar(body: string, filename: string): Response;
  /** The name in calendar events' ids, when it isn't the address's own (address.ts). */
  eventHost?: string;
}

/** What the home page shows now. */
export async function newsNow(db: Database, pack: Pack, alerts: WeatherAlert[], now: Date): Promise<HomeNews> {
  const day = today(timeZoneOf(pack), now);
  const dates = pack.community.calendar ? (await datesFrom(db, day)).slice(0, HOME_DATES) : [];
  return { alerts, announcements: await showing(db, day), dates, now };
}

/** /calendar, the file calendar apps follow, and a file for one date. */
export async function calendarRoutes(path: string, db: Database | undefined, pack: Pack, site: string, http: NewsHttp, now = new Date()): Promise<Response> {
  const [, all, one] = CALENDAR_PATH.exec(path)!;
  const day = today(timeZoneOf(pack), now);
  const name = `${pack.community.shortName} calendar`;
  if (all) return http.calendar(calendarFile(name, dateEvents(pack, db ? await datesFrom(db, fileFrom(day)) : [], site, http.eventHost), now, 'PT12H', timeZoneOf(pack)), 'calendar.ics');
  if (one) {
    const d = db ? await publicDate(db, Number(one)) : null;
    return d ? http.calendar(calendarFile(d.title, dateEvents(pack, [d], site, http.eventHost), now, undefined, timeZoneOf(pack)), `date-${d.id}.ics`) : http.notFound();
  }
  return http.open(calendarForAll(pack, db ? await datesFrom(db, day) : [], site));
}

const NEWS = '/desk/news';
const STALE = 'Someone changed this after you opened it, so nothing was saved. Your words are still in the form. Save again to use yours instead of theirs.';

const NOTICES: Record<string, string> = {
  published: 'Published.',
  saved: 'Saved.',
  drafted: 'Saved as a draft. Only staff can see it.',
  down: "It's off the home page. It's kept here as a draft.",
  deleted: 'The draft is deleted.',
  added: "It's on the residents' calendar.",
  removed: "It's off the residents' calendar.",
  stale: 'Someone changed this after you opened it, so nothing was done. This is how it is now.',
};

/** /desk/news: announcements and the residents' calendar. */
export async function deskNewsRoutes(request: Request, url: URL, path: string, db: Database, pack: Pack, user: DeskUser, http: NewsHttp, alerts: () => Promise<WeatherAlert[]>, now = new Date()): Promise<Response> {
  const isPost = request.method === 'POST';
  const day = today(timeZoneOf(pack), now);
  const by = { actor: user.who, at: stamp(now) };
  const form = isPost ? await http.readForm(request) : null;
  if (isPost && !form) return http.refused(400, 'That form could not be read.');
  // Text comes from the form, or from a link that fills one in. Either way a person saves it.
  const text = (k: string, max: number) => String((form ? form.get(k) : url.searchParams.get(k)) || '').slice(0, max);
  const line = (k: string, max: number) => text(k, max * 2).replace(/\s+/g, ' ').trim();
  const action = String(form?.get('action') || '');
  const did = url.searchParams.get('did') || '';
  const notice = !isPost && Object.hasOwn(NOTICES, did) ? NOTICES[did] : '';
  const seen = Number(form?.get('seen'));
  const site = Boolean(pack.community.calendar);
  // Dates here can come from the board's own calendar, which not every role opens.
  const withBoard = Boolean(pack.board) && opens(user, 'board');

  // Places on the map: ticked boxes, and a home from a list. A link can name them too (?spot=dog-park&pin=event).
  const map = newsMap(pack.map);
  const onMap = () => {
    const row = readOnMap(map, [...(form ?? url.searchParams).getAll('spot').map(String), text('near', 80)], text('pin', 10));
    return isPost && row.spots === '[]' ? { ...row, pin: '' } : row; // the kind of pin means nothing without a place
  };
  const readDate = (): DateText => {
    const spots = onMap();
    // the calendar says where it is in words too, also in people's own calendar apps
    const place = line('place', NEWS_MAX.place) || (isPost ? placeNames(map, spots).join(', ').slice(0, NEWS_MAX.place) : '');
    return { title: line('title', NEWS_MAX.title), on_date: text('on_date', 10), time: line('time', 40), place, note: line('note', NEWS_MAX.note), ...spots };
  };

  if (path === NEWS || (path === `${NEWS}/dates/meetings` && site)) {
    if (isPost && path === NEWS) return http.refused(405, 'Nothing to send here.');
    if (!isPost && path !== NEWS) return http.redirect(NEWS);
    const board = withBoard && site ? await listItems(db, 'date') : [];
    const dates = site ? await deskDates(db, board, day) : [];
    const meetings = notShared(pack, board, dates, day);
    const { on_date: _, ...shared } = readDate();
    const pick = { ...shared, title: shared.title || (isPost ? '' : 'Board meeting'), ids: (form ?? url.searchParams).getAll('pick').map(String).slice(0, 60) };
    const problems: string[] = [];
    if (isPost) {
      const chosen = meetings.filter((b) => pick.ids.includes(b.id));
      if (!chosen.length) problems.push('Choose at least one meeting.');
      if (pick.title.length < 3) problems.push('Say what to call them, such as "Board meeting".');
      problems.push(...detailProblems(pick));
      if (!problems.length) {
        await addDates(db, chosen.map((b) => ({ title: pick.title.slice(0, NEWS_MAX.title), on_date: b.on_date!, time: pick.time || timeWords(b), place: pick.place, note: pick.note, board_date: b.id })), by);
        return http.redirect(`${NEWS}?did=added`);
      }
    }
    const byId = new Map(board.map((b) => [b.id, b]));
    return http.page(newsDesk(pack, {
      announcements: await allAnnouncements(db), dates, drift: new Map(withBoard ? dates.map((d) => [d.id, drift(d, byId.get(d.board_date || ''), showDate)]) : []), meetings, pick, problems, alerts: await alerts(), canAct: user.canAct, day, notice,
    }), problems.length ? 422 : 200);
  }

  const dated = site ? /^\/desk\/news\/dates\/(new|\d{1,9})$/.exec(path)?.[1] : undefined;
  if (dated) {
    const d = dated === 'new' ? null : await publicDate(db, Number(dated));
    if (dated !== 'new' && !d) return http.notFound();
    const from = d?.board_date && withBoard ? await getItem(db, 'date', d.board_date) : null;
    const off = d && withBoard ? drift(d, from, showDate) : '';
    const typed = isPost || !d ? readDate() : d;
    const page = (problems: string[], status = 200) => http.page(datePageForAll(pack, d, typed, problems, user.canAct, off, from ? `/desk/board/calendar/${encodeURIComponent(from.id)}` : ''), status);
    if (!isPost) return page([]);
    if (d && action === 'remove') return http.redirect(`${NEWS}?did=${(await removeDate(db, d.id, seen)) ? 'removed' : 'stale'}`);
    const problems = dateProblems(typed);
    if (problems.length) return page(problems, 422);
    if (!d) {
      await addDates(db, [typed], by);
      return http.redirect(`${NEWS}?did=added`);
    }
    if (await saveDate(db, d.id, seen, typed, by)) return http.redirect(`${NEWS}?did=saved`);
    return page([`${STALE} They saved: ${[d.title, showDate(d.on_date), d.time, d.place, d.note].filter(Boolean).join(', ')}.`], 409);
  }

  const id = /^\/desk\/news\/(new|\d{1,9})$/.exec(path)?.[1];
  const a = id && id !== 'new' ? await announcement(db, Number(id)) : null;
  if (!id || (id !== 'new' && !a)) return http.notFound();
  const here = `${NEWS}/${id}`;
  const typed: AnnouncementText = isPost || !a
    ? { title: line('title', NEWS_MAX.title), body: text('body', NEWS_MAX.body * 2).replace(/\r\n?/g, '\n').trim(), show_from: text('show_from', 10) || (isPost ? '' : day), show_until: text('show_until', 10) || (isPost ? '' : dueDate(day, SHOW_DAYS, 'calendar')), ...onMap() }
    : a;
  const page = (problems: string[], status = 200) => http.page(announcementPage(pack, a, typed, problems, user.canAct, day, notice), status);
  if (!isPost) return page([]);
  if (a && action === 'down') return http.redirect(`${here}?did=${(await takeDown(db, a.id, seen, by)) ? 'down' : 'stale'}`);
  if (a && action === 'delete') return (await deleteDraft(db, a.id, seen)) ? http.redirect(`${NEWS}?did=deleted`) : http.redirect(`${here}?did=stale`);
  if (action !== 'publish' && action !== 'draft') return http.refused(400, 'Unknown action.');
  // One that is out stays out until someone takes it down.
  const publish = action === 'publish';
  const problems = announcementProblems(typed, day, publish);
  if (problems.length) return page(problems, 422);
  if (!a) {
    const added = await addAnnouncement(db, typed, publish, by);
    return http.redirect(`${NEWS}/${added}?did=${publish ? 'published' : 'drafted'}`);
  }
  return (await saveAnnouncement(db, a.id, seen, typed, publish, by)) ? http.redirect(`${here}?did=${!publish ? 'drafted' : a.draft ? 'published' : 'saved'}`) : page([STALE], 409);
}
