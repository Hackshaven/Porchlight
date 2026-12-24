// The review screen for architectural requests: the list, one request's review, its letter, and past
// decisions. Text from people is escaped. docs/reviews.md says what each part is for.

import type { LawLimit, Pack, ReviewItem } from './types.ts';
import { renderAnswer } from './ask.ts';
import { showDate, today } from './clocks.ts';
import { modelName } from './drafting.ts';
import type { FileRow } from './files.ts';
import { paintGroupFor } from './homes.ts';
import { escapeHtml as e, inline, messageHtml } from './markdown.ts';
import { answerList, atDesk, boardOnlyBadge, dueText, fileGroups, problemsBox, stampText, statusBadge } from './pages-requests.ts';
import { layout } from './render.ts';
import { DECISION_CLOCK, STATUSES, timeZoneOf, type ClockRow, type EventRow, type RequestRow } from './requests.ts';
import { NOT_FOR_AI } from './review-ai.ts';
import {
  answerFor, askDraft, changeOptions, checkSeen, draftLetter, earliestDue, itemsFor, lastRevision, limitsFor, listOf, OUTCOMES, ownWords, REVIEW_MAX, sameHome, similarTo, stageOf, STAGES, valuesOf, VIEWS,
  type CheckRow, type DecisionRow, type DecisionValues, type Facts, type Outcome, type QueueRow, type ReviewRow, type Stage, type View, type ViewRow,
} from './reviews.ts';

export const REVIEWS = '/desk/reviews';
export const DECISIONS = `${REVIEWS}/decisions`;
export const reviewHref = (id: string) => `${REVIEWS}/${encodeURIComponent(id)}`;

const main = (inner: string) => `<main id="content"><div class="wrap">${inner}</div></main>`;

const STYLE = `
.steps{list-style:none;margin:20px 0 8px;padding:0;display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px}
.steps a{display:flex;flex-direction:column;gap:2px;height:100%;min-height:44px;padding:10px 12px;border:1px solid var(--line);border-top:4px solid var(--line);border-radius:6px;background:var(--raised);color:var(--ink);text-decoration:none;font-weight:700;font-size:15px;line-height:1.3}
.steps a:hover{border-color:var(--muted)}.steps .on{border-top-color:var(--brand)}
.steps small{font-weight:400;color:var(--muted)}
.step{scroll-margin-top:12px;margin:0 0 40px;padding-top:20px;border-top:1px solid var(--line)}.step>h2{font-size:24px}.step>h3:not(h2+h3){margin-top:28px}
.checks{list-style:none;margin:0 0 16px;padding:0}
.checks>li{padding:14px 0;border-bottom:1px solid var(--line)}
.checks legend{font-weight:400;margin-bottom:2px}.checks legend a{white-space:nowrap}
.checks .hint,.checks .wrote,.checks .who{font-size:15px;color:var(--muted);margin:2px 0}
.checks .wrote{color:var(--ink);background:var(--tint);border-radius:4px;padding:6px 10px;margin:6px 0;overflow-wrap:anywhere}
.picks{display:flex;flex-wrap:wrap;gap:0 20px;align-items:center}
.picks input[type=text]{flex:1 1 220px;width:auto;min-height:44px;padding:8px 10px;font-size:16px}
.limits{list-style:none;margin:0 0 16px;padding:0;display:grid;gap:10px}.limits li{background:var(--warm);border-radius:6px;padding:12px 16px;font-size:16px}.limits p{margin:0 0 4px}.limits p:last-child{margin:0}
.past{list-style:none;margin:0 0 16px;padding:0;display:grid;gap:12px}.past>li{background:var(--raised);border:1px solid var(--line);border-radius:6px;padding:14px 16px;overflow-wrap:anywhere}.past p{margin:0 0 4px}.past p:last-child{margin:0}
main section h2:not(:first-child){margin-top:32px}
details>summary::before{content:'\\25B8' / '';margin-right:8px}details[open]>summary::before{content:'\\25BE' / ''}
.ai{border-left:6px solid var(--line);margin-top:24px}.ai p,.ai li{font-size:16px}
.letter{background:var(--raised);border:1px solid var(--line);border-radius:6px;padding:24px;overflow-wrap:anywhere}
.boxes{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:0 16px}
input[type=date],input[type=search]{min-height:48px;padding:10px 12px;border:1px solid var(--muted);border-radius:6px;background:var(--raised);color:var(--ink);font:17px/1.4 var(--body);max-width:100%}
input[type=search]{width:100%}
.finder{display:flex;flex-wrap:wrap;gap:12px;align-items:end;margin:0 0 20px}.finder>div{flex:1 1 220px}.finder label{display:block;font-weight:700;margin-bottom:6px}
@media (max-width:1000px){.steps{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media (max-width:520px){.steps{grid-template-columns:repeat(2,minmax(0,1fr))}.picks{column-gap:12px}.picks .radio{gap:6px}.picks input[type=text]{flex-basis:100%}}
@media print{header.site,footer.site,.footer-sky,.skip,.demobar,.noprint{display:none!important}body{background:#fff}main{padding:0}.letter{border:0;padding:0;background:none}}
`;

const page = (pack: Pack, title: string, inner: string) => layout(pack, `${title} · Staff desk`, '/desk', main(inner), undefined, STYLE);

const outcomeBadge = (o: Outcome) => `<span class="badge${o === 'denied' ? ' owner' : ''}">${e(OUTCOMES[o])}</span>`;

const readOnly = '<p class="card"><strong>Read-only view.</strong> This sign-in can look at reviews but not change anything.</p>';

function tabs(on: 'review' | 'past'): string {
  const tab = (href: string, label: string, current: boolean) => `<li><a href="${href}"${current ? ' aria-current="true"' : ''}>${label}</a></li>`;
  return `<ul class="seg" style="margin-bottom:20px">${tab(REVIEWS, 'To review', on === 'review')}${tab(DECISIONS, 'Past decisions', on === 'past')}</ul>`;
}

const STARTS = 'The clock starts when everything is in.';

// ---------------------------------------------------------------------------
// The list

export function reviewsPage(pack: Pack, staff: string, rows: QueueRow[]): string {
  const { note } = pack.reviews!;
  const staged = rows.map((r) => ({ r, stage: stageOf(r) }));
  const due = (r: QueueRow, stage: Stage) => {
    if (r.due_on) return dueText(pack, r.due_on);
    if (stage === 'owner') return `<small>${STARTS}</small>`;
    if (stage !== 'check') return '<small>No clock running</small>';
    const first = earliestDue(pack, r.created_at);
    return first ? `<small>Not started. If it was complete the day it came in, it's due ${dueText(pack, first)}.</small>` : '<small>None</small>';
  };
  const waiting = staged.filter(({ stage }) => stage !== 'work' && stage !== 'done');
  const work = staged.filter(({ stage }) => stage === 'work').sort((a, b) => (a.r.finish_by || '9999').localeCompare(b.r.finish_by || '9999'));
  const done = staged.filter(({ stage }) => stage === 'done');
  const name = (r: QueueRow) => `<th scope="row"><a href="${reviewHref(r.id)}">${e(r.id)}</a></th><td>${e(r.title)}${r.where_text ? `<br><small>${e(r.where_text)}</small>` : ''}${r.board_only ? `<br>${boardOnlyBadge}` : ''}</td>`;
  const table = waiting.length
    ? `<div class="table-wrap"><table><thead><tr><th scope="col">Request</th><th scope="col">Change</th><th scope="col">Next step</th><th scope="col">Decide by</th><th scope="col">Views so far</th></tr></thead><tbody>${waiting
        .map(({ r, stage }) => `<tr>${name(r)}<td><strong>${e(STAGES[stage])}</strong>${stage === 'check' && r.status === 'waiting' ? '<br><small>The owner wrote back.</small>' : ''}</td><td>${due(r, stage)}</td><td>${r.views || '<small>None</small>'}</td></tr>`)
        .join('')}</tbody></table></div>`
    : '<p>Nothing is waiting for a review.</p>';
  const list = (items: typeof staged, text: (r: QueueRow) => string) => `<ul class="past">${items.map(({ r }) => `<li><p><a href="${reviewHref(r.id)}"><strong>${e(r.id)}: ${e(r.title)}</strong></a>${r.where_text ? `, ${e(r.where_text)}` : ''}</p><p>${outcomeBadge(r.outcome!)} ${text(r)}</p></li>`).join('')}</ul>`;
  return page(pack, 'Architectural reviews', `<p class="label"><a href="/desk">Staff desk</a> · ${atDesk(staff)}</p><h1>Architectural reviews</h1>
${tabs('review')}
${note ? `<p class="callout">${inline(note)}</p>` : ''}
${table}
${work.length ? `<section aria-labelledby="h-work"><h2 id="h-work">Approved, work under way</h2>${list(work, (r) => (r.finish_by ? `Finish by ${dueText(pack, r.finish_by)}` : 'No finish date set'))}</section>` : ''}
${done.length ? `<section aria-labelledby="h-done"><h2 id="h-done">Decided, still open on the desk</h2><p>Close each one on its request page when nothing is left to do.</p>${list(done, (r) => (r.finished_on ? `Work finished ${e(showDate(r.finished_on))}` : ''))}</section>` : ''}`);
}

// ---------------------------------------------------------------------------
// One review

/** The AI's first read, as it was saved. */
export interface FirstReadView {
  text: string;
  sources: Array<{ label: string; href: string }>;
  model: string;
  at: string;
  by: string;
}

export interface ReviewView {
  staff: string;
  canAct: boolean;
  req: RequestRow;
  events: EventRow[];
  clocks: ClockRow[];
  files: FileRow[];
  facts: Facts;
  review: ReviewRow | null;
  checks: Map<string, CheckRow>;
  views: ViewRow[];
  /** The decision that stands, if there is one, then the ones it replaced. */
  decisions: DecisionRow[];
  /** Every past decision, for finding similar ones. */
  past: DecisionRow[];
  /** Other requests from the same home. */
  others: Array<Pick<RequestRow, 'id' | 'title' | 'status' | 'created_at'>>;
  /** The day the last piece came in from the sender. */
  lastPiece: string;
  /** Where the letter would be emailed: an address, or why it wouldn't be. */
  mail: { to: string } | { none: 'off' | 'no-address' };
  read: FirstReadView | null;
  /** Whether there's an AI to ask. */
  ai: boolean;
  done?: DoneKey;
  problems?: { at: StepId; list: string[] };
  /** The revision a form that came back was about. Without it, the forms are about the latest. */
  seen?: number;
  /** What someone typed in a form that came back. */
  typed?: {
    decision?: DecisionValues;
    text?: string;
    /** A letter that wasn't saved because the decision had changed: shown to copy from, not to send. */
    lost?: string;
    comment?: string;
    view?: string;
    on?: string;
    /** Checklist lines that couldn't be saved, by item id. */
    lines?: Record<string, { answer: string; note: string }>;
  };
}

export type StepId = 'about' | 'complete' | 'rules' | 'earlier' | 'views' | 'decision' | 'letter';

/** What to say after something was saved, and where. */
export const DONE = {
  facts: ['about', 'Saved. The checks below fit this change now.'],
  complete: ['complete', 'Saved.'],
  clock: ['complete', 'Marked complete. The owner can see the date the decision is due.'],
  asked: ['complete', 'Sent. The request now says "Waiting on you" to the owner.'],
  rules: ['rules', 'Saved.'],
  read: ['rules', 'The AI wrote a first read. Check each point against the rule it names.'],
  view: ['views', 'Saved. The other reviewers can read it.'],
  decision: ['decision', 'The decision is recorded. The owner has not been told yet: read the letter below and send it.'],
  letter: ['letter', 'The letter is saved. It has not been sent.'],
  sent: ['letter', 'Sent. The letter is on the owner\'s request page.'],
  reopened: ['decision', 'The earlier decision is kept below as replaced. Record the new one when it\'s made.'],
  finished: ['letter', 'Saved.'],
} as const satisfies Record<string, readonly [StepId, string]>;
export type DoneKey = keyof typeof DONE;

/** The words for yes and no, for each checklist. */
const PICKS = {
  complete: { yes: "It's here", no: 'Missing', na: "Doesn't apply" },
  rules: { yes: 'Fits', no: "Doesn't fit", na: "Doesn't apply" },
} as const;

const sourceLink = (s: ReviewItem['source']) => (!s ? '' : s.href ? ` <a href="${e(s.href)}">${e(s.label)}</a>` : ` <small>${e(s.label)}</small>`);

function checklist(pack: Pack, v: ReviewView, which: 'complete' | 'rules', items: ReviewItem[], canEdit: boolean): string {
  const words = PICKS[which];
  const types = new Map(pack.community.homeTypes.map((t) => [t.id, t.label]));
  const rows = items.map((item) => {
    const c = v.checks.get(item.id);
    const wrote = answerFor(item, v.facts.answers);
    const only = item.homes && !v.facts.homeType ? ` <span class="badge ask">${e(item.homes.map((h) => types.get(h) || h).join(', '))} only</span>` : '';
    const text = `${inline(item.label)}${sourceLink(item.source)}${only}`;
    const extra = `${item.hint ? `<p class="hint">${inline(item.hint)}</p>` : ''}${wrote ? `<p class="wrote"><strong>${e(wrote.question)}</strong> ${e(wrote.answer)}</p>` : ''}`;
    const who = c ? `<p class="who">${canEdit ? '' : `<strong>${words[c.answer]}</strong>${c.note ? `: ${e(c.note)}` : ''}. `}${e(c.actor)}, ${e(stampText(pack, c.at))}</p>` : canEdit ? '' : '<p class="who">Not checked.</p>';
    if (!canEdit) return `<li>${text}${extra}${who}</li>`;
    const line = v.typed?.lines?.[item.id] ?? { answer: c?.answer || '', note: c?.note || '' };
    const radio = (a: keyof typeof words) => `<label class="radio"><input type="radio" name="c-${e(item.id)}" value="${a}"${line.answer === a ? ' checked' : ''}> ${words[a]}</label>`;
    return `<li><fieldset><legend>${text}</legend>${extra}<div class="picks">${radio('yes')}${radio('no')}${radio('na')}<label class="sr" for="n-${e(item.id)}">Note on this line</label><input type="text" id="n-${e(item.id)}" name="n-${e(item.id)}" maxlength="${REVIEW_MAX.note}" placeholder="Note" value="${e(line.note)}"></div><input type="hidden" name="was-${e(item.id)}" value="${e(checkSeen(c))}">${who}</fieldset></li>`;
  });
  if (!rows.length) return '<p>No checks are set up for this kind of change.</p>';
  const list = `<ul class="checks">${rows.join('')}</ul>`;
  return canEdit ? `<form method="post" action="${reviewHref(v.req.id)}#${which}"><input type="hidden" name="action" value="checks"><input type="hidden" name="list" value="${which}">${list}<button class="btn outline" type="submit">Save these checks</button></form>` : list;
}

const checked = (v: ReviewView, items: ReviewItem[]) => items.filter((i) => v.checks.has(i.id)).length;

function limitCards(limits: LawLimit[]): string {
  const card = (l: LawLimit) => `<li><p><strong>${e(l.label)}</strong></p><p>${e(l.text)} <a href="${e(l.url)}">${e(l.citation)}</a></p></li>`;
  const own = limits.filter((l) => l.topic !== 'any');
  const always = limits.filter((l) => l.topic === 'any');
  return `${own.length ? `<ul class="limits">${own.map(card).join('')}</ul>` : ''}${always.length ? `<details><summary>Limits on every decision</summary><ul class="limits">${always.map(card).join('')}</ul></details>` : ''}`;
}

/** One past decision, in a list. */
function pastItem(d: DecisionRow, badge = ''): string {
  const href = d.request_id ? reviewHref(d.request_id) : `${DECISIONS}/${d.id}`;
  const more = [
    ['Conditions', d.conditions],
    ['Reasons', d.reasons],
    ['Variance', d.variance],
  ].filter(([, text]) => text) as Array<[string, string]>;
  return `<li><p>${outcomeBadge(d.outcome)}${badge} <a href="${href}"><strong>${e(d.about)}</strong></a></p>
<p><small>${[showDate(d.decided_on), d.place || '', d.request_id || '', listOf(d.changes).join(', ')].filter(Boolean).map(e).join(' · ')}</small></p>
${more.map(([name, text]) => `<p class="pre"><strong>${name}:</strong> ${e(text)}</p>`).join('')}</li>`;
}

function firstReadCard(pack: Pack, v: ReviewView, canEdit: boolean): string {
  const kept = Boolean(v.req.board_only);
  const ask = v.ai && canEdit && !kept;
  const button = (label: string) => `<form method="post" action="${reviewHref(v.req.id)}#rules"><input type="hidden" name="action" value="read"><button class="btn outline" type="submit">${label}</button></form>`;
  if (!v.read) {
    return ask
      ? `<section class="card ai" aria-labelledby="h-ai"><h3 id="h-ai">Ask an AI for a first read</h3><p>It lists what looks missing and which rules apply, with a link to each rule. It doesn't say how to decide. It reads the answers without the sender's name, address or contact details, and it can't see photos or files. It takes up to half a minute.</p>${button('Get a first read')}</section>`
      : v.ai && canEdit && kept
        ? `<p><small>${NOT_FOR_AI}</small></p>`
        : '';
  }
  const { read } = v;
  const { html } = renderAnswer(read.text, read.sources.length);
  const since = v.events.some((ev) => ev.actor === 'requester' && ev.kind === 'message' && ev.at > read.at);
  return `<section class="card ai" aria-labelledby="h-ai"><h3 id="h-ai">An AI's first read</h3><p class="meta">Written by ${e(modelName(read.model))} on ${e(stampText(pack, read.at))}, for ${e(read.by)}. It can be wrong, and it can't see photos or files. Check each point against the rule.</p>${since ? `<p><strong>The owner has written since, so it doesn't cover everything.</strong></p>` : ''}${html}
<details><summary>What it read (${read.sources.length})</summary><ol>${read.sources.map((s, i) => `<li id="source-${i + 1}"><a href="${e(s.href)}">${e(s.label)}</a></li>`).join('')}</ol></details>${ask ? button('Read it again') : ''}</section>`;
}

const checkboxes = (options: string[], picked: string[], legend: string) =>
  options.length ? `<fieldset><legend>${legend}</legend><div class="boxes">${options.map((o) => `<label class="radio"><input type="checkbox" name="changes" value="${e(o)}"${picked.includes(o) ? ' checked' : ''}> ${e(o)}</label>`).join('')}</div></fieldset>` : '';

/** The fields both decision forms share. `earlier`: it's from old papers, which may know less. */
function decisionFields(d: DecisionValues, day: string, earlier: boolean): string {
  const box = (name: 'conditions' | 'reasons' | 'variance', label: string, hint: string, rows: number) =>
    `<div><label for="d-${name}">${label} <span class="hint">${hint}</span></label><textarea id="d-${name}" name="${name}" maxlength="${REVIEW_MAX[name]}" rows="${rows}" style="min-height:0">${e(d[name])}</textarea></div>`;
  const line = (name: 'about' | 'place' | 'how' | 'vote' | 'source', label: string, hint: string, required = false) =>
    `<div><label for="d-${name}">${label}${hint ? ` <span class="hint">${hint}</span>` : ''}</label><input type="text" id="d-${name}" name="${name}" maxlength="${REVIEW_MAX[name]}"${required ? ' required' : ''} value="${e(d[name])}"></div>`;
  return `<fieldset><legend>What was decided?</legend>${(Object.keys(OUTCOMES) as Outcome[]).map((o) => `<label class="radio"><input type="radio" name="outcome" value="${o}"${d.outcome === o ? ' checked' : ''} required> ${e(OUTCOMES[o])}</label>`).join('')}</fieldset>
${line('about', 'The change, in one line', 'Reviewers see it later as a past decision. Leave out names.', true)}
${line('place', 'Address', '')}
<div><label for="d-on">Day of the decision</label><input type="date" id="d-on" name="decided_on" max="${day}" required value="${e(d.decided_on)}"></div>
${line('how', 'How it was decided', earlier ? 'Such as the meeting it was decided at.' : 'Such as "at the January 5 board meeting". The letter says this.', !earlier)}
${line('vote', 'The vote', 'Such as "3 to 0". The letter leaves it out.')}
${box('conditions', 'Conditions', 'One on each line. For "approved with conditions" or "approved in part".', 4)}
${box('reasons', 'Reasons', 'For a denial, or the part not approved: each reason, and the rule it comes from.', 4)}
${box('variance', 'Variance', 'Only if the approval sets a rule aside: which rule, and why.', 2)}
<div><label for="d-finish">Finish the work by <span class="hint">Optional.</span></label><input type="date" id="d-finish" name="finish_by" value="${e(d.finish_by)}"></div>
${earlier ? line('source', 'Where the record is', 'Such as the letter, the minutes or the folder it came from.') : ''}`;
}

function decisionFacts(d: DecisionRow): string {
  const rows: Array<[string, string]> = [
    ['Decision', outcomeBadge(d.outcome)],
    ['Change', `${e(d.about)}${d.place ? `<br><small>${e(d.place)}</small>` : ''}`],
    ['Decided', `${e(showDate(d.decided_on))}${d.how ? `, ${e(d.how)}` : ''}`],
    ['Vote', e(d.vote || '')],
    ['Conditions', d.conditions ? `<span class="pre">${e(d.conditions)}</span>` : ''],
    ['Reasons', d.reasons ? `<span class="pre">${e(d.reasons)}</span>` : ''],
    ['Variance', d.variance ? `<span class="pre">${e(d.variance)}</span>` : ''],
    ['Finish by', d.finish_by ? e(showDate(d.finish_by)) : ''],
    ['Finished', d.finished_on ? e(showDate(d.finished_on)) : ''],
    ['Record', e(d.source || '')],
  ];
  return `<dl class="facts">${rows.filter(([, html]) => html).map(([k, html]) => `<dt>${k}</dt><dd>${html}</dd>`).join('')}</dl>`;
}

export function reviewPage(pack: Pack, v: ReviewView): string {
  const { req, facts } = v;
  const setup = pack.reviews!;
  const here = reviewHref(req.id);
  const day = today(timeZoneOf(pack));
  const closed = req.status === 'closed';
  const [decision, ...replaced]: [DecisionRow | undefined, ...DecisionRow[]] = v.decisions[0]?.replaced_at ? [undefined, ...v.decisions] : [v.decisions[0], ...v.decisions.slice(1)];
  const sent = Boolean(decision?.sent_at);
  // A closed request, or one whose letter went out, is a record to read.
  const canEdit = v.canAct && !closed && !sent;
  const clock = v.clocks.find((c) => c.rule_id === DECISION_CLOCK && !c.stopped_on);
  const stopped = v.clocks.filter((c) => c.rule_id === DECISION_CLOCK && c.stopped_on).at(-1);
  const isComplete = Boolean(clock || (decision && stopped));
  const days = pack.community.clocks?.architecturalDecisionDays;
  const complete = itemsFor(setup.complete, facts);
  const rules = itemsFor(setup.rules, facts);
  const missing = complete.filter((i) => v.checks.get(i.id)?.answer === 'no');
  const similar = similarTo(v.past, facts.changes, req.id);
  const atHome = v.past.filter((d) => d.request_id !== req.id && sameHome(d.place, req.where_text));
  const options = changeOptions(pack);
  const homeType = pack.community.homeTypes.find((t) => t.id === facts.homeType);
  const group = req.where_text ? paintGroupFor(pack, req.where_text) : null;
  const files = fileGroups(pack, v.files, v.events, `/desk/r/${req.id}/f/`, { requestId: req.id, canAct: false });
  const laterFiles = v.events.map((ev) => (ev.kind === 'opened' ? '' : files.forEvent(ev))).filter(Boolean).join('');
  const messages = v.events.filter((ev) => ev.actor === 'requester' && ev.kind === 'message' && ev.detail);

  const news = (at: StepId) => {
    const done = v.done && DONE[v.done][0] === at && !v.problems ? `<p role="status" class="callout">${e(DONE[v.done][1])}</p>` : '';
    return v.problems?.at === at ? problemsBox(v.problems.list) : done;
  };
  const step = (id: StepId, n: number, title: string, inner: string) => `<section class="step" id="${id}" aria-labelledby="h-${id}"><h2 id="h-${id}">${n}. ${title}</h2>${news(id)}${inner}</section>`;
  const form = (action: string, at: StepId, inner: string, cls = 'stack') => `<form method="post" action="${here}#${at}" class="${cls}"><input type="hidden" name="action" value="${action}">${inner}</form>`;
  const seen = `<input type="hidden" name="seen" value="${v.seen ?? lastRevision(v.decisions)}">`;

  // What kind of change it is.
  const kinds = `${facts.changes.length ? facts.changes.map((c) => `<span class="badge">${e(c)}</span>`).join(' ') : '<strong>The kind of change isn\'t set yet.</strong>'}${homeType ? ` <span class="badge ask">${e(homeType.label)}</span>` : ''}`;
  const factsForm = canEdit
    ? `<details${facts.changes.length && homeType ? '' : ' open'}><summary>${facts.changes.length ? 'Change this' : 'Say what kind of change it is'}</summary>${form('facts', 'about', `<p class="hint" style="margin:0">The checks below depend on it.</p>${checkboxes(options, facts.changes, 'Kind of change')}<div><label for="home-type">Kind of home</label><select id="home-type" name="home_type"><option value="">Not sure</option>${pack.community.homeTypes.map((t) => `<option value="${e(t.id)}"${t.id === facts.homeType ? ' selected' : ''}>${e(t.label)}</option>`).join('')}</select></div><div><button class="btn outline" type="submit">Save</button></div>`)}</details>`
    : '';
  const wrote = ownWords(req, facts.answers);
  const asked = [wrote === null ? '' : `<div class="card pre">${e(wrote)}</div>`, facts.answers.length ? `<div class="card">${answerList(pack, facts.answers)}</div>` : ''].filter(Boolean).join('<div style="height:12px"></div>');

  // 1. Complete?
  const askForm = missing.length && !clock && !decision
    ? `<h3>Ask the owner for what's missing</h3>${form('ask', 'complete', `<div><label for="ask-text">Message to the owner <span class="hint">Written from the lines marked missing. Check it and change what you like. It goes on their request page${'to' in v.mail ? ' and to their email' : ''}, and the request says "${e(STATUSES.waiting)}".</span></label><textarea id="ask-text" name="text" maxlength="5000" required data-editor="message">${e(v.typed?.text ?? askDraft(pack, req, missing.map((item) => ({ item, note: v.checks.get(item.id)?.note ?? null }))))}</textarea></div><div><button class="btn" type="submit">Send it to the owner</button></div>`)}`
    : '';
  const completeForm = !clock && !decision && !missing.length && days
    ? `<h3>Mark it complete</h3>${form('complete', 'complete', `<div><label for="on">Everything was in on <span class="hint">The day the last piece came in, not the day someone looked. The ${days} days for a decision run from then, and the owner sees the date the decision is due.</span></label><input type="date" id="on" name="on" required min="${e(stampDay(pack, req.created_at))}" max="${day}" value="${e(v.typed?.on ?? v.lastPiece)}"></div><div><button class="btn" type="submit">The application is complete</button></div>`)}`
    : '';
  const clockLine = clock
    ? `<p class="callout">Complete as of ${e(showDate(clock.started_on))}. Decide by ${dueText(pack, clock.due_on)}. <a href="/desk/r/${e(req.id)}#h-clocks">Wrong date? Stop the clock on the request's page</a>, then set it again here.</p>`
    : stopped
      ? `<p>The application was complete as of ${e(showDate(stopped.started_on))}. The clock stopped ${e(showDate(stopped.stopped_on!))}.</p>`
      : '';
  const one = `${clockLine}${checklist(pack, v, 'complete', complete, canEdit)}${canEdit ? askForm + completeForm : ''}`;

  // 2. The rules
  const two = `${limitCards(limitsFor(pack, facts.changes))}${facts.changes.length ? '' : '<p>Say what kind of change it is, and the rules for it show here.</p>'}${checklist(pack, v, 'rules', rules, canEdit)}${firstReadCard(pack, v, canEdit)}`;

  // 3. Earlier decisions
  const others = v.others.length ? `<h3>Other requests from this home</h3><ul class="past">${v.others.map((o) => `<li><a href="${reviewHref(o.id)}">${e(o.id)}: ${e(o.title)}</a> ${statusBadge(o.status)} <small>${e(stampText(pack, o.created_at))}</small></li>`).join('')}</ul>` : '';
  const home = atHome.length ? `<h3>At this home</h3><ul class="past">${atHome.map((d) => pastItem(d)).join('')}</ul>` : '';
  const alike = similar.filter((d) => !atHome.includes(d));
  const three = `<p>Treating like requests alike is part of a fair review. When this one is different, say why in the reasons.</p>${home}${others}<h3>The same kind of change</h3>${
    alike.length ? `<ul class="past">${alike.slice(0, 6).map((d) => pastItem(d)).join('')}</ul>${alike.length > 6 ? `<p><a href="${DECISIONS}${facts.changes.length === 1 ? `?change=${encodeURIComponent(facts.changes[0])}` : ''}">See all ${alike.length}</a></p>` : ''}` : '<p>No past decisions on this kind of change are recorded here. There may be some in older papers.</p>'
  }<p><a href="${DECISIONS}">Search past decisions</a></p>`;

  // 4. Views
  const mine = v.views.find((x) => x.who === v.staff);
  const viewList = v.views.length
    ? `<ul class="past">${v.views.map((x) => `<li><p><strong>${e(x.who)}</strong>: ${e(VIEWS[x.view])} <small>${e(stampText(pack, x.at))}</small></p>${x.comment ? `<p class="pre">${e(x.comment)}</p>` : ''}</li>`).join('')}</ul>`
    : '<p>Nobody has written one yet.</p>';
  const picked = (v.typed?.view ?? mine?.view) as View | undefined;
  const four = `<p>Notes from the reviewers to each other. They aren't votes, and they don't decide anything.${setup.voting ? ` ${inline(setup.voting)}` : ''}</p>${viewList}${
    canEdit
      ? form('view', 'views', `<fieldset><legend>What do you think?</legend>${(Object.keys(VIEWS) as View[]).map((x) => `<label class="radio"><input type="radio" name="view" value="${x}"${picked === x ? ' checked' : ''} required> ${e(VIEWS[x])}</label>`).join('')}<p class="hint" style="margin:0">Step aside when it's your own request, a close neighbor's, or one you stand to gain or lose from.</p></fieldset><div><label for="comment">Why <span class="hint">Optional. Write it as if the owner may read it: it can be part of the association's records.</span></label><textarea id="comment" name="comment" maxlength="${REVIEW_MAX.comment}" rows="3" style="min-height:0">${e(v.typed?.comment ?? mine?.comment ?? '')}</textarea></div><div><button class="btn outline" type="submit">${mine ? 'Change my view' : 'Save my view'}</button></div>`)
      : ''
  }`;

  // 5. The decision
  const empty: DecisionValues = { outcome: '', about: subjectOf(req, facts), place: req.where_text || '', decided_on: '', how: '', vote: '', conditions: '', reasons: '', variance: '', finish_by: '', source: '', changes: facts.changes };
  const values = v.typed?.decision ?? (decision ? valuesOf(decision) : empty);
  const undo = decision && v.canAct && !closed
    ? `<details><summary>${sent ? 'Take this up again' : "This wasn't decided yet"}</summary>${form('reopen', 'decision', `${seen}<div><label for="why">Why <span class="hint">Stays with the earlier decision, for staff.${sent ? ' The owner sees the request go back to "Being reviewed", so write to them too. The decision clock doesn\'t start again by itself.' : ''}</span></label><input type="text" id="why" name="why" maxlength="${REVIEW_MAX.why}" required></div><div><button class="btn outline" type="submit">${sent ? 'Take it up again' : 'Take the decision back'}</button></div>`)}</details>`
    : '';
  const decisionForm = canEdit
    ? form('decision', 'decision', `${seen}${decisionFields(values, day, false)}<div><button class="btn" type="submit">${decision ? 'Change the decision' : 'Record the decision'}</button></div>`)
    : '';
  const five = `${decision ? `<div class="card">${decisionFacts(decision)}<p class="meta" style="margin:12px 0 0">Recorded by ${e(decision.created_by)}, ${e(stampText(pack, decision.created_at))}.${decision.updated_at !== decision.created_at && !sent ? ` Changed by ${e(decision.updated_by)}, ${e(stampText(pack, decision.updated_at))}.` : ''}</p></div>` : `<p>${e(setup.reviewer.charAt(0).toUpperCase() + setup.reviewer.slice(1))} decides. This records what they decided. Nothing on this page approves or denies a request by itself.${isComplete || !days ? '' : " This application hasn't been marked complete yet."}</p>`}
${canEdit && decision ? `<details${v.typed?.decision ? ' open' : ''}><summary>Change what's recorded</summary><p class="hint">The letter is written again from what you save here.</p>${decisionForm}</details>` : decisionForm}${undo}
${replaced.length ? `<h3>Replaced</h3><ul class="past">${replaced.map((d) => `<li><p>${outcomeBadge(d.outcome)} ${e(showDate(d.decided_on))}: ${e(d.about)}</p><p><small>Replaced ${e(stampText(pack, d.replaced_at!))} by ${e(d.replaced_by || '')}${d.replaced_why ? `: ${e(d.replaced_why)}` : ''}.${d.sent_at ? ` Its letter went out ${e(stampText(pack, d.sent_at))}.` : ''}</small></p></li>`).join('')}</ul>` : ''}`;

  // 6. The letter
  const mailNote = 'to' in v.mail
    ? `It's emailed to ${e(v.mail.to)} and shows on the owner's request page.`
    : v.mail.none === 'off'
      ? "This site doesn't email owners, so the letter shows only on their request page. Print it and mail it too."
      : 'The owner gave no email address, so the letter shows only on their request page. Print it and mail it too.';
  const mailed = sent && decision!.emailed === 0 ? '<p class="problems"><strong>The email didn\'t go out.</strong> Print the letter and mail it, so the owner has it in writing.</p>' : sent && decision!.emailed === null ? `<p>${'to' in v.mail ? 'No email about it is on record.' : 'It wasn\'t emailed.'} Print it and mail it if you haven't.</p>` : sent ? '<p>The email went out.</p>' : '';
  const finish = sent && decision!.outcome !== 'denied' && v.canAct
    ? decision!.finished_on
      ? form('finish', 'letter', `${seen}<input type="hidden" name="day" value=""><p style="margin:0">The work was finished ${e(showDate(decision!.finished_on))}.</p><button class="btn outline" type="submit">It isn't finished</button>`, 'inline-form')
      : `<h3>When the work is done</h3>${form('finish', 'letter', `${seen}<div><label for="day">The work was finished on</label><input type="date" id="day" name="day" required max="${day}" min="${e(decision!.decided_on)}" value="${day}"></div><div><button class="btn outline" type="submit">Mark it finished</button></div>`)}`
    : '';
  const letterText = v.typed?.text !== undefined && v.problems?.at === 'letter' ? v.typed.text : decision ? decision.letter ?? draftLetter(pack, req, decision, day) : '';
  const lost = v.typed?.lost ? `<details open><summary>What you had written</summary><p class="card pre">${e(v.typed.lost)}</p></details>` : '';
  const six = `${lost}${!decision
    ? '<p>Record the decision, and a letter is drafted from it here. Nothing goes to the owner until someone sends it.</p>'
    : sent
      ? `<p>Sent by ${e(decision.sent_by || '')} on ${e(stampText(pack, decision.sent_at!))}.</p>${mailed}<div class="letter">${messageHtml(decision.letter || '')}</div><p style="margin-top:16px"><a class="btn outline" href="${here}/letter">A page to print</a></p>${finish}`
      : canEdit
        ? `${form('send', 'letter', `${seen}<div><label for="letter-text">The letter <span class="hint">Drafted from the decision. Read it, and change what you like.</span></label><textarea id="letter-text" name="text" maxlength="${REVIEW_MAX.letter}" required data-editor="message" style="min-height:420px">${e(letterText)}</textarea></div><p style="margin:0">${mailNote} Sending also marks the request "${e(STATUSES.decided)}" and stops the decision clock.</p><div class="inline-form"><button class="btn" type="submit">Send the decision to the owner</button><button class="btn outline" type="submit" name="step" value="save">Save the letter for now</button></div>`)}${decision.letter ? form('rewrite', 'letter', `${seen}<button class="btn outline" type="submit">Start the letter again from the decision</button>`, 'inline-form') : ''}`
        : `<div class="letter">${messageHtml(letterText)}</div><p>It hasn't been sent.</p>`}`;

  const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const nav: Array<[StepId, string, string, boolean]> = [
    ['complete', 'Is it complete?', isComplete ? 'Complete' : missing.length ? `${missing.length} missing` : `${checked(v, complete)} of ${complete.length} checked`, isComplete],
    ['rules', 'What the rules say', rules.length ? `${checked(v, rules)} of ${rules.length} checked` : 'No checks yet', rules.length > 0 && checked(v, rules) === rules.length],
    ['earlier', 'Earlier decisions', similar.length || atHome.length ? count(new Set([...similar, ...atHome]).size, 'past decision') : 'None found', similar.length + atHome.length > 0],
    ['views', 'What reviewers think', v.views.length ? count(v.views.length, 'view') : 'None yet', v.views.length > 0],
    ['decision', 'The decision', decision ? OUTCOMES[decision.outcome] : 'Not recorded', Boolean(decision)],
    ['letter', 'The letter', sent ? 'Sent' : decision ? 'Not sent yet' : 'After the decision', sent],
  ];
  const contact = [req.contact_name ? e(req.contact_name) : '', req.contact_email ? `<a href="mailto:${e(req.contact_email)}">${e(req.contact_email)}</a>` : '', req.contact_phone ? e(req.contact_phone) : ''].filter(Boolean).join('<br>');
  const stage = stageOf(rowFor(v, clock, decision));
  const first = stage === 'check' && !missing.length ? earliestDue(pack, req.created_at) : null;
  const dueLine = clock ? `Decide by ${dueText(pack, clock.due_on)}` : first ? `The clock hasn't started. If the application was complete the day it came in, the decision is due ${dueText(pack, first)}.` : days && (stage === 'check' || stage === 'owner') ? STARTS : '';

  return page(pack, `Review of ${req.id}`, `<p class="label"><a href="${REVIEWS}">Architectural reviews</a> · ${e(req.id)} · ${atDesk(v.staff)}</p>
<h1>${e(req.title)}</h1>
<p>${statusBadge(req.status)}${req.board_only ? ` ${boardOnlyBadge}` : ''}${req.where_text ? ` · ${e(req.where_text)}` : ''} · Sent ${e(stampText(pack, req.created_at))}</p>
<p><strong>${e(STAGES[stage])}</strong>${dueLine ? ` · ${dueLine}` : ''}</p>
${closed ? `<p class="callout">This request is closed, so its review can only be read. To change something, <a href="/desk/r/${e(req.id)}">open the request again</a> first.</p>` : ''}
${v.canAct ? '' : readOnly}
<nav aria-label="Steps of the review"><ol class="steps">${nav.map(([id, title, state, on], i) => `<li><a href="#${id}"${on ? ' class="on"' : ''}>${i + 1}. ${title}<small>${e(state)}</small></a></li>`).join('')}</ol></nav>
<div class="cols" style="margin-top:24px"><div>
<section class="step" id="about" aria-labelledby="h-about" style="border:0;padding-top:0"><h2 id="h-about">What they asked for</h2>${news('about')}<p>${kinds}</p>${factsForm}${asked}${files.sent}${messages.length || laterFiles ? `<h3 style="margin-top:20px">Added since</h3>${messages.length ? `<ul class="past">${messages.map((ev) => `<li><p class="meta">${e(stampText(pack, ev.at))}</p><p class="pre">${e(ev.detail || '')}</p></li>`).join('')}</ul>` : ''}${laterFiles}` : ''}</section>
${step('complete', 1, 'Is it complete?', one)}
${step('rules', 2, 'What the rules say', two)}
${step('earlier', 3, 'Earlier decisions', three)}
${step('views', 4, 'What reviewers think', four)}
${step('decision', 5, 'The decision', five)}
${step('letter', 6, 'The letter', six)}
</div><aside>
<section class="card" aria-labelledby="h-facts"><h2 id="h-facts" style="font-size:21px">This request</h2><dl class="facts">
${homeType ? `<dt>Home</dt><dd>${e(homeType.label)}</dd>` : ''}
${group ? `<dt>Paint</dt><dd><a href="/paint">${e(pack.paint!.groups.find((g) => g.id === group)?.label || group)}</a></dd>` : ''}
<dt>Sender</dt><dd>${contact || '<small>No contact details</small>'}</dd></dl>
<p style="margin:16px 0 0"><a class="btn outline" href="/desk/r/${e(req.id)}">The request, its history and replies</a></p></section>
${setup.note ? `<p class="callout">${inline(setup.note)}</p>` : ''}
<p><small>Signed in as ${e(v.staff)}.${v.canAct ? ' Every action is logged.' : ''}</small></p>
</aside></div>`);
}

const stampDay = (pack: Pack, at: string) => today(timeZoneOf(pack), new Date(at));

/** The change in a few words: the title without the form's own name in front. */
function subjectOf(req: RequestRow, facts: Facts): string {
  return (facts.answers.length ? req.title.replace(/^[^:]{1,60}:\s+/, '') : req.title).slice(0, REVIEW_MAX.about);
}

function rowFor(v: ReviewView, clock: ClockRow | undefined, decision: DecisionRow | undefined) {
  const last = (mine: boolean) => v.events.filter((ev) => (ev.actor === 'requester') === mine && (mine || ev.kind === 'reply')).reduce<string | null>((a, ev) => (!a || ev.at > a ? ev.at : a), null);
  return { status: v.req.status, due_on: clock?.due_on ?? null, last_from: last(true), last_to: last(false), outcome: decision?.outcome ?? null, sent_at: decision?.sent_at ?? null, finished_on: decision?.finished_on ?? null };
}

/** The letter on a page of its own, to print. */
export function letterPage(pack: Pack, req: RequestRow, d: DecisionRow): string {
  return page(pack, `Letter for ${req.id}`, `<p class="label noprint"><a href="${reviewHref(req.id)}#letter">Back to the review</a></p><h1 class="noprint">The letter for ${e(req.id)}</h1><p class="noprint">Sent ${e(stampText(pack, d.sent_at!))}. Print this page from your browser: only the letter comes out.</p><p style="font-family:var(--display);font-size:22px;color:var(--brand)">${e(pack.community.name)}</p><div class="letter">${messageHtml(d.letter || '')}</div>`);
}

// ---------------------------------------------------------------------------
// Past decisions

export function decisionsPage(pack: Pack, staff: string, canAct: boolean, all: DecisionRow[], found: DecisionRow[], q: string, change: string, notice = ''): string {
  const kinds = [...new Set([...changeOptions(pack), ...all.flatMap((d) => listOf(d.changes))])].filter((c) => all.some((d) => listOf(d.changes).includes(c)));
  const finder = `<form class="finder" method="get" action="${DECISIONS}"><div><label for="q">Search</label><input type="search" id="q" name="q" maxlength="100" value="${e(q)}"></div><div><label for="change">Kind of change</label><select id="change" name="change"><option value="">All</option>${kinds.map((c) => `<option${c === change ? ' selected' : ''}>${e(c)}</option>`).join('')}</select></div><button class="btn" type="submit">Find</button></form>`;
  return page(pack, 'Past decisions', `<p class="label"><a href="/desk">Staff desk</a> · ${atDesk(staff)}</p><div class="titlebar"><h1>Architectural reviews</h1><p>${canAct ? `<a href="${DECISIONS}/new">Add an earlier decision</a> · ` : ''}<a href="${DECISIONS}.csv">Download as a spreadsheet</a></p></div>
${tabs('past')}${notice ? `<p role="status" class="callout">${e(notice)}</p>` : ''}
<h2>Past decisions</h2><p>What was decided before, so like requests get like answers. Decisions sent from this site are here by themselves. Older ones can be added from the letters and minutes.</p>
${all.length ? finder : ''}
${found.length ? `<p class="meta">${found.length} of ${all.length}</p><ul class="past">${found.map((d) => pastItem(d, d.request_id ? '' : ' <span class="badge ask">From older papers</span>')).join('')}</ul>` : all.length ? '<p>None match. Try fewer words.</p>' : '<p>None yet.</p>'}`);
}

/** Adding an earlier decision, or changing one. */
export function earlierPage(pack: Pack, staff: string, canAct: boolean, d: DecisionRow | null, values: DecisionValues | null, problems: string[] = [], notice = '', seen = d?.revision ?? 0): string {
  const day = today(timeZoneOf(pack));
  const shown = values ?? (d ? valuesOf(d) : { outcome: '', about: '', place: '', decided_on: '', how: '', vote: '', conditions: '', reasons: '', variance: '', finish_by: '', source: '', changes: [] });
  const form = `<form method="post" action="${d ? `${DECISIONS}/${d.id}` : `${DECISIONS}/new`}" class="stack"><input type="hidden" name="seen" value="${seen}">${checkboxes(changeOptions(pack), shown.changes, 'Kind of change')}${decisionFields(shown, day, true)}<div><button class="btn" type="submit">${d ? 'Save' : 'Add it'}</button></div></form>`;
  const body = d
    ? `<div class="card">${decisionFacts(d)}<p class="meta" style="margin:12px 0 0">${listOf(d.changes).map((c) => `<span class="badge">${e(c)}</span>`).join(' ')} Added by ${e(d.created_by)}, ${e(stampText(pack, d.created_at))}.${d.revision > 1 ? ` Changed by ${e(d.updated_by)}, ${e(stampText(pack, d.updated_at))}.` : ''}</p></div>${
        canAct ? `<details${values ? ' open' : ''}><summary>Change it</summary>${form}</details><details><summary>Take it off the list</summary><form method="post" action="${DECISIONS}/${d.id}"><input type="hidden" name="action" value="remove"><button class="btn outline" type="submit">Take it off</button></form></details>` : ''
      }`
    : canAct ? form : readOnly;
  return page(pack, d ? 'An earlier decision' : 'Add an earlier decision', `<p class="label"><a href="${DECISIONS}">Past decisions</a> · ${atDesk(staff)}</p><h1>${d ? e(d.about) : 'Add an earlier decision'}</h1>${notice ? `<p role="status" class="callout">${e(notice)}</p>` : ''}${problemsBox(problems)}
${d ? '' : '<p>From a letter, the minutes or an old file. Leave out owners\' names: the address is enough.</p>'}${body}`);
}
