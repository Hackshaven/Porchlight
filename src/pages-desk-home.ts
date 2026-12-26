// The staff desk's front page: what needs the person who signed in, then the parts of the desk they
// look at most. Everyone has the same page, and each part of it shows only to a role that opens it.

import type { Pack } from './types.ts';
import { daysBetween, showDate } from './clocks.ts';
import { isMeeting, meetingHref, packetWords, type Need } from './board.ts';
import { monthLabel } from './findings.ts';
import type { DeskHome } from './desk-home.ts';
import { escapeHtml as e } from './markdown.ts';
import { AGENTS, BOARD_STYLE, clip, dateHref, has, longDate, projectTable, prototypeNote, shortDate, type BoardContext } from './pages-board.ts';
import { boardOnlyBadge, deskParts, dueText, statusBadge } from './pages-requests.ts';
import { ASKED, askedWords } from './pages-reports.ts';
import { CONNECT } from './pages-agents.ts';
import { layout } from './render.ts';
import { REPORT_WORDS, type SentQuestion } from './reports.ts';
import type { DeskRow } from './requests.ts';
import { cookie } from './signin.ts';
import { AREAS, type Area, type DeskUser } from './roles.ts';

/** Things to do show as cards up to this many. With more, the first few do and the others are lines below, so a busy week still fits. */
const CARDS_MOST = 9;
const CARDS_FIRST = 6;
/** How many of these the page shows. The rest are a press away. */
const REQUESTS_SHOWN = 5;
const PROJECTS_SHOWN = 8;
const QUESTIONS_SHOWN = 6;
/** A long question is cut here. The whole of it is where it's answered. */
const QUESTION_CUT = 240;

const STYLE = `
.more a{display:inline-flex;align-items:center;min-height:44px}
.more{margin:8px 0 -8px}
.board-main .rows{list-style:none;margin:0;padding:0}
.board-main .rows li{margin:0}
.rows a{display:block;min-height:44px;padding:12px 0 4px;font-weight:700}
.rows small{display:block;color:var(--muted)}
.asks{border-top:6px solid var(--accent);margin-bottom:28px}
.asks ul{list-style:none;margin:0;padding:0}
.asks li{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 24px;padding:14px 0;border-bottom:1px solid var(--line)}
.asks li>div{flex:1 1 320px}
.asks li p{margin:0;font-weight:700}
.asks small{display:block;color:var(--muted)}
.asks .btn{min-height:44px;font-size:15px;padding:0 16px}
.own-ai{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 32px;margin-bottom:28px}
.own-ai>div:first-child{flex:1 1 320px;max-width:680px}.own-ai p{margin:0}
.own-ai form button{min-height:44px;padding:0;border:0;background:none;color:var(--brand);font:inherit;font-size:15px;text-decoration:underline;cursor:pointer}
.also{margin-bottom:28px}
.also .rows{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(280px,100%),1fr));gap:0 24px}`;

const card = (id: string, title: string, inner: string, more?: [href: string, words: string]) =>
  `<section class="card" aria-labelledby="h-${id}"><h2 id="h-${id}">${title}</h2>${inner}${more ? `<p class="more"><a href="${more[0]}">${more[1]}</a></p>` : ''}</section>`;

const needCard = (x: Need) =>
  `<li class="need ${x.tone}"><p class="label">${e(x.label)}</p><h3>${e(x.title)}</h3>${x.text ? `<p>${e(x.text)}</p>` : ''}<a class="btn outline" href="${e(x.href)}">${e(x.action)}<span class="sr">: ${e(x.title)}</span></a></li>`;

/** What the board has asked the manager, first on the page. */
function questionsCard(rows: SentQuestion[], today: string): string {
  const line = (q: SentQuestion) =>
    `<li><div><p>${e(clip(q.text, QUESTION_CUT))}</p><small>${e(askedWords(q, today))}${q.reply_at ? '. The board needs the rest of the answer.' : ''}</small></div><a class="btn" href="${ASKED}#q-${q.id}">Answer<span class="sr">: ${e(clip(q.text, 80))}</span></a></li>`;
  return `<section class="card asks" aria-labelledby="h-asks"><h2 id="h-asks">The board is waiting for ${rows.length === 1 ? 'an answer' : `${rows.length} answers`}</h2><ul>${rows.slice(0, QUESTIONS_SHOWN).map(line).join('')}</ul><p class="more"><a href="${ASKED}">${rows.length > QUESTIONS_SHOWN ? `All ${rows.length} questions` : 'All questions from the board'}</a></p></section>`;
}

/** `after` is whether something else came first, so the cards need a heading people can see. */
function needsList(needs: Need[], whom: string, after: boolean): string {
  const cards = needs.length > CARDS_MOST ? CARDS_FIRST : CARDS_MOST;
  const rest = needs.slice(cards);
  const lines = rest.map((x) => `<li><a href="${e(x.href)}">${e(x.title)}</a><small>${e(x.label)}</small></li>`).join('');
  return `${after ? '<h2>Also waiting for you</h2>' : `<h2 class="sr">What needs ${whom}</h2>`}<ul class="needs">${needs.slice(0, cards).map(needCard).join('')}</ul>${lines ? `<section class="card also" aria-labelledby="h-also"><h2 id="h-also">And ${rest.length} more</h2><ul class="rows">${lines}</ul></section>` : ''}`;
}

function requestsCard(pack: Pack, rows: DeskRow[]): string {
  const line = (r: DeskRow) =>
    `<li><a href="/desk/r/${e(r.id)}">${e(r.id)}: ${e(r.title)}</a><small>${statusBadge(r.status, true)}${r.board_only ? ` ${boardOnlyBadge}` : ''}${r.next_due ? ` Due ${dueText(pack, r.next_due)}` : ''}</small></li>`;
  return card('requests', rows.length ? `Open requests (${rows.length})` : 'Requests', rows.length ? `<ul class="rows">${rows.slice(0, REQUESTS_SHOWN).map(line).join('')}</ul>` : '<p>No open requests.</p>', rows.length ? ['/desk/requests', 'All open requests'] : ['/desk/requests?show=closed', 'Closed requests']);
}

function comingCard(pack: Pack, h: DeskHome): string {
  const list = h.upcoming.map((d) => `<li><a href="${isMeeting(pack, d) ? meetingHref(d) : dateHref(d.id)}">${e(d.title)}</a><small>${e(shortDate(d.on_date!))}</small></li>`).join('');
  return card('upcoming', 'Coming up', list ? `<ul class="rows">${list}</ul>` : '<p>Nothing on the calendar yet.</p>', ['/desk/board/calendar', 'The whole calendar']);
}

function meetingsCard(h: DeskHome): string {
  const list = h.meetings.map((m) => `<li><a href="${meetingHref(m)}">${e(m.title)}</a><small>${e(showDate(m.on_date!))}. ${packetWords(m, h.packets)}.</small></li>`).join('');
  return card('meetings', 'Board meetings', list ? `<ul class="rows">${list}</ul>` : '<p>No meeting is on the calendar yet.</p>', ['/desk/board/meetings', 'All meetings']);
}

function reportsCard(h: DeskHome): string {
  const list = h.reports.map((r) => `<li><strong>${e(monthLabel(r.period))}</strong> ${REPORT_WORDS[r.kind]}, due ${e(showDate(r.due))}</li>`).join('');
  return card('reports', 'Next reports', list ? `<ul>${list}</ul>` : '<p>No report is on the way.</p>', ['/desk/board/reports', 'All reports']);
}

/** Where the card about connecting an AI is put away. */
export const HIDE_CONNECT = `${AGENTS}/hide`;
/** Someone who doesn't want an AI puts the card about it away, in this browser and for a year. */
export const hideConnect = (): string => cookie('__Host-agents', 'hide', 31_536_000);
export const connectHidden = (request: Request): boolean => /(?:^|;\s*)__Host-agents=hide(?:;|$)/.test(request.headers.get('cookie') || '');

/** Across the whole page under the cards, since it isn't one of the things a director comes to see. */
const connectCard = () =>
  `<section class="card own-ai" aria-labelledby="h-connect"><div><h2 id="h-connect">Bring your own AI</h2><p>If you use Claude or ChatGPT, you can connect it to the board room. It can get you ready for a meeting, find what the board decided and draft a motion. It reads the records and can't change them.</p></div><div><a class="btn outline" href="${CONNECT}">Connect your AI</a><form method="post" action="${HIDE_CONNECT}"><button type="submit">Don't show this again</button></form></div></section>`;

export function deskHome(pack: Pack, ctx: BoardContext & { user: DeskUser }, h: DeskHome): string {
  const { user } = ctx;
  const board = Boolean(pack.board) && has(ctx, 'board');
  const n = h.needs.length + h.questions.length;
  const verb = n === 1 ? 'needs' : 'need';
  const whom = board ? 'the board' : 'you';
  const cards = [
    h.requests && requestsCard(pack, h.requests),
    board && comingCard(pack, h),
    board && card('changed', 'What changed this week', h.changes.length ? `<ul>${h.changes.map((c) => `<li>${e(c)}</li>`).join('')}</ul>` : '<p>Nothing changed in the last week.</p>'),
    pack.board && !board && has(ctx, 'meetings') && meetingsCard(h),
    pack.board?.reports && !board && has(ctx, 'reports') && reportsCard(h),
  ].filter(Boolean);
  const projects = h.projects.slice(0, PROJECTS_SHOWN);
  const ideas = (board && pack.board?.coming || [])
    .map((c) => `<li><strong>${e(c.title)}</strong><p>${e(c.text)}</p><a href="/desk/board/feedback?about=${encodeURIComponent(c.id)}#send">Would this help? Tell us<span class="sr"> about ${e(c.title.toLowerCase())}</span></a></li>`)
    .join('');
  // The menu names every page. Someone with a few of them, and maybe new here, also gets what the ones without a card above are for.
  const above: Area[] = ['requests', 'meetings', 'reports'];
  const parts = board ? [] : deskParts(pack, user).filter(([, , area]) => !above.includes(area));
  return layout(pack, 'Home · Staff desk', '/desk', `<main id="content" data-under="/desk"><div class="wrap">
${board ? prototypeNote(pack, ctx) : ''}
<div class="board-main"><p class="meta">${e(longDate(ctx.today))}${h.meeting ? ` · ${daysBetween(ctx.today, h.meeting.item.on_date!)} days to the ${e(shortDate(h.meeting.item.on_date!))} meeting` : ''}</p>
<h1>${n ? `${n} thing${n === 1 ? '' : 's'} ${verb} ${whom}` : `Nothing needs ${whom} right now`}</h1>
${h.questions.length ? questionsCard(h.questions, ctx.today) : ''}
${h.needs.length ? needsList(h.needs, whom, h.questions.length > 0) : n ? '' : '<p>When something does, it shows here, the most urgent first.</p>'}
${cards.length ? `<div class="boardcols">${cards.join('')}</div>` : ''}
${h.connect ? connectCard() : ''}
${board ? `<section aria-labelledby="h-projects"><div class="titlebar"><h2 id="h-projects">Open projects</h2><p><a href="/desk/board/projects">${h.projects.length > projects.length ? `All ${h.projects.length} open projects` : 'All projects'}</a></p></div>
${projectTable(pack, projects, ctx.today, 'Open projects, soonest due first')}</section>` : ''}
${ideas ? `<section aria-labelledby="h-coming"><h2 id="h-coming">Ideas for later</h2><p>Not built yet. Say which would help and how.</p><ul class="coming">${ideas}</ul></section>` : ''}
${parts.length ? `<section aria-labelledby="h-parts"><h2 id="h-parts">${cards.length ? 'Also open to you' : 'What you can open'}</h2><ul class="coming">${parts.map(([href, name, area]) => `<li><strong><a href="${href}">${e(name)}</a></strong><p>${e(AREAS[area].about.split(' Change: ')[0])}</p></li>`).join('')}</ul></section>` : ''}
</div></div></main>`, undefined, BOARD_STYLE + STYLE);
}
