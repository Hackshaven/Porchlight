// The pages for what the site tells everyone: the news on the home page, the residents' calendar,
// and the desk where staff write both (docs/news.md). Every action is a link or a form.

import type { Pack } from './types.ts';
import type { BoardItem } from './board.ts';
import type { WeatherAlert } from './alerts.ts';
import { alertLabel, forecastHref } from './alerts.ts';
import { OFFICIAL_HOURS, type OfficialPost } from './safety.ts';
import { clockWords } from './board.ts';
import { dueDate, showDate, today } from './clocks.ts';
import { escapeHtml as e, inline, linkAddresses, messageHtml } from './markdown.ts';
import { dateEvents, drift, NEWS_MAX, SHOW_DAYS, standing, timeWords, type Announcement, type AnnouncementText, type DateText, type PublicDate } from './news.ts';
import { choices, keysOf, mapHref, NEWS_PINS, newsMap, type NewsPin, type OnMap } from './news-map.ts';
import { deskHead } from './pages-forms.ts';
import { problemsBox } from './pages-requests.ts';
import { copyable, layout } from './render.ts';
import { timeZoneOf } from './requests.ts';

const main = (inner: string) => `<main id="content"><div class="wrap">${inner}</div></main>`;
const part = (date: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...options }).format(new Date(`${date}T00:00:00Z`));
const longDay = (date: string) => part(date, { weekday: 'long', month: 'long', day: 'numeric' });
const shortDay = (date: string) => part(date, { weekday: 'short', month: 'short', day: 'numeric' });
const monthOf = (date: string) => part(date, { month: 'long', year: 'numeric' });

/** What other offices say now: the Weather Service's alerts and the emergency office's posts. */
export interface Outside {
  alerts: WeatherAlert[];
  official: OfficialPost[];
}

/** What the home page shows above its tasks. */
export interface HomeNews extends Outside {
  announcements: Announcement[];
  /** The next few dates on the residents' calendar. */
  dates: PublicDate[];
  now: Date;
}

/** How many dates the home page lists. The calendar has the rest. */
export const HOME_DATES = 3;

export const NEWS_STYLE = `
.news{margin-bottom:40px}
.newslist{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(300px,100%),1fr));gap:16px;align-items:start}
.newslist>*{margin:0;border-top:6px solid var(--brand)}
.newslist .alert{border-top-color:var(--accent)}
.newslist .soon{border-top-color:var(--highlight)}
.newslist h3{margin:0 0 6px;overflow-wrap:anywhere}
.newslist p{margin:0 0 8px}
.newslist .label{margin:0 0 6px}
.newslist .more{margin:0}.newslist .more a{display:inline-flex;align-items:center;min-height:44px;font-weight:700}
.newslist .soon ul{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr));gap:0 32px}
.newslist .soon li{padding:8px 0;border-bottom:1px solid var(--line)}
.newslist .others{list-style:none;margin:0 0 4px;padding:0}.newslist .others li{padding:4px 0;border-top:1px solid var(--line)}.newslist .others a{display:inline-flex;align-items:center;min-height:44px}
.newslist .soon strong,.newslist .soon time{display:block}
.newslist .soon time{color:var(--muted);font-size:15px}
`;

/** "6 PM today", "6:30 AM tomorrow" or "6 PM Friday, December 25". */
function whenWords(pack: Pack, iso: string, now: Date): string {
  const zone = timeZoneOf(pack);
  const at = new Date(iso);
  const [h, m] = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', hour: 'numeric', minute: 'numeric' }).formatToParts(at).filter((p) => p.type !== 'literal').map((p) => Number(p.value));
  const day = today(zone, at);
  const near = ([['today', 0], ['tomorrow', 1], ['yesterday', -1]] as const).find(([, days]) => day === dueDate(today(zone, now), days, 'calendar'));
  const word = near ? near[0] : longDay(day);
  return `${clockWords(h * 60 + m)} ${word}`;
}

/** A link to where it is on the map, for news that is on it. */
const onMapLink = (pack: Pack, row: OnMap, title: string): string => {
  const href = mapHref(pack.map, row);
  return href && `<a href="${e(href)}">See it on the map<span class="sr">: ${e(title)}</span></a>`;
};

function announcementCard(pack: Pack, a: Announcement): string {
  const link = onMapLink(pack, a, a.title);
  return `<article class="card" id="news-${a.id}"><p class="label">Announcement · ${e(shortDay(a.show_from))}</p><h3>${e(a.title)}</h3><div class="said">${messageHtml(a.body)}</div>${link && `<p class="more">${link}</p>`}</article>`;
}

function alertCard(pack: Pack, a: WeatherAlert, first: boolean, now: Date): string {
  const lines = pack.safety?.alertLines;
  const ours = lines && Object.hasOwn(lines, a.event) ? lines[a.event] : '';
  return `<section class="card alert"${first ? ' id="alerts"' : ''}><p class="label">${alertLabel(a.event)}</p><h3>${e(a.event)}</h3>${a.ends ? `<p>Until ${e(whenWords(pack, a.ends, now))}.</p>` : ''}${ours ? `<p><strong>In ${e(pack.community.shortName)}:</strong> ${inline(ours)}</p>` : ''}<p class="more"><a href="${e(forecastHref(pack.weather!.at))}">Read it at the National Weather Service</a></p></section>`;
}

/** The emergency office's posts in one card: the newest, then the ones before it. */
function officialCard(pack: Pack, posts: OfficialPost[], now: Date): string {
  const office = pack.safety!.official!;
  const [newest, ...others] = posts;
  return `<section class="card alert"><p class="label">${e(office.name)}</p><h3>${e(newest.title)}</h3><p>Posted ${e(whenWords(pack, newest.at, now))}. This is for ${e(office.covers)}, so it may not be about ${e(pack.community.shortName)}.</p><p class="more"><a href="${e(newest.href)}">Read the whole post<span class="sr">: ${e(newest.title)}</span></a></p>
${others.length ? `<ul class="others">${others.map((p) => `<li><a href="${e(p.href)}">${e(p.title)}</a><br><span class="meta">${e(whenWords(pack, p.at, now))}</span></li>`).join('')}</ul>` : ''}</section>`;
}

/** What other offices say now, as cards: dangerous weather, then the emergency office, then the other alerts. */
export function outsideCards(pack: Pack, { alerts, official }: Outside, now: Date): string[] {
  const cards = alerts.map((a, i) => alertCard(pack, a, !i, now));
  if (official.length) cards.splice(alerts.filter((a) => a.serious).length, 0, officialCard(pack, official, now));
  return cards;
}

/** The home page's news, or '' when there is none. */
export function homeNews(pack: Pack, n: HomeNews): string {
  const cards = [
    ...outsideCards(pack, n, n.now),
    ...n.announcements.map((a) => announcementCard(pack, a)),
    n.dates.length
      ? `<section class="card soon" aria-labelledby="h-soon"><h3 id="h-soon">Coming up</h3><ul>${n.dates.map((d) => `<li><strong>${e(d.title)}</strong><time datetime="${e(d.on_date)}">${e([shortDay(d.on_date), d.time].filter(Boolean).join(', '))}</time></li>`).join('')}</ul><p class="more"><a href="/calendar">Open the calendar</a></p></section>`
      : '',
  ].filter(Boolean);
  return cards.length ? `<section class="news" aria-labelledby="h-news"><h2 id="h-news">News and dates</h2><div class="newslist">${cards.join('')}</div></section>` : '';
}

const CALENDAR_STYLE = `
.agenda{list-style:none;margin:0 0 32px;padding:0}
.agenda>li{display:grid;grid-template-columns:64px minmax(0,1fr);gap:0 20px;padding:16px 0;border-bottom:1px solid var(--line)}
.agenda .day{text-align:center;background:var(--tint);border-radius:6px;padding:8px 4px;align-self:start;color:var(--brand)}
.agenda .day b{display:block;font-family:var(--display);font-size:26px;line-height:1.1}
.agenda .day span{font-size:13px;font-weight:700}
.agenda h3{margin:0 0 4px}.agenda p{margin:0 0 4px;overflow-wrap:anywhere}
.agenda .add{display:flex;flex-wrap:wrap;gap:0 20px}.agenda .add a{display:inline-flex;align-items:center;min-height:44px}
.jump{display:none}.jump a{display:inline-flex;align-items:center;min-height:44px;font-weight:700}
@media (max-width:820px){.jump{display:block}}
.follow .copyable{margin:4px 0 12px}.follow input{font-size:15px}
.follow ul{padding-left:20px}.follow li+li{margin-top:8px}
`;

const compact = (at: Date) => at.toISOString().replace(/[-:]|\.\d+/g, '');

/** A link that opens Google Calendar with this date filled in. */
function googleHref(pack: Pack, d: PublicDate, site: string): string {
  const [event] = dateEvents(pack, [d], site);
  const plain = (day: string) => day.replace(/-/g, '');
  const next = new Date(Date.parse(`${d.on_date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const q = new URLSearchParams({
    action: 'TEMPLATE',
    text: d.title,
    dates: event.start && event.end ? `${compact(event.start)}/${compact(event.end)}` : `${plain(d.on_date)}/${plain(next)}`,
    ...(d.place ? { location: d.place } : {}),
    details: [d.note, `${site}/calendar`].filter(Boolean).join('\n'),
  });
  return `https://calendar.google.com/calendar/render?${q}`;
}

/** /calendar: the dates for residents, and how to keep them in a calendar app. */
export function calendarForAll(pack: Pack, dates: PublicDate[], site: string): string {
  const row = (d: PublicDate) => `<li id="date-${d.id}"><time class="day" datetime="${e(d.on_date)}"><span>${e(part(d.on_date, { weekday: 'short' }))}</span><b>${e(part(d.on_date, { day: 'numeric' }))}</b></time><div><h3>${e(d.title)}</h3>
<p>${e([longDay(d.on_date), d.time].filter(Boolean).join(', '))}${d.place ? `<br>${e(d.place)}` : ''}</p>
${d.note ? `<p>${inline(linkAddresses(d.note))}</p>` : ''}
<p class="add"><a href="${e(googleHref(pack, d, site))}">Add to Google Calendar<span class="sr">: ${e(d.title)}, ${e(shortDay(d.on_date))}</span></a><a href="/calendar/${d.id}.ics">Add to Apple Calendar or Outlook<span class="sr">: ${e(d.title)}, ${e(shortDay(d.on_date))}</span></a>${onMapLink(pack, d, d.title)}</p></div></li>`;
  const months = [...new Set(dates.map((d) => monthOf(d.on_date)))];
  const list = dates.length
    ? months.map((m) => `<h2>${e(m)}</h2><ul class="agenda">${dates.filter((d) => monthOf(d.on_date) === m).map(row).join('')}</ul>`).join('')
    : '<p>Nothing is on the calendar right now. Dates go up here as soon as they are set.</p>';
  const address = `${site}/calendar.ics`;
  const webcal = address.replace(/^https?:/, 'webcal:');
  const follow = `<section class="card follow" aria-labelledby="h-follow"><h2 id="h-follow" style="font-size:21px">Keep it in your own calendar</h2>
<p>Follow this calendar and new dates and changes show up by themselves.</p>
<p><a class="btn" href="${e(webcal)}">Follow in Apple Calendar</a></p>
<label for="follow-address"><strong>The calendar's address</strong></label>${copyable(`<input id="follow-address" type="text" readonly value="${e(address)}">`, 'follow-address', "the calendar's address")}
<ul><li><strong>Google Calendar:</strong> on a computer, <a href="${e(`https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcal)}`)}">add it to Google Calendar</a>. If that doesn't work, choose the plus sign next to "Other calendars", then "From URL", and paste the address. It shows on your phone afterward.</li>
<li><strong>Outlook:</strong> choose "Add calendar", then "Subscribe from web", and paste the address.</li></ul>
<p class="meta">Google and Outlook can take a day to show a change.</p></section>`;
  return layout(pack, 'Calendar', '/calendar', main(`<p class="jump"><a href="#h-follow">Keep it in your own calendar</a></p><div class="cols" style="margin-top:0"><div>${list}</div><div>${follow}</div></div>`), {
    title: 'Calendar',
    intro: pack.community.calendar?.intro ? inline(linkAddresses(pack.community.calendar.intro)) : 'Board meetings and other dates for everyone in the neighborhood.',
  }, CALENDAR_STYLE);
}

// The desk.

const NEWS = '/desk/news';
const DESK_STYLE = `${NEWS_STYLE}
.items{list-style:none;margin:0 0 16px;padding:0}
.items>li{display:flex;flex-wrap:wrap;gap:4px 16px;align-items:center;justify-content:space-between;padding:10px 0;border-bottom:1px solid var(--line)}
.items>li>div{flex:1 1 320px;min-width:0;overflow-wrap:anywhere}.items small{display:block;color:var(--muted)}
.items a{display:inline-flex;align-items:center;min-height:44px;font-weight:700}
.press{display:flex;flex-wrap:wrap;gap:8px}
.pair{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr));gap:16px}
.newsdesk>section{margin-top:40px}
.warn{color:var(--accent);font-weight:700}
.onmap{border:1px solid var(--line);border-radius:6px;padding:4px 16px}.onmap[open]{padding-bottom:16px}
.spots{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(240px,100%),1fr));gap:0 16px}
input[type=date]{min-height:48px;padding:10px 12px;border:1px solid var(--muted);border-radius:6px;background:var(--raised);color:var(--ink);font:17px/1.4 var(--body)}
`;

/** What the form for adding board meetings starts with. */
export interface MeetingPick extends Omit<DateText, 'on_date'> {
  ids: string[];
}

export interface NewsDesk extends Outside {
  announcements: Announcement[];
  dates: PublicDate[];
  /** How the board's calendar disagrees with a date, by the date's number. */
  drift: Map<number, string>;
  /** Board meetings ahead that residents can't see. */
  meetings: BoardItem[];
  pick: MeetingPick;
  problems: string[];
  canAct: boolean;
  day: string;
  notice: string;
}

/** The announcement form, filled in from an official post, for someone to finish and publish. */
function aboutPost(name: string, p: OfficialPost, day: string): string {
  const q = new URLSearchParams({ title: p.title.slice(0, NEWS_MAX.title), body: `${name}: ${p.title}\n\n${p.href}`, show_from: day, show_until: dueDate(day, 1, 'calendar') });
  return `${NEWS}/new?${q}`;
}

const STANDING = { draft: 'Draft', later: 'Not showing yet', showing: 'On the home page', over: 'Finished' } as const;

/** /desk/news: what residents see now, what waits, and the board meetings that aren't on their calendar. */
export function newsDesk(pack: Pack, n: NewsDesk): string {
  const span = (a: Announcement) => `${shortDay(a.show_from)} to ${shortDay(a.show_until)}`;
  const item = (a: Announcement) => {
    const at = standing(a, n.day);
    return `<li><div><a href="${NEWS}/${a.id}">${e(a.title)}</a><small>${at === 'draft' ? `Saved by ${e(a.updated_by)}` : e(span(a))}</small></div><span class="badge${at === 'showing' ? '' : ' ask'}">${STANDING[at]}</span></li>`;
  };
  const [now, over] = [n.announcements.filter((a) => standing(a, n.day) !== 'over'), n.announcements.filter((a) => standing(a, n.day) === 'over')];
  const dates = n.dates
    .map((d) => `<li><div><a href="${NEWS}/dates/${d.id}">${e(d.title)}</a><small>${e([showDate(d.on_date), d.time, d.place].filter(Boolean).join(', '))}</small>${n.drift.get(d.id) ? `<span class="warn">${e(n.drift.get(d.id)!)} Residents still see this one.</span>` : ''}</div></li>`)
    .join('');
  const picked = new Set(n.pick.ids);
  const meetings = !n.meetings.length ? '' : `<section class="card" aria-labelledby="h-meet"><h3 id="h-meet">Board meetings residents can't see yet</h3>
${n.canAct ? '' : `<ul class="items">${n.meetings.map((b) => `<li><div>${e(b.title)}<small>${e(showDate(b.on_date!))}</small></div></li>`).join('')}</ul>`}
${n.canAct ? `<form class="stack" method="post" action="${NEWS}/dates/meetings"><fieldset><legend>Which ones should residents see?</legend>${n.meetings
        .map((b) => `<label class="radio"><input type="checkbox" name="pick" value="${e(b.id)}"${picked.has(b.id) ? ' checked' : ''}> <span>${e([showDate(b.on_date!), timeWords(b)].filter(Boolean).join(', '))}: ${e(b.title)}</span></label>`)
        .join('')}</fieldset>
<p style="margin:0">Residents see only what you write here and each meeting's day. The board's own title and notes stay with the board.</p>
<div><label for="m-title">What to call them</label><input id="m-title" name="title" type="text" maxlength="${NEWS_MAX.title}" required value="${e(n.pick.title)}"></div>
<div class="pair"><div><label for="m-time">Time <span class="hint">Leave empty to use each meeting's own.</span></label><input id="m-time" name="time" type="text" maxlength="40" value="${e(n.pick.time)}"></div>
<div><label for="m-place">Where <span class="hint">A room, or how it's held.</span></label><input id="m-place" name="place" type="text" maxlength="${NEWS_MAX.place}" value="${e(n.pick.place)}"></div></div>
<div><label for="m-note">Note <span class="hint">Optional, such as how to get the link.</span></label><input id="m-note" name="note" type="text" maxlength="${NEWS_MAX.note}" value="${e(n.pick.note)}"></div>
<div><button class="btn" type="submit">Put them on the residents' calendar</button></div></form>` : ''}</section>`;
  const calendar = !pack.community.calendar ? '' : `<section aria-labelledby="h-dates"><div class="titlebar"><h2 id="h-dates">Residents' calendar</h2>${n.canAct ? `<p><a class="btn outline" href="${NEWS}/dates/new">Add a date</a></p>` : ''}</div>
<p>Everyone can see these on <a href="/calendar">the calendar page</a>, and the next ${HOME_DATES} on the home page. The board's own calendar stays private.</p>
${dates ? `<ul class="items">${dates}</ul>` : '<p>No dates ahead.</p>'}${meetings}</section>`;
  const weather = pack.weather?.alerts
    ? `<p class="meta">Weather alerts from the National Weather Service go on the home page by themselves. ${n.alerts.length ? `Showing now: ${e(n.alerts.map((a) => a.event).join(', '))}.` : 'There are none right now.'}</p>`
    : '';
  const office = pack.safety?.official;
  const official = office
    ? `<p class="meta">Posts from ${e(office.name)} go on the home page by themselves for ${office.hours ?? OFFICIAL_HOURS} hours. ${n.official.length ? 'Showing now:' : 'There are none right now.'}</p>
${n.official.length ? `<ul class="items">${n.official.map((p) => `<li><div><a href="${e(p.href)}">${e(p.title)}</a></div>${n.canAct ? `<a href="${e(aboutPost(office.name, p, n.day))}">Write an announcement<span class="sr"> about: ${e(p.title)}</span></a>` : ''}</li>`).join('')}</ul>` : ''}`
    : '';
  const body = main(`<div class="newsdesk">${deskHead('News and dates')}
${n.notice ? `<p role="status" class="callout">${e(n.notice)}</p>` : ''}${problemsBox(n.problems)}
<section aria-labelledby="h-ann" style="margin-top:24px"><div class="titlebar"><h2 id="h-ann">Announcements</h2>${n.canAct ? `<p><a class="btn" href="${NEWS}/new">Write an announcement</a></p>` : ''}</div>
<p>They show at the top of <a href="/">the home page</a>, on the days you choose. Everyone can read them.</p>
${now.length ? `<ul class="items">${now.map(item).join('')}</ul>` : '<p>Nothing is showing or waiting.</p>'}
${over.length ? `<details><summary>Finished (${over.length})</summary><ul class="items">${over.map(item).join('')}</ul></details>` : ''}
${weather}${official}</section>
${calendar}</div>`);
  return layout(pack, 'News and dates', NEWS, body, undefined, DESK_STYLE);
}

/** The part of a form that puts news on the map: places to tick, a home to add, and the kind of pin. Folded up until it's used. */
function mapFields(pack: Pack, row: OnMap, usual: NewsPin): string {
  const map = newsMap(pack.map);
  if (!map) return '';
  const picked = new Set(keysOf(row));
  const all = choices(map);
  const homes = all.filter(([, s]) => !s.layer);
  const box = ([key, s]: (typeof all)[number]) => `<label class="radio"><input type="checkbox" name="spot" value="${e(key)}"${picked.has(key) ? ' checked' : ''}> <span>${e(s.title)}</span></label>`;
  const groups = map.manifest.layers
    .map((l) => ({ name: l.name, spots: all.filter(([, s]) => s.layer === l.id) }))
    .concat({ name: 'Homes', spots: homes.filter(([key]) => picked.has(key)) })
    .filter((g) => g.spots.length);
  const pin = Object.hasOwn(NEWS_PINS, row.pin) ? row.pin : usual;
  return `<details class="onmap"${picked.size || row.pin ? ' open' : ''}><summary>Show it on the map</summary><div class="stack">
<p style="margin:0">It gets a pin at each place you tick, for as long as it shows. Leave them all empty to keep it off the map.</p>
${groups.map((g) => `<fieldset><legend>${e(g.name)}</legend><div class="spots">${g.spots.map(box).join('')}</div></fieldset>`).join('')}
<div class="pair"><div><label for="near">Near a home</label><select id="near" name="near"><option value="">No home</option>${homes.filter(([key]) => !picked.has(key)).map(([key, s]) => `<option value="${e(key)}">${e(s.title)}</option>`).join('')}</select></div>
<div><label for="pin">What kind of pin</label><select id="pin" name="pin">${Object.entries(NEWS_PINS).map(([value, { label }]) => `<option value="${value}"${value === pin ? ' selected' : ''}>${label}</option>`).join('')}</select></div></div>
</div></details>`;
}

const ACT_ONLY = '<p>This sign-in can look but not change anything.</p>';

/** Writing an announcement, or changing one. */
export function announcementPage(pack: Pack, a: Announcement | null, typed: AnnouncementText, problems: string[], canAct: boolean, day: string, notice = ''): string {
  const at = a ? standing(a, day) : 'draft';
  const action = `${NEWS}/${a ? a.id : 'new'}`;
  const form = `<form class="stack" method="post" action="${action}">${a ? `<input type="hidden" name="seen" value="${a.rev}">` : ''}
<div><label for="title">Title</label><input id="title" name="title" type="text" maxlength="${NEWS_MAX.title}" required value="${e(typed.title)}"></div>
<div><label for="body">What people need to know <span class="hint">Say what is happening, when, and what to do. Leave out owners' names.<span data-plain> For a link, write [the words](https://example.org).</span></span></label><textarea id="body" name="body" maxlength="${NEWS_MAX.body}" required data-editor="message">${e(typed.body)}</textarea></div>
<div class="pair"><div><label for="show_from">First day it shows</label><input id="show_from" name="show_from" type="date" required value="${e(typed.show_from)}"></div>
<div><label for="show_until">Last day it shows</label><input id="show_until" name="show_until" type="date" required value="${e(typed.show_until)}"></div></div>
${mapFields(pack, typed, 'news')}
<div class="press"><button class="btn" type="submit" name="action" value="publish">${at === 'draft' ? 'Publish' : 'Save'}</button>${at === 'draft' ? '<button class="btn outline" type="submit" name="action" value="draft">Save as a draft</button>' : ''}</div></form>`;
  const button = (value: string, label: string) => `<form method="post" action="${action}" style="margin-top:24px"><input type="hidden" name="seen" value="${a!.rev}"><button class="btn outline" type="submit" name="action" value="${value}">${label}</button></form>`;
  const where = { draft: 'This is a draft. Only staff can see it.', later: `It goes on the home page ${a ? longDay(a.show_from) : ''}.`, showing: `It's on the home page through ${a ? longDay(a.show_until) : ''}.`, over: "Its last day has passed, so it's off the home page." }[at];
  const body = main(`${deskHead(a ? a.title : 'Write an announcement', [[NEWS, 'News and dates']])}
${notice ? `<p role="status" class="callout">${e(notice)}</p>` : ''}${a ? `<p>${e(where)}</p>` : `<p>It shows at the top of the home page for ${SHOW_DAYS} days unless you choose other days.</p>`}${problemsBox(problems)}
${a ? `<section aria-labelledby="h-look" style="max-width:720px;margin-bottom:28px"><h2 id="h-look">How it looks</h2><div class="newslist">${announcementCard(pack, a)}</div></section>` : ''}
${canAct ? `${a ? '<h2>Change it</h2>' : ''}${form}${!a ? '' : at === 'draft' ? button('delete', 'Delete this draft') : at === 'over' ? '' : button('down', 'Take it off the home page')}` : ACT_ONLY}`);
  return layout(pack, a ? a.title : 'Write an announcement', NEWS, body, undefined, DESK_STYLE);
}

/** Adding a date to the residents' calendar, or changing one. */
export function datePageForAll(pack: Pack, d: PublicDate | null, typed: DateText, problems: string[], canAct: boolean, off = '', boardLink = ''): string {
  const action = `${NEWS}/dates/${d ? d.id : 'new'}`;
  const form = `<form class="stack" method="post" action="${action}">${d ? `<input type="hidden" name="seen" value="${d.rev}">` : ''}
<div><label for="title">What it is</label><input id="title" name="title" type="text" maxlength="${NEWS_MAX.title}" required value="${e(typed.title)}"></div>
<div class="pair"><div><label for="on_date">Day</label><input id="on_date" name="on_date" type="date" required value="${e(typed.on_date)}"></div>
<div><label for="time">Time <span class="hint">Such as 6 to 7:30 PM. Empty means all day.</span></label><input id="time" name="time" type="text" maxlength="40" value="${e(typed.time)}"></div></div>
<div><label for="place">Where <span class="hint">Optional.</span></label><input id="place" name="place" type="text" maxlength="${NEWS_MAX.place}" value="${e(typed.place)}"></div>
<div><label for="note">Note <span class="hint">Optional. One or two sentences.</span></label><input id="note" name="note" type="text" maxlength="${NEWS_MAX.note}" value="${e(typed.note)}"></div>
${mapFields(pack, typed, 'event')}
<div class="press"><button class="btn" type="submit" name="action" value="save">${d ? 'Save' : "Put it on the residents' calendar"}</button></div></form>
${d ? `<form method="post" action="${action}" style="margin-top:24px"><input type="hidden" name="seen" value="${d.rev}"><button class="btn outline" type="submit" name="action" value="remove">Take it off the residents' calendar</button></form>` : ''}`;
  const body = main(`${deskHead(d ? d.title : 'Add a date', [[NEWS, 'News and dates']])}
<p>Everyone ${d ? 'can see this' : 'will see it'} on <a href="/calendar">the calendar page</a>${boardLink ? `. It came from <a href="${e(boardLink)}">the board calendar</a>` : ''}.</p>
${off ? `<p class="callout"><strong>${e(off)}</strong> Residents still see the day and time below. Change them here if the board calendar is right.</p>` : ''}${problemsBox(problems)}
${canAct ? form : ACT_ONLY}`);
  return layout(pack, d ? d.title : 'Add a date', NEWS, body, undefined, DESK_STYLE);
}

/** On a board date's own page: whether residents see it, and whether they see the same day. */
export function boardDateNote(shared: PublicDate[], b: BoardItem, offer: boolean, canAct: boolean): string {
  if (!shared.length) return offer && canAct ? `<p>Residents can't see this meeting. <a href="${NEWS}?pick=${encodeURIComponent(b.id)}#h-meet">Put it on their calendar</a></p>` : '';
  return shared
    .map((d) => {
      const off = drift(d, b, showDate);
      const link = `<a href="${NEWS}/dates/${d.id}">${off ? 'Change what they see' : 'See what they see'}</a>`;
      return off
        ? `<p class="callout"><strong>Residents still see ${e([showDate(d.on_date), d.time].filter(Boolean).join(', '))}.</strong> ${link}</p>`
        : `<p>Residents see this on their calendar. ${link}</p>`;
    })
    .join('');
}
