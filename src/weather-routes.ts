// The addresses for weather in the board room: the climate page and a page for each day.
// board-routes.ts has read the form and checked who's asking before this runs.

import type { Database } from './db.ts';
import type { Pack } from './types.ts';
import type { BoardHttp } from './board-routes.ts';
import type { BoardContext } from './pages-board.ts';
import { dueDate } from './clocks.ts';
import { latestNotes, notesFor, saveNote, snowAmounts, snowBeside, stormDays, weatherBetween, weatherFacts, type SnowDay } from './weather.ts';
import { CLIMATE, climatePage, WEATHER_DAY, weatherDayPage, weatherHref } from './pages-weather.ts';

/** A real day of the calendar, not only the shape of one. */
function isDay(day: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(`${day}T00:00:00Z`)) && new Date(`${day}T00:00:00Z`).toISOString().startsWith(day);
}

export async function weatherRoutes(form: FormData | null, url: URL, path: string, db: Database, pack: Pack, ctx: BoardContext, http: BoardHttp, now: Date): Promise<Response | null> {
  if (!pack.weather) return null;
  if (path === CLIMATE) {
    if (form) return http.refused(405, 'Nothing to send here.');
    const [{ facts, stamps }, snow, storms, notes] = await Promise.all([weatherFacts(db), snowAmounts(db), stormDays(db), latestNotes(db)]);
    const depth = Number(url.searchParams.get('depth')) || null;
    return http.page(climatePage(pack, ctx, { facts, stamps, snow, storms, notes, depth }));
  }
  if (path === WEATHER_DAY) {
    const day = url.searchParams.get('day') || '';
    return http.redirect(isDay(day) ? weatherHref(day) : CLIMATE);
  }
  if (!path.startsWith(`${WEATHER_DAY}/`)) return null;
  const day = path.slice(WEATHER_DAY.length + 1);
  if (!isDay(day)) return http.notFound();
  if (form) {
    if (day > ctx.today) return http.refused(400, 'That day is still ahead.');
    await saveNote(db, day, String(form.get('text') || ''), ctx.staff, now);
    return http.redirect(`${weatherHref(day)}?saved=1`);
  }
  const [near, beside, { facts, stamps }, notes] = await Promise.all([weatherBetween(db, dueDate(day, -10, 'calendar'), dueDate(day, 10, 'calendar')), snowBeside(db, day), weatherFacts(db), notesFor(db, day)]);
  return http.page(weatherDayPage(pack, ctx, {
    day, days: near.filter((d) => d.day === day), around: near.filter((d): d is SnowDay => d.kind === 'snow'),
    ...beside, gauges: facts.gauges?.list || [], through: stamps.gauges?.through ?? null, notes,
  }, url.searchParams.has('saved')));
}
