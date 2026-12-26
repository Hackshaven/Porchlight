// Pages for the knowledge base: the questions and answers people read, and the desk where staff
// write them. Searching, filtering, previewing and saving are links and forms. Only the desk's form
// runs a script, for the editor (docs/editor.md).

import type { Pack } from './types.ts';
import { escapeHtml as e, inline, linkAddresses, renderMarkdown, slugify } from './markdown.ts';
import { layout } from './render.ts';
import { showDate, today } from './clocks.ts';
import { deskHead } from './pages-forms.ts';
import { problemsBox } from './pages-requests.ts';
import { timeZoneOf } from './requests.ts';
import { citation } from './pages-library.ts';
import { askHref, assistantName } from './pages-ask.ts';
import type { LibraryHit } from './library.ts';
import type { AnswerDraft } from './ask.ts';
import {
  ANSWER_MAX, bodyHtml, byTopic, plainBody, relatedTo, tagCounts,
  type Answer, type AnswerResults, type AnswerText, type DeskAnswer, type ImportPlan, type LogRow, type NoteRow, type VersionHow, type VersionRow,
} from './answers.ts';

const main = (inner: string) => `<main id="content"><div class="wrap">${inner}</div></main>`;
/** The day something happened, on the neighborhood's own calendar. */
const dayOf = (pack: Pack, at: string) => showDate(today(timeZoneOf(pack), new Date(at)));
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const STYLE = `
.finder{display:flex;flex-wrap:wrap;gap:12px 24px;align-items:end;justify-content:space-between}
.finder .ask{flex:1 1 420px;margin:0}
.finder .ask input{border-color:var(--brand)}
.for{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px}.for .label{margin:0}.for .seg li{display:flex}.for .seg a{flex:1}
.topics{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,330px),1fr));gap:20px;list-style:none;margin:32px 0;padding:0}
.topics>li{background:var(--raised);border:1px solid var(--line);border-top:6px solid var(--brand);border-radius:6px;padding:18px 20px 14px;display:flex;flex-direction:column}
.topics h2{font-size:22px;margin:0 0 6px}.topics h2 a{color:var(--brand);text-decoration:none}.topics h2 a:hover{text-decoration:underline}
.topics ul{list-style:none;margin:0;padding:0}.topics ul li{border-top:1px solid var(--line)}
.topics ul a{display:flex;align-items:center;min-height:44px;padding:6px 0;line-height:1.35}
.topics .all{margin:auto 0 0;padding-top:8px;font-weight:700}.topics .all a{display:inline-flex;align-items:center;min-height:44px}
.found{list-style:none;margin:16px 0 0;padding:0;display:grid;gap:12px}
.found .card{margin:0;min-width:0;overflow-wrap:anywhere}.found h2,.found h3{font-size:20px;margin:0 0 6px}
.found p{margin:0 0 6px}
.tag{display:inline-flex;align-items:center;min-height:44px;padding:0 14px;border-radius:999px;background:var(--tint);color:var(--brand);font-weight:700;font-size:15px;text-decoration:none}
.tag:hover{text-decoration:underline}.tag small{font-weight:400;margin-left:6px}
.next{margin-top:40px}.next .chips{margin-top:8px}
.cols>*,.edit>*{min-width:0}.article,.prose,.look{overflow-wrap:anywhere}.reply table{overflow-wrap:normal}.reply{font-size:18px}.reply>:first-child{margin-top:0}.reply h2{font-size:22px}
.from{border-top:1px solid var(--line);margin-top:28px;padding-top:16px}.from h2{font-size:17px;margin:0 0 6px}.from ul{margin:0;padding-left:20px}
.beside .card h2{font-size:17px;margin:0 0 8px}.beside ul.plain{list-style:none;margin:0;padding:0}.beside ul.plain a{display:flex;align-items:center;min-height:44px;line-height:1.35}
.article+.article{border-top:1px solid var(--line);margin-top:28px;padding-top:20px}.article h3{margin-top:0}
@media print{header.site,footer.site,.footer-sky,.pagehead .strip,.crumbs,.skip,.demobar,.noprint{display:none!important}body{background:#fff;font-size:11pt}.pagehead,.pagehead h1,.pagehead .intro{background:none;color:#000}main{padding:0}}
`;

/** The answer's own headings start at level 4 in the file. On a page of its own they follow the question. */
const ownPage = (html: string) => html.replace(/<(\/?)h4/g, '<$1h2');

const answerHref = (id: string) => `/faq/${e(id)}`;

function homeNames(pack: Pack, a: AnswerText): string[] {
  return pack.community.homeTypes.filter((t) => a.homes.includes(t.id)).map((t) => t.label);
}

function homeBadges(pack: Pack, a: AnswerText): string {
  return homeNames(pack, a).map((n) => `<span class="badge">${e(n)}</span>`).join(' ');
}

const tagLinks = (tags: string[]) => tags.map((t) => `<li><a class="tag" href="/faq?tag=${slugify(t)}">${e(t)}</a></li>`).join('');

/** What a reader asked to see. */
export interface FaqView {
  q: string;
  topic: string;
  tag: string;
  home: string;
}

function faqHref(v: Partial<FaqView>): string {
  const query = (['q', 'topic', 'tag', 'home'] as const).filter((k) => v[k]).map((k) => `${k}=${encodeURIComponent(v[k]!)}`).join('&amp;');
  return `/faq${query ? `?${query}` : ''}`;
}

/** The search box and, when some answers are for one kind of home, the choice of home. */
function finder(pack: Pack, v: FaqView, byHome: boolean): string {
  const types = pack.community.homeTypes;
  const choice = byHome && types.length > 1
    ? `<div class="for"><p class="label" id="h-for">Your home</p><ul class="seg" aria-labelledby="h-for">${[{ id: '', label: 'Any' }, ...types].map((t) => `<li><a href="${faqHref({ ...v, home: t.id })}"${v.home === t.id ? ' aria-current="true"' : ''}>${e(t.label)}</a></li>`).join('')}</ul></div>`
    : '';
  return `<div class="finder"><form class="ask" action="/faq" method="get" role="search"><label class="sr" for="q">Search the questions</label><input id="q" name="q" type="search" value="${e(v.q)}" placeholder="Search: ${types.length ? 'fence, pets, dues' : 'a word or two'}">${v.home ? `<input type="hidden" name="home" value="${e(v.home)}">` : ''}<button class="btn" type="submit">Search</button></form>${choice}</div>`;
}

/** Where to go when the answer isn't here. */
function nextSteps(pack: Pack, heading: string, text = ''): string {
  const helper = pack.library && pack.community.assistant;
  const suggest = `/faq/suggest${text ? `?text=${encodeURIComponent(text)}` : ''}`;
  return `<section class="next noprint" aria-labelledby="h-next"><h2 id="h-next" style="font-size:22px">${e(heading)}</h2><ul class="chips">
${helper ? `<li><a class="chip" href="${text ? askHref(text) : '/ask'}">Ask ${e(assistantName(pack))}</a></li>` : ''}
${pack.library ? `<li><a class="chip" href="/library${text ? `?q=${encodeURIComponent(text)}` : ''}">Search the documents</a></li>` : ''}
<li><a class="chip" href="${suggest}">Suggest a question</a></li>
<li><a class="chip" href="/request?kind=question">Ask the board and manager</a></li></ul></section>`;
}

/** Answers as cards: the question, how it starts (or where the words matched) and its tags. */
function cards(pack: Pack, items: Array<{ answer: Answer; snippet: string }>, level: 2 | 3): string {
  return `<ol class="found">${items
    .map(({ answer: a, snippet }) => `<li class="card"><h${level}><a href="${answerHref(a.id)}">${e(a.question)}</a></h${level}><p>${snippet}</p><p class="meta">${[homeBadges(pack, a), `<a href="${faqHref({ topic: slugify(a.topic) })}">${e(a.topic)}</a>`].filter(Boolean).join(' · ')}</p></li>`)
    .join('')}</ol>`;
}

function opening(a: Answer): { answer: Answer; snippet: string } {
  const words = plainBody(a.body).split(/\s+/);
  return { answer: a, snippet: `${e(words.slice(0, 30).join(' '))}${words.length > 30 ? ' …' : ''}` };
}

const HEAD = { title: 'Questions and answers', intro: 'Rules, requests, meetings and dues, in plain language. Search, or pick a topic.' };

/** /faq: every topic, or the answers for a search, a topic or a tag. `all` is every published answer; `docs` are passages for a search. The file's `intro` shows its first paragraph here and the rest on the one-page version. */
export function faqHome(pack: Pack, all: Answer[], v: FaqView, results: AnswerResults | null, docs: LibraryHit[], intro = ''): string {
  if (!all.length) return layout(pack, 'Questions', '/faq', main(`<p>No questions are published yet.</p>${nextSteps(pack, 'Have a question?')}`), HEAD, STYLE);
  const home = pack.community.homeTypes.find((t) => t.id === v.home);
  const fits = (a: Answer) => !home || !a.homes.length || a.homes.includes(home.id);
  const shown = all.filter(fits);
  const top = finder(pack, v, all.some((a) => a.homes.length));
  const forHome = home ? ` for a ${e(home.label.toLowerCase())}` : '';
  const page = (title: string, inner: string) => layout(pack, title, '/faq', main(`${top}${inner}`), HEAD, STYLE);

  if (results) {
    const { hits, mode, corrected } = results;
    const fixed = corrected.length ? ` Nothing has ${corrected.map((c) => `“${e(c.from)}”`).join(' or ')}, so this is for ${corrected.map((c) => `<strong>${e(c.to)}</strong>`).join(' and ')}.` : '';
    const status = mode === 'none'
      ? 'Type a word or two to search for.'
      : !hits.length
        ? `No answer${forHome} matches “${e(v.q)}”.`
        : `${count(hits.length, 'answer')}${forHome} ${mode === 'any' ? `${hits.length === 1 ? 'has' : 'have'} some of the words in` : hits.length === 1 ? 'matches' : 'match'} “${e(v.q)}”.${fixed}`;
    const passages = docs.length
      ? `<section aria-labelledby="h-docs" style="margin-top:36px"><h2 id="h-docs" style="font-size:24px">In the documents</h2><ol class="hits">${docs.map((h) => `<li class="card"><p class="meta">${citation(h, v.q)}</p><blockquote><p>${h.snippet}</p></blockquote></li>`).join('')}</ol><p><a href="/library?q=${encodeURIComponent(v.q)}">Search the full documents</a></p></section>`
      : '';
    return page(`“${v.q}” in the questions`, `<div style="margin-top:24px"><p role="status">${status} <a href="${faqHref({ home: v.home })}">Show every topic</a>.</p>${hits.length ? cards(pack, hits, 2) : ''}</div>${passages}${nextSteps(pack, hits.length ? 'Not what you were looking for?' : 'Try another way', v.q)}`);
  }

  if (v.topic || v.tag) {
    const list = shown.filter((a) => (v.topic ? slugify(a.topic) === v.topic : a.tags.some((t) => slugify(t) === v.tag)));
    const named = v.topic ? all.find((a) => slugify(a.topic) === v.topic)?.topic : all.flatMap((a) => a.tags).find((t) => slugify(t) === v.tag);
    const heading = named ? (v.topic ? e(named) : `Tagged “${e(named)}”`) : 'Nothing here';
    return page(named || 'Questions', `<section aria-labelledby="h-list" style="margin-top:28px"><h2 id="h-list">${heading}</h2><p role="status">${count(list.length, 'answer')}${forHome}. <a href="${faqHref({ home: v.home })}">Show every topic</a>.</p>${list.length ? cards(pack, list.map(opening), 3) : ''}</section>${nextSteps(pack, "Didn't find it?")}`);
  }

  const FEW = 6;
  const topics = byTopic(shown)
    .map((t) => {
      const list = t.answers.length > FEW ? t.answers.slice(0, FEW - 1) : t.answers;
      const more = t.answers.length > list.length ? `<p class="all"><a href="${faqHref({ topic: t.slug, home: v.home })}">All ${t.answers.length} answers<span class="sr"> in ${e(t.topic)}</span></a></p>` : '';
      return `<li><h2><a href="${faqHref({ topic: t.slug, home: v.home })}">${e(t.topic)}</a></h2><ul>${list.map((a) => `<li><a href="${answerHref(a.id)}">${e(a.question)}</a></li>`).join('')}</ul>${more}</li>`;
    })
    .join('');
  const tags = tagCounts(shown).slice(0, 24);
  const browse = tags.length ? `<section aria-labelledby="h-tags"><h2 id="h-tags" style="font-size:22px">Browse by tag</h2><ul class="chips">${tags.map((t) => `<li><a class="tag" href="${faqHref({ tag: t.slug, home: v.home })}">${e(t.tag)} <small><span class="sr">, </span>${t.count}<span class="sr"> ${t.count === 1 ? 'answer' : 'answers'}</span></small></a></li>`).join('')}</ul></section>` : '';
  const about = intro.split(/\n\s*\n/)[0];
  return page('Questions', `${about ? `<p class="meta" style="margin:20px 0 0;max-width:860px">${inline(about.replace(/\s+/g, ' '))}</p>` : ''}<ul class="topics">${topics}</ul>${browse}${nextSteps(pack, "Didn't find it?")}
<p style="margin-top:32px"><a href="/faq?view=all">Read or print everything on one page</a></p>`);
}

/** Every answer on one page, for reading through or printing. */
export function faqAll(pack: Pack, all: Answer[], intro: string): string {
  const topics = byTopic(all)
    .map((t) => `<section aria-labelledby="t-${t.slug}"><h2 id="t-${t.slug}">${e(t.topic)}</h2>${t.answers
      .map((a) => `<div class="article"><h3>${e(a.question)}</h3>${homeNames(pack, a).length ? `<p>${homeBadges(pack, a)}</p>` : ''}${bodyHtml(a.body)}${a.sources.length ? `<p class="meta">Source: ${a.sources.map((x) => inline(linkAddresses(x))).join('; ')}</p>` : ''}</div>`)
      .join('')}</section>`)
    .join('');
  return layout(pack, 'Questions', '/faq', main(`<p class="noprint"><a href="/faq">Back to the topics and search</a></p><article class="prose">${intro ? renderMarkdown(intro).html : ''}${topics}</article>`), HEAD, STYLE);
}

function sourcesList(a: AnswerText): string {
  return a.sources.length ? `<section class="from" aria-labelledby="h-from"><h2 id="h-from">Where this comes from</h2><ul>${a.sources.map((s) => `<li>${inline(linkAddresses(s))}</li>`).join('')}</ul></section>` : '';
}

/** One question with its answer. */
export function answerPage(pack: Pack, a: Answer, all: Answer[], today: string, notice = ''): string {
  const names = homeNames(pack, a);
  const related = relatedTo(a, all);
  const due = a.checkOn && a.checkOn <= today;
  const helper = pack.library && pack.community.assistant ? assistantName(pack) : '';
  const checked = a.checkedOn ? `<p class="meta">Last checked ${e(showDate(a.checkedOn))}.</p>` : '';
  const beside = [
    names.length ? `<section class="card"><h2>Who it's for</h2><p style="margin:0">${homeBadges(pack, a)}</p></section>` : '',
    related.length ? `<section class="card"><h2>Related questions</h2><ul class="plain">${related.map((r) => `<li><a href="${answerHref(r.id)}">${e(r.question)}</a></li>`).join('')}</ul></section>` : '',
    a.tags.length ? `<section class="card"><h2>Tags</h2><ul class="chips">${tagLinks(a.tags)}</ul></section>` : '',
    `<section class="contact"><h2 style="font-size:17px">Need more?</h2><ul class="plain">${helper ? `<li><a href="/ask">Ask ${e(helper)}</a></li>` : ''}<li><a href="/request?kind=question">Ask the board and manager</a></li><li><a href="/faq/suggest?answer=${e(a.id)}">Tell us if this is wrong or unclear</a></li></ul></section>`,
  ].join('');
  const body = `${notice ? `<p class="card" role="status">${e(notice)}</p>` : ''}
<div class="cols" style="margin-top:0"><article class="prose">
${due ? `<p class="callout">This answer is due for a check, so some details may have changed${a.checkedOn ? ` since ${e(showDate(a.checkedOn))}` : ''}.</p>` : ''}
<div class="reply">${ownPage(bodyHtml(a.body))}</div>
${sourcesList(a)}${checked}
<p class="meta" style="margin-top:24px">${e(pack.community.disclaimer)}</p></article>
<div class="beside noprint">${beside}</div></div>`;
  return layout(pack, a.question, '/faq', main(body), { title: a.question, up: [['/faq', 'Questions'], [`/faq?topic=${slugify(a.topic)}`, a.topic]] }, STYLE);
}

/** Where a reader suggests a question, or says what's wrong with an answer. */
export function suggestPage(pack: Pack, about: Answer | null, text: string, problems: string[], check: string): string {
  const title = about ? 'Is this answer wrong or unclear?' : 'Suggest a question';
  const label = about ? 'What is wrong, missing or hard to follow?' : 'What would you like to see answered here?';
  const body = `${problemsBox(problems)}${about ? `<p>About: <a href="${answerHref(about.id)}">${e(about.question)}</a></p>` : ''}
<form class="stack" method="post" action="/faq/suggest">${about ? `<input type="hidden" name="answer" value="${e(about.id)}">` : ''}
<div><label for="text">${label} <span class="hint">Please leave out names, addresses and account details.</span></label><textarea id="text" name="text" maxlength="${ANSWER_MAX.note}" required>${e(text)}</textarea></div>
<div class="trap" aria-hidden="true"><label for="website">Leave this empty</label><input id="website" name="website" type="text" tabindex="-1" autocomplete="off"></div>
${check}<div><button class="btn" type="submit">Send</button></div></form>
<p style="margin-top:24px">Nobody can write back, because this doesn't ask who you are. If you need an answer, <a href="/request?kind=question">ask the board and manager</a> instead.</p>`;
  return layout(pack, title, '/faq', main(body), { title, intro: 'This goes to the people who keep the questions page up to date.', up: [['/faq', 'Questions']] });
}

export function suggestThanks(pack: Pack): string {
  return layout(pack, 'Thank you', '/faq', main('<p role="status">The people who keep the questions page up to date will see it.</p><p><a class="btn" href="/faq">Back to the questions</a></p>'), { title: 'Thank you', up: [['/faq', 'Questions']] });
}

// ---- The staff desk --------------------------------------------------------------------------

const DESK_STYLE = `${STYLE}
.todo{list-style:none;margin:20px 0 32px;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,180px),1fr));gap:12px}
.todo a{display:block;height:100%;padding:14px 16px;background:var(--raised);border:1px solid var(--line);border-top:6px solid var(--line);border-radius:6px;color:var(--ink);text-decoration:none}
.todo a:hover{border-color:var(--muted)}.todo .some a{border-top-color:var(--accent)}.todo strong{display:block;font:600 28px/1.2 var(--display);color:var(--brand)}
.sift{display:flex;flex-wrap:wrap;gap:12px;align-items:end;margin:16px 0}.sift label{display:block;font-weight:700;font-size:15px;margin-bottom:4px}.sift div{flex:0 1 220px}.sift .wide{flex:1 1 260px}
input[type=search],input[type=date]{min-height:48px;padding:10px 12px;border:1px solid var(--muted);border-radius:6px;background:var(--raised);color:var(--ink);font:17px/1.4 var(--body)}
.sift input[type=search]{width:100%}
.answers table a{display:inline-flex;align-items:center;min-height:44px}.answers :is(th,td){vertical-align:baseline}.answers td .badge{white-space:nowrap}@media (max-width:700px){.answers :is(th,td):is(:nth-child(2),:nth-child(3)){display:none}}
.badge.wait{background:var(--warm);color:var(--ink)}.badge.off{background:transparent;border:1px solid var(--line);color:var(--muted)}
.edit{display:grid;grid-template-columns:minmax(0,3fr) minmax(0,2fr);gap:32px;align-items:start;margin-top:16px}
@media (max-width:900px){.edit{grid-template-columns:minmax(0,1fr)}}
.edit textarea#body{min-height:300px}.edit textarea.short{min-height:88px}
.pair{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:18px}
.press{display:flex;flex-wrap:wrap;gap:8px}.press form{margin:0}
.look{border:2px dashed var(--line);border-radius:6px;padding:18px 20px;margin:0 0 20px;background:var(--raised)}.look>.label{margin-bottom:12px}
.past{list-style:none;margin:0;padding:0;font-size:15px}.past li{padding:10px 0;border-bottom:1px solid var(--line)}
.help{background:var(--tint);border-radius:6px;padding:4px 16px 8px}.help code{background:var(--raised);padding:1px 5px;border-radius:4px}
`;

const deskHref = (id: string) => `/desk/answers/${e(id)}`;
const deskPage = (pack: Pack, title: string, inner: string) => layout(pack, `${title} · Staff desk`, '/desk', main(inner), undefined, DESK_STYLE);
const UP: Array<[string, string]> = [['/desk/answers', 'Questions and answers']];

function stateBadge(a: Pick<DeskAnswer, 'live' | 'draft'>): string {
  if (a.live && a.draft) return '<span class="badge">On the site</span> <span class="badge wait">New draft</span>';
  if (a.live) return '<span class="badge">On the site</span>';
  return a.draft ? '<span class="badge wait">Draft</span>' : '<span class="badge off">Not on the site</span>';
}

export const SHOWS = { all: 'Everything', drafts: 'Drafts', due: 'Due for a check', unchecked: 'Never checked', nosource: 'No source yet', hidden: 'Not on the site' } as const;
export type Show = keyof typeof SHOWS;

/** Which answers each choice shows. */
export function inShow(a: DeskAnswer, show: Show, today: string): boolean {
  if (show === 'drafts') return a.draft !== null;
  if (show === 'due') return a.live !== null && a.checkOn !== null && a.checkOn <= today;
  if (show === 'unchecked') return a.live !== null && !a.checkedOn;
  if (show === 'nosource') return !a.sources.length && (a.live !== null || a.draft !== null);
  if (show === 'hidden') return a.live === null && a.draft === null;
  return true;
}

export interface DeskView {
  q: string;
  topic: string;
  show: Show;
}

function noteItem(pack: Pack, n: NoteRow, answers: DeskAnswer[], canAct: boolean): string {
  const about = n.answer_id ? answers.find((a) => a.id === n.answer_id) : undefined;
  const lead = n.answer_id ? `About ${about ? `<a href="${deskHref(about.id)}">${e(about.question)}</a>` : `an answer that is gone (${e(n.answer_id)})`}` : 'A new question';
  const act = canAct
    ? `<div class="press">${n.answer_id ? '' : `<a class="btn outline" href="/desk/answers/new?note=${n.id}">Write an answer</a>`}<form method="post" action="/desk/answers"><input type="hidden" name="action" value="note-done"><input type="hidden" name="note" value="${n.id}"><button class="btn outline" type="submit">Done<span class="sr"> with this note</span></button></form></div>`
    : '';
  return `<li><p class="meta">${lead} · ${e(dayOf(pack, n.at))}</p><p class="pre" style="margin:0 0 10px">${e(n.text)}</p>${act}</li>`;
}

/** /desk/answers: what needs someone, then every answer. `moved` is false while the site still reads the pack's file. */
export function deskAnswersPage(pack: Pack, all: DeskAnswer[], shown: DeskAnswer[], v: DeskView, o: { moved: boolean; inPack: number; notes: NoteRow[]; canAct: boolean; today: string; notice: string; suggested: string }): string {
  const head = `<div class="titlebar"><div>${deskHead('Questions and answers')}</div><p><a href="/faq">See the page residents see</a></p></div>${o.notice ? `<p class="card" role="status">${e(o.notice)}</p>` : ''}`;
  const notes = o.notes.length ? `<section aria-labelledby="notes" style="margin-top:32px"><h2 id="notes">From readers</h2><ul class="events">${o.notes.map((n) => noteItem(pack, n, all, o.canAct)).join('')}</ul></section>` : '';
  if (!o.moved) {
    const start = `<section class="callout" style="margin-top:20px;max-width:780px"><h2 style="font-size:22px;color:var(--ink)">${o.inPack ? 'Start editing here' : 'Start here'}</h2>
<p>${o.inPack ? `The site shows ${count(o.inPack, 'answer')} from the file in the settings repository. Bring ${o.inPack === 1 ? 'it' : 'them'} in to edit ${o.inPack === 1 ? 'it' : 'them'} on this desk. Nothing changes for readers when you do. From then on, this desk is where the answers live, and the file is only a starting copy.` : 'There are no questions yet.'}</p>
${o.canAct ? `<div class="press">${o.inPack ? `<form method="post" action="/desk/answers"><input type="hidden" name="action" value="bring-in"><button class="btn" type="submit">Bring in ${o.inPack === 1 ? 'the answer' : `the ${o.inPack} answers`}</button></form>` : '<a class="btn" href="/desk/answers/new">Write the first one</a> <a class="btn outline" href="/desk/answers/import">Bring in a file</a>'}</div>` : ''}</section>`;
    return deskPage(pack, 'Questions and answers', `${head}${start}${o.suggested}${notes}`);
  }
  const number = (show: Show) => all.filter((a) => inShow(a, show, o.today)).length;
  const todo = ([['/desk/answers?show=drafts#h-all', number('drafts'), 'to publish', 'draft'], ['/desk/answers?show=due#h-all', number('due'), 'due for a check', 'answer'], ['/desk/answers?show=unchecked#h-all', number('unchecked'), 'never checked', 'answer'], ['/desk/answers?show=nosource#h-all', number('nosource'), 'with no source', 'answer'], ['#notes', o.notes.length, 'from readers', 'note']] as const)
    .filter(([href]) => href !== '#notes' || o.notes.length)
    .map(([href, n, words, thing]) => `<li${n ? ' class="some"' : ''}><a href="${href}"><strong>${n}</strong>${n === 1 ? thing : `${thing}s`} ${words}</a></li>`)
    .join('');
  const topics = byTopic(all);
  const sift = `<form class="sift" method="get" action="/desk/answers" role="search"><div class="wide"><label for="q">Search</label><input id="q" name="q" type="search" value="${e(v.q)}"></div>
<div><label for="topic">Topic</label><select id="topic" name="topic"><option value="">Every topic</option>${topics.map((t) => `<option value="${t.slug}"${t.slug === v.topic ? ' selected' : ''}>${e(t.topic)}</option>`).join('')}</select></div>
<div><label for="show">Show</label><select id="show" name="show">${(Object.keys(SHOWS) as Show[]).map((s) => `<option value="${s}"${s === v.show ? ' selected' : ''}>${e(SHOWS[s])}</option>`).join('')}</select></div>
<button class="btn outline" type="submit">Show</button></form>`;
  const rows = shown
    .map((a) => `<tr><th scope="row"><a href="${deskHref(a.id)}">${e(a.question)}</a>${homeNames(pack, a).length ? `<br><small>${e(homeNames(pack, a).join(', '))}</small>` : ''}</th><td>${e(a.topic)}</td><td>${e(a.tags.join(', '))}</td><td>${stateBadge(a)}</td><td>${a.checkedOn ? e(showDate(a.checkedOn)) : '<small>Never</small>'}${inShow(a, 'due', o.today) ? '<br><span class="due late">Check again</span>' : ''}</td></tr>`)
    .join('');
  const filtered = v.q || v.topic || v.show !== 'all';
  const table = shown.length
    ? `<div class="table-wrap answers"><table><caption class="sr">Questions and answers</caption><thead><tr><th scope="col">Question</th><th scope="col">Topic</th><th scope="col">Tags</th><th scope="col">Where it is</th><th scope="col">Last checked</th></tr></thead><tbody>${rows}</tbody></table></div>`
    : '<p>Nothing here.</p>';
  return deskPage(pack, 'Questions and answers', `${head}
${o.canAct ? `<div class="press"><a class="btn" href="/desk/answers/new">Write a new answer</a><a class="btn outline" href="/desk/answers/import">Bring in a file</a><a class="btn outline" href="/faq.md">Published answers as one file</a></div>` : ''}
<ul class="todo" aria-label="What needs someone">${todo}</ul>
${o.suggested}
<section aria-labelledby="h-all"><h2 id="h-all">${v.show === 'all' ? 'All answers' : e(SHOWS[v.show])}</h2>${sift}<p role="status">${count(shown.length, 'answer')}${filtered ? ` of ${all.length}. <a href="/desk/answers">Show everything</a>` : ''}</p>${table}</section>${notes}`);
}

/** What someone has typed into the editor, as text. */
export interface Typed {
  question: string;
  topic: string;
  body: string;
  tags: string;
  words: string;
  sources: string;
  homes: string[];
  check_on: string;
}

export function typedFor(a: AnswerText & { checkOn?: string | null }): Typed {
  return { question: a.question, topic: a.topic, body: a.body, tags: a.tags.join(', '), words: a.words.join(', '), sources: a.sources.join('\n'), homes: a.homes, check_on: a.checkOn || '' };
}

/** For the plain box. The editor with buttons hides it (docs/editor.md). */
const FORMAT_HELP = `<details class="help" data-plain><summary>How to add links, lists and bold</summary><ul>
<li><code>**bold**</code> makes <strong>bold</strong>.</li>
<li>Start a line with <code>- </code> for a bullet, or <code>1. </code> for a numbered list. Leave an empty line between paragraphs.</li>
<li><code>[the rules](/library/rules)</code> links those words to a page here or to an <code>https://</code> address. A web address on its own becomes a link too.</li>
<li>Start a line with <code>#### </code> for a small heading.</li></ul></details>`;

export interface EditorParts {
  typed: Typed;
  /** Topics and tags already in use, to choose from. */
  topics: string[];
  tags: string[];
  canAct: boolean;
  problems: string[];
  notice?: string;
  /** What the typed text would look like, when they asked to see it. */
  preview?: AnswerText;
  /** The text began as an AI draft. */
  helper?: boolean;
  /** For a new answer: the reader's note it's for. */
  note?: NoteRow | null;
  /** The AI helper can draft here. */
  aiOn?: boolean;
  /** The AI's draft, and what it read. */
  draft?: AnswerDraft;
  /** For an answer that exists. */
  answer?: DeskAnswer;
  log?: LogRow[];
  /** An earlier text to look at. */
  past?: VersionRow | null;
  /** The text on the site, when a draft is waiting. */
  liveText?: VersionRow | null;
  /** The card about the home page's suggested questions, as HTML. */
  suggest?: string;
  today: string;
}

function look(pack: Pack, label: string, a: AnswerText): string {
  const names = homeNames(pack, a);
  return `<section class="look" aria-label="${e(label)}"><p class="label">${e(label)}</p><h2>${e(a.question)}</h2>${names.length ? `<p>${homeBadges(pack, a)}</p>` : ''}<div class="reply">${bodyHtml(a.body).replace(/<(\/?)h4/g, '<$1h3')}</div>${sourcesList(a)}${a.tags.length ? `<p class="meta" style="margin-top:12px">Tags: ${e(a.tags.join(', '))}</p>` : ''}</section>`;
}

const HOW: Record<VersionHow, string> = { file: 'from a file', typed: 'typed here', helper: 'began as an AI draft', restored: 'an earlier text put back' };
const DID: Record<LogRow['what'], string> = { published: 'Published', drafted: 'Saved a draft', dropped: 'Threw the draft away', hidden: 'Took it off the site', checked: 'Checked it is still right', dated: 'Changed the next check' };

function history(pack: Pack, a: DeskAnswer, log: LogRow[], open?: number): string {
  if (!log.length) return '';
  const items = log
    .map((l) => {
      const wrote = l.what === 'published' || l.what === 'drafted';
      const see = !wrote || !l.version_id || l.version_id === open ? '' : l.version_id === a.version ? ' · the text shown here' : ` · <a href="${deskHref(a.id)}?version=${l.version_id}#h-past">see this text</a>`;
      return `<li>${DID[l.what]}<br><small>${e(dayOf(pack, l.at))}, ${e(l.actor)}${wrote && l.how && l.how !== 'typed' ? ` · ${HOW[l.how]}` : ''}${see}</small></li>`;
    })
    .join('');
  return `<section class="card" aria-labelledby="h-past-list"><h2 id="h-past-list" style="font-size:20px">History</h2><ul class="past">${items}</ul></section>`;
}

/** Writing a new answer or changing one. */
export function editorPage(pack: Pack, p: EditorParts): string {
  const { typed: t, answer: a } = p;
  const types = pack.community.homeTypes;
  const helperName = pack.community.assistant?.name || 'the AI helper';
  const action = a ? deskHref(a.id) : '/desk/answers/new';
  const form = `<form class="stack" method="post" action="${action}">${a ? `<input type="hidden" name="seen" value="${a.rev}">` : ''}${p.helper ? '<input type="hidden" name="helper" value="1">' : ''}${p.note ? `<input type="hidden" name="note" value="${p.note.id}">` : ''}
<div><label for="question">Question <span class="hint">The way a neighbor would ask it.</span></label><input id="question" name="question" type="text" maxlength="${ANSWER_MAX.question}" required value="${e(t.question)}"></div>
<div><label for="body">Answer <span class="hint">Put the short answer first, then the details.</span></label><textarea id="body" name="body" maxlength="${ANSWER_MAX.body}" required data-editor="article">${e(t.body)}</textarea>${FORMAT_HELP}</div>
<div class="pair"><div><label for="topic">Topic <span class="hint">Pick one or type a new one.</span></label><input id="topic" name="topic" type="text" list="topics" maxlength="${ANSWER_MAX.topic}" required value="${e(t.topic)}"><datalist id="topics">${p.topics.map((x) => `<option value="${e(x)}"></option>`).join('')}</datalist></div>
<div><label for="tags">Tags <span class="hint">Separate with commas.</span></label><input id="tags" name="tags" type="text" value="${e(t.tags)}"></div></div>
${p.tags.length ? `<p class="meta" style="margin:-10px 0 0">Tags in use: ${e(p.tags.join(', '))}</p>` : ''}
<div><label for="words">Search words <span class="hint">Other words people might type, separated with commas, such as “garbage” for trash. Readers don't see them, but the search and ${e(helperName)} use them.</span></label><textarea class="short" id="words" name="words">${e(t.words)}</textarea></div>
<div><label for="sources">Sources <span class="hint">One on each line, such as <span data-plain>“Rules 5” or [Rules 5](/library/rules/2).</span><span data-visual hidden>“Rules 5”. To lead people to the page, select the words and press Link.</span></span></label><textarea class="short" id="sources" name="sources" data-editor="links">${e(t.sources)}</textarea></div>
${types.length > 1 ? `<fieldset><legend>Who it's for</legend><p class="meta" style="margin:0">Leave these empty when it's for every home.</p>${types.map((h) => `<label class="radio"><input type="checkbox" name="homes" value="${e(h.id)}"${t.homes.includes(h.id) ? ' checked' : ''}> ${e(h.label)}</label>`).join('')}</fieldset>` : ''}
<div><label for="check_on">Check again on <span class="hint">Optional. The desk reminds you, and after this day the page says the answer is due for a check.</span></label><input id="check_on" name="check_on" type="date" value="${e(t.check_on)}"></div>
${p.canAct ? `<div class="press"><button class="btn" type="submit" name="action" value="publish">Publish</button><button class="btn outline" type="submit" name="action" value="draft">Save as a draft</button><button class="btn outline" type="submit" name="action" value="preview">Preview</button></div>` : ''}</form>`;

  const parts: string[] = [];
  if (!a && p.note) parts.push(`<section class="card"><h2 style="font-size:20px">A reader asked</h2><p class="pre" style="margin:0">${e(p.note.text)}</p></section>`);
  if (!a && p.aiOn && p.canAct && !p.draft) {
    parts.push(`<section class="card" aria-labelledby="h-ai"><h2 id="h-ai" style="font-size:20px">Start with a draft from ${e(helperName)}</h2><p>${e(helperName)} reads the published answers and the documents, writes a first draft and lists where each point came from. You check it, change it and decide whether to publish.</p>
<form class="stack" method="post" action="/desk/answers/new">${p.note ? `<input type="hidden" name="note" value="${p.note.id}">` : ''}<div><label for="ai-q">Question</label><input id="ai-q" name="question" type="text" maxlength="${ANSWER_MAX.question}" required value="${e(t.question)}"></div><div><button class="btn outline" type="submit" name="action" value="ai">Write a draft</button></div></form></section>`);
  }
  if (p.draft?.sources.length) {
    parts.push(`<section class="card" aria-labelledby="h-read"><h2 id="h-read" style="font-size:20px">What ${e(helperName)} read</h2><p>Check each point in the draft against these.</p><ol class="hits">${p.draft.sources
      .map((s) => `<li><p class="meta">${s.fixes ? `<a href="/explorer?part=${e(s.fixes)}">${e(s.title)}</a> · Who fixes this?` : s.answer ? `<a href="/faq/${e(s.answer.id)}">${e(s.title)}</a> · Questions and answers` : citation(s, '')}</p><details><summary>Read it</summary><p class="pre">${e(s.text)}</p></details></li>`)
      .join('')}</ol></section>`);
  }
  if (a) {
    const button = (value: string, words: string, extra = '') => `<form method="post" action="${action}"><input type="hidden" name="seen" value="${a.rev}"><input type="hidden" name="action" value="${value}">${extra}<button class="btn outline" type="submit">${words}</button></form>`;
    const acts = p.canAct
      ? `<div class="press">${a.live ? button('check', 'Still right') : ''}${a.draft ? button('drop', 'Throw the draft away') : ''}${a.live ? button('hide', 'Take it off the site') : ''}</div>${a.live ? '<p class="meta" style="margin:10px 0 0">“Still right” notes that you checked it today and sets the next check a year from now.</p>' : ''}`
      : '';
    parts.push(`<section class="card" aria-labelledby="h-state"><h2 id="h-state" style="font-size:20px">Where it is</h2><p>${stateBadge(a)}</p>
<dl class="facts" style="margin-bottom:14px"><dt>Last checked</dt><dd>${a.checkedOn ? `${e(showDate(a.checkedOn))}${a.checkedBy ? `, ${e(a.checkedBy)}` : ''}` : 'Never'}</dd><dt>Check again</dt><dd>${a.checkOn ? `${e(showDate(a.checkOn))}${a.checkOn <= p.today ? ' <span class="due late">(due)</span>' : ''}` : 'No date set'}</dd></dl>
${a.live ? `<p><a href="${answerHref(a.id)}">See it on the site</a></p>` : ''}${acts}</section>`);
    if (p.suggest) parts.push(p.suggest);
    parts.push(history(pack, a, p.log || [], p.past?.version));
  }

  const lead = p.draft?.status === 'answered'
    ? `<p class="callout"><strong>This is ${e(helperName)}'s draft.</strong> Nothing is saved yet. Check each point against what it read, then publish it or save it as a draft.</p>`
    : a?.live && a.draft
      ? '<p class="callout">A draft is waiting, and this form shows it. The site still shows the earlier text until you publish.</p>'
      : '';
  const past = p.past
    ? `<div id="h-past">${look(pack, `The text from ${dayOf(pack, p.past.at)}, ${p.past.actor}`, p.past)}${p.canAct && a ? `<form method="post" action="${action}" style="margin:-8px 0 24px"><input type="hidden" name="seen" value="${a.rev}"><input type="hidden" name="version" value="${p.past.version}"><button class="btn outline" type="submit" name="action" value="restore">Bring this text back as a draft</button></form>` : ''}</div>`
    : '';
  const live = p.liveText ? `<details><summary>What the site shows now</summary>${look(pack, 'On the site', p.liveText)}</details>` : '';
  return deskPage(pack, a ? a.question : 'New answer', `${deskHead(a ? 'Edit an answer' : 'Write a new answer', UP)}
${p.notice ? `<p class="card" role="status">${e(p.notice)}</p>` : ''}${problemsBox(p.problems)}${lead}
${p.preview ? look(pack, 'Preview. Nothing is saved yet', p.preview) : ''}${past}
<div class="edit"><div>${form}${live}</div><div>${parts.join('')}</div></div>`);
}

/** Bringing in a file: paste it, see what it would change, then save. */
export function importAnswersPage(pack: Pack, o: { text: string; plan?: ImportPlan; stamp?: number; problems: string[]; packHasMore: number }): string {
  const { plan, text } = o;
  const n = plan ? plan.added.length + plan.changed.length : 0;
  const list = (title: string, items: string[]) => (items.length ? `<h3>${title} (${items.length})</h3><ul>${items.map((i) => `<li>${i}</li>`).join('')}</ul>` : '');
  const preview = plan
    ? `<section aria-labelledby="h-plan"><h2 id="h-plan">What this file would change</h2>
${n ? '' : '<p role="status">Nothing. Every answer in the file is already here, word for word.</p>'}
${list('New', plan.added.map((a) => `${e(a.question)} <small>(${e(a.topic)})</small>`))}
${list('Changed', plan.changed.map((c) => `<a href="${deskHref(c.before.id)}">${e(c.answer.question)}</a> <small>(${e(c.fields.join(', '))}${c.before.draft ? '; replaces a waiting draft' : ''})</small>`))}
${plan.same ? `<p>${count(plan.same, 'answer')} in the file ${plan.same === 1 ? 'is' : 'are'} the same as here.</p>` : ''}<p>Answers the file doesn't mention stay as they are.</p>
${n ? `<form class="stack" method="post" action="/desk/answers/import"><input type="hidden" name="stamp" value="${o.stamp ?? 0}"><input type="hidden" name="text" value="${e(text)}"><div class="press"><button class="btn" type="submit" name="action" value="drafts">Save ${n === 1 ? 'it as a draft' : `all ${n} as drafts`}</button><button class="btn outline" type="submit" name="action" value="publish">Publish ${n === 1 ? 'it' : `all ${n}`} now</button></div></form>` : ''}</section>`
    : '';
  const more = o.packHasMore && !plan
    ? `<form class="card" method="post" action="/desk/answers/import"><p style="margin-top:0">The file in the settings repository has ${count(o.packHasMore, 'question')} that ${o.packHasMore === 1 ? "isn't" : "aren't"} here.</p><button class="btn outline" type="submit" name="action" value="from-pack">Compare with that file</button></form>`
    : '';
  return deskPage(pack, 'Bring in a file', `${deskHead('Bring in a file', UP)}${problemsBox(o.problems)}${preview}${more}
<form class="stack" method="post" action="/desk/answers/import" style="margin-top:24px"><div><label for="text">${plan ? 'Or paste another file' : 'The questions and answers'} <span class="hint">Paste the text of a file in the same format as <a href="/faq.md">the published answers</a>. You'll see what it changes before anything is saved.</span></label><textarea id="text" name="text" required style="min-height:260px">${plan ? '' : e(text)}</textarea></div><div><button class="btn${plan ? ' outline' : ''}" type="submit" name="action" value="preview">See what it changes</button></div></form>`);
}
