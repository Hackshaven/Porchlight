// The staff desk's page for the suggested questions on the home page, and the card about them beside an answer.

import type { Pack } from './types.ts';
import { showDate, today } from './clocks.ts';
import { escapeHtml as e } from './markdown.ts';
import { LABEL_MAX, LINKS_MAX, LINKS_SHOWN, MONTHS, type HomeLink, type LinkChoice, type LinkState, type LinkText } from './home-links.ts';
import { deskHead } from './pages-forms.ts';
import { problemsBox } from './pages-requests.ts';
import { layout } from './render.ts';
import { timeZoneOf } from './requests.ts';

export const LINKS_PATH = '/desk/answers/suggested';

const STYLE = `.linklist{list-style:none;margin:16px 0 32px;padding:0;display:grid;gap:12px;max-width:860px}.linklist .card{margin:0}.linklist h3{margin:0 0 4px}.linklist p{margin:0 0 6px}
.press{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}.press form{margin:0}
.pair{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr));gap:18px}
.badge.wait{background:var(--warm);color:var(--ink)}.badge.off{background:transparent;border:1px solid var(--line);color:var(--muted)}
.linklist form.stack{margin-top:14px}
`;

export const season = (l: Pick<LinkText, 'from_month' | 'to_month'>): string =>
  !l.from_month || !l.to_month ? 'All year' : l.from_month === l.to_month ? `Each ${MONTHS[l.from_month - 1]}` : `${MONTHS[l.from_month - 1]} to ${MONTHS[l.to_month - 1]}, every year`;

function stateBadge(l: HomeLink, state: LinkState): string {
  if (state === 'shown') return '<span class="badge">On the home page</span>';
  if (state === 'season') return `<span class="badge wait">Comes back in ${MONTHS[l.from_month! - 1]}</span>`;
  if (state === 'full') return `<span class="badge wait">Waiting: ${LINKS_SHOWN} others come first</span>`;
  return '<span class="badge off">Not showing: what it opens is off the site</span>';
}

/** The two choices of month. `id` keeps the fields apart when a page has several forms. */
export function monthFields(l: Pick<LinkText, 'from_month' | 'to_month'>, id: string): string {
  const options = (none: string, chosen: number | null) => `<option value="">${none}</option>${MONTHS.map((m, i) => `<option value="${i + 1}"${chosen === i + 1 ? ' selected' : ''}>${m}</option>`).join('')}`;
  return `<div class="pair"><div><label for="from-${id}">First month</label><select id="from-${id}" name="from_month">${options('All year', l.from_month)}</select></div><div><label for="to-${id}">Last month</label><select id="to-${id}" name="to_month">${options('All year', l.to_month)}</select></div></div>`;
}

export const labelField = (label: string, id: string): string =>
  `<div><label for="label-${id}">What the button says <span class="hint">A few words, the way a neighbor would ask.</span></label><input id="label-${id}" name="label" type="text" maxlength="${LABEL_MAX}" required value="${e(label)}"></div>`;

/** What an address opens, in words. One from the pack may be a search, or a part of one kind of home, which aren't among the choices. */
function nameOf(href: string, choices: LinkChoice[]): string {
  const [path, query] = href.split('?');
  const asked = new URLSearchParams(query);
  const choice = choices.find((c) => c.href === href) ?? choices.find((c) => path === '/explorer' && c.href === `/explorer?part=${asked.get('part')}`);
  if (choice) return choice.group === 'Pages' ? choice.name : `${choice.name} (${choice.group})`;
  return asked.get('q') && (path === '/faq' || path === '/library') ? `A search for “${asked.get('q')}”` : href;
}

/** The fields for one link. An address that isn't among the choices, such as one from the pack, stays until someone picks another. */
function fields(l: LinkText, choices: LinkChoice[], id: string): string {
  const groups = [...new Set(choices.map((c) => c.group))];
  const other = l.href && !choices.some((c) => c.href === l.href) ? `<option value="${e(l.href)}" selected>${e(nameOf(l.href, choices))}</option>` : '';
  const options = groups.map((g) => `<optgroup label="${e(g)}">${choices.filter((c) => c.group === g).map((c) => `<option value="${e(c.href)}"${c.href === l.href ? ' selected' : ''}>${e(c.name)}</option>`).join('')}</optgroup>`).join('');
  return `${labelField(l.label, id)}
<div><label for="href-${id}">What it opens</label><select id="href-${id}" name="href" required>${l.href ? '' : '<option value="">Choose one</option>'}${other}${options}</select></div>
${monthFields(l, id)}`;
}

export interface LinksDesk {
  links: Array<{ link: HomeLink; state: LinkState }>;
  choices: LinkChoice[];
  canAct: boolean;
  problems: string[];
  notice: string;
  /** The link in a form: the one someone is changing, or what they typed that couldn't be saved. No id for a new one. */
  typed?: LinkText & { id: number | null };
}

/** /desk/answers/suggested: the list, in the order it shows, and one more. */
export function homeLinksPage(pack: Pack, d: LinksDesk): string {
  const last = d.links.length - 1;
  const item = ({ link: l, state }: LinksDesk['links'][number], i: number): string => {
    const press = (action: string, words: string) => `<form method="post" action="${LINKS_PATH}"><input type="hidden" name="id" value="${l.id}"><button class="btn outline" type="submit" name="action" value="${action}">${words}<span class="sr">: ${e(l.label)}</span></button></form>`;
    const acts = !d.canAct
      ? ''
      : d.typed?.id === l.id
        ? `<form class="stack" method="post" action="${LINKS_PATH}"><input type="hidden" name="id" value="${l.id}">${fields(d.typed, d.choices, 'one')}<div class="press"><button class="btn" type="submit" name="action" value="save">Save</button><a class="btn outline" href="${LINKS_PATH}#link-${l.id}">Never mind</a></div></form>`
        : `<div class="press"><a class="btn outline" href="${LINKS_PATH}?change=${l.id}#link-${l.id}">Change it<span class="sr">: ${e(l.label)}</span></a>${i ? press('up', 'Move up') : ''}${i < last ? press('down', 'Move down') : ''}${press('remove', 'Take it off')}</div>`;
    const who = l.changed_at ? `<p class="meta">Changed ${e(showDate(today(timeZoneOf(pack), new Date(l.changed_at))))}, ${e(l.changed_by)}</p>` : '';
    return `<li class="card" id="link-${l.id}"><h3>${e(l.label)}</h3><p>${stateBadge(l, state)} ${e(season(l))}</p><p>Opens <a href="${e(l.href)}">${e(nameOf(l.href, d.choices))}</a></p>${who}${acts}</li>`;
  };
  const add = !d.canAct ? '' : d.links.length >= LINKS_MAX
    ? `<p>The list is full. Take one off to add another.</p>`
    : `<section aria-labelledby="h-add"><h2 id="h-add">Add one</h2><form class="stack" method="post" action="${LINKS_PATH}">${fields(d.typed && d.typed.id === null ? d.typed : { label: '', href: '', from_month: null, to_month: null }, d.choices, 'new')}
<div><button class="btn" type="submit" name="action" value="add">Add to the list</button></div></form></section>`;
  const body = `<main id="content"><div class="wrap">${deskHead('Suggested questions', [['/desk/answers', 'Questions and answers']])}
${d.notice ? `<p class="card" role="status">${e(d.notice)}</p>` : ''}${problemsBox(d.problems)}
<p style="max-width:780px">These are the buttons under the box on the <a href="/">home page</a>. Each one opens an answer or a page right away, with no AI. The home page shows the first ${LINKS_SHOWN} that fit the month. One that fits a season, such as snow, can come back by itself every year.</p>
${d.links.length ? `<ol class="linklist">${d.links.map(item).join('')}</ol>` : '<p>There are none yet, so the home page shows only the box.</p>'}${add}</div></main>`;
  return layout(pack, 'Suggested questions · Staff desk', '/desk', body, undefined, STYLE);
}

/** On /desk/answers: what the home page suggests now, and the way to change it. */
export function suggestedNow(links: Array<{ link: HomeLink; state: LinkState }>, canAct: boolean): string {
  const now = links.filter((l) => l.state === 'shown').map(({ link }) => `<li><a class="tag" href="${e(link.href)}">${e(link.label)}</a></li>`).join('');
  return `<section class="card" aria-labelledby="h-suggested" style="margin:20px 0"><h2 id="h-suggested" style="font-size:20px">Suggested questions on the home page</h2>${now ? `<ul class="chips">${now}</ul>` : '<p>None right now.</p>'}<p style="margin:12px 0 0"><a class="btn outline" href="${LINKS_PATH}">${canAct ? 'Change the suggested questions' : 'See the suggested questions'}</a></p></section>`;
}

/** Beside a published answer: whether the home page suggests it, or a short form to do so. */
export function suggestCard(answer: { id: string; question: string }, links: HomeLink[]): string {
  const link = links.find((l) => l.href === `/faq/${answer.id}`);
  const inner = link
    ? `<p>The button says “${e(link.label)}”.<br>When it shows: ${e(season(link))}.</p><p style="margin:0"><a href="${LINKS_PATH}#link-${link.id}">Change it or take it off</a></p>`
    : links.length >= LINKS_MAX
      ? `<p>The list is full. <a href="${LINKS_PATH}">Take one off</a> to add this one.</p>`
      : `<p>Make this one of the suggested questions under the box. For one that fits a season, choose the months. It comes back every year.</p><form class="stack" method="post" action="${LINKS_PATH}"><input type="hidden" name="answer" value="${e(answer.id)}">${labelField(answer.question.length <= LABEL_MAX ? answer.question : '', 'home')}${monthFields({ from_month: null, to_month: null }, 'home')}<div><button class="btn outline" type="submit" name="action" value="add">Show on the home page</button></div></form>`;
  return `<section class="card" aria-labelledby="h-home"><h2 id="h-home" style="font-size:20px">On the home page</h2>${inner}</section>`;
}
