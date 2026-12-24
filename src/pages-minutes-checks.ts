// The part of a draft's page where someone clears its [check: …] notes, one card for each line: what
// to check, what was said there, and what to do about it. See docs/minutes.md.

import { escapeHtml as e } from './markdown.ts';
import { namesIn, type MinutesLine, type MinutesRow } from './minutes.ts';
import { openChecks, type CheckStep, type OpenCheck, type Typed } from './minutes-checks.ts';
import { startOf, wordsFor } from './minutes-words.ts';
import { CHECK } from './packets.ts';
import { player } from './pages-recordings.ts';
import type { RecordingRow } from './recordings.ts';
import { clock, type Turn } from './transcript.ts';

export const CHECKS_STYLE = `
.said{margin:4px 0 12px}
.said summary{display:flex;align-items:center;min-height:44px;color:var(--accent);font-weight:700;cursor:pointer}
.said summary::before,.checks>li>details>summary::before{content:"+";flex:none;width:1.2em;font-weight:700}
.said[open] summary::before,.checks>li>details[open]>summary::before{content:"\\2212"}
.said div{background:var(--surface);border-left:4px solid var(--line);padding:8px 14px}
.said p{margin:0 0 8px}
.said p:last-child{margin:0}
.said .at{color:var(--muted);font-size:14px;white-space:nowrap}
.checks{list-style:none;margin:0 0 24px;padding:0}
.checks>li{padding:4px 20px;margin-bottom:12px;overflow-wrap:anywhere}
.checks>li>details>summary{align-items:baseline;padding:10px 0;color:var(--ink);font-weight:400}
.checks .label,.checks .ask{display:block}
.checks .label{margin:0 0 2px}
.checks .ask{font-weight:700;margin-top:4px}
.choices{display:flex;flex-wrap:wrap;gap:10px;margin:14px 0}
.choices form{margin:0}
.choices>details[open]{flex-basis:100%}
.choices summary.btn{display:inline-flex}
.choices details form{margin:14px 0 6px}
.choices textarea{min-height:120px}
`;

export const filedHref = (id: number) => `/desk/board/filed/${id}`;

/** The transcript a draft is checked against. `turns` is null when what was filed has no times to go by. */
export interface Words {
  id: number;
  turns: Turn[] | null;
}

/** What there is to check a draft against, on its page. */
export interface Sources {
  /** The transcript, or null when none is filed. */
  words: Words | null;
  /** The recording, for the people who may play it. */
  recording: RecordingRow | null;
}

/** What was said about a line that has something to check, to read and to play. Null when there's nothing to go by. */
function whatWasSaid(line: Pick<MinutesLine, 'kind' | 'text'>, { words, recording }: Sources): { name: string; html: string } | null {
  const runs = words?.turns ? wordsFor(line, words.turns) : [];
  const listen = (at: number) => (recording ? player(recording, at) : '');
  if (!words || !runs.length) {
    const at = recording ? startOf(line.text) : null;
    return at === null ? null : { name: `Listen from ${clock(at)}`, html: listen(at) };
  }
  const [first, last] = [runs[0][0].at!, runs[runs.length - 1].at(-1)!.at!];
  const turn = (t: Turn) => `<p><span class="at">${clock(t.at!)}</span> ${t.speaker ? `<strong>${e(t.speaker)}:</strong> ` : ''}${e(t.text)}</p>`;
  return {
    name: `What was said, ${clock(first)}${last > first ? ` to ${clock(last)}` : ''}`,
    html: `${runs.map((r) => listen(r[0].at!) + r.map(turn).join('')).join('<p class="meta">Some talk is left out here.</p>')}<p><a href="${filedHref(words.id)}#t-${first}">Read it in the whole transcript</a></p>`,
  };
}

/** The same, folded away under its line, for someone who reads a draft and can't change it. */
export function saidAbout(line: MinutesLine, from: Sources): string {
  const said = line.text.match(CHECK) ? whatWasSaid(line, from) : null;
  return said ? `<details class="said noprint"><summary>${said.name}</summary><div>${said.html}</div></details>` : '';
}

/** What someone typed in a card that couldn't be saved. */
export interface TypedCheck extends Typed {
  /** Which line it was about, or null when that line isn't there to go back to. */
  at: number | null;
  step: CheckStep;
}

/** Someone's words when the line they were for has changed or gone, to copy from. */
export function unsaved(typed: TypedCheck | undefined): string {
  if (!typed || typed.at !== null || !(typed.step === 'fix' || typed.step === 'add') || !typed.words.trim()) return '';
  return `<section class="card noprint" aria-labelledby="h-unsaved"><h2 id="h-unsaved">What you wrote</h2><p>It isn't saved. Copy it from here if you still need it.</p>${typed.who.trim() ? `<p><strong>Who has it:</strong> ${e(typed.who)}</p>` : ''}<p style="white-space:pre-line;margin:0">${e(typed.words.trim())}</p></section>`;
}

const KINDS: Array<[OpenCheck['kind'], string]> = [['motion', 'Decision'], ['action', 'Task'], ['heading', 'Heading']];
const DONE: Record<CheckStep, string> = { right: 'Cleared.', fix: 'Saved the fix.', out: 'Taken out.', add: 'Added.' };
export const linesLeft = (n: number) => `${n} line${n === 1 ? '' : 's'} to check`;
export const checkSpot = (n: number) => `check-${n + 1}`;

function card(c: OpenCheck, n: number, m: MinutesRow, from: Sources, open: boolean, typed: TypedCheck | undefined): string {
  const id = checkSpot(n);
  const said = whatWasSaid({ kind: c.kind === 'heading' ? 'text' : c.kind, text: c.raw }, from);
  const form = (step: CheckStep, inner: string, style = '') =>
    `<form method="post" action="/desk/board/minutes/${m.id}" enctype="multipart/form-data"${style}><input type="hidden" name="form-action" value="${step}"><input type="hidden" name="seen" value="${m.revision}"><input type="hidden" name="at" value="${c.at}"><input type="hidden" name="under" value="${e(c.topic)}"><input type="hidden" name="was" value="${e(c.raw)}">${c.twin ? '<input type="hidden" name="twin" value="1">' : ''}${inner}</form>`;
  const press = (step: CheckStep, words: string, minor = false) => form(step, `<button class="btn${minor ? ' outline' : ''}" type="submit" aria-describedby="${id}-line">${words}</button>`);
  const fold = (step: CheckStep, name: string, inner: string, shown = false) =>
    `<details${shown || typed?.step === step ? ' open' : ''}><summary class="btn outline" aria-describedby="${id}-line">${name}</summary>${form(step, inner, ' class="stack"')}</details>`;
  const now = (step: CheckStep, k: keyof Typed, usual: string) => e(typed?.step === step ? typed[k] : usual);
  const who = (step: CheckStep, hint: string) => `<div><label for="${id}-${step}-who">Who has it${hint}</label><input id="${id}-${step}-who" name="who" type="text" maxlength="60" list="check-names" value="${now(step, 'who', c.who)}"></div>`;
  const last = c.only ? ` Nothing else is under "${e(c.topic)}", so the heading goes too.` : '';

  let choices: string;
  if (c.words) {
    const hint = c.kind === 'motion' ? '<span class="hint">End with how it came out, such as "Passed, 3 to 0."</span>' : '';
    const fix = `${c.kind === 'action' ? who('fix', '') : ''}<div><label for="${id}-words">What the line should say${c.blank ? '<span class="hint">Put the missing words where the blank is.</span>' : hint}</label><textarea id="${id}-words" name="words" maxlength="2000" required>\n${now('fix', 'words', c.words)}</textarea></div><div><button class="btn" type="submit">${c.blank ? 'Save it' : 'Save the fix'}</button></div>`;
    choices = `${c.blank ? '' : press('right', "It's right")}${fold('fix', c.blank ? 'Fill it in' : 'Fix it', fix, c.blank)}${c.kind === 'heading' ? '' : fold('out', 'Take it out', `<p style="margin:0">The line goes from the minutes.${last}${said ? ' The transcript and the recording stay as they are.' : ''}</p><div><button class="btn" type="submit">Take out the line</button></div>`)}`;
  } else {
    const kind = now('add', 'kind', 'point');
    const add = `<div><label for="${id}-kind">What it is</label><select id="${id}-kind" name="kind">${[['point', 'Something discussed'], ['motion', 'A decision'], ['action', 'A task']].map(([k, name]) => `<option value="${k}"${k === kind ? ' selected' : ''}>${name}</option>`).join('')}</select></div>${who('add', '<span class="hint">Only for a task.</span>')}<div><label for="${id}-words">What to add<span class="hint">For more than one, start each on its own line.</span></label><textarea id="${id}-words" name="words" maxlength="4000" required>\n${now('add', 'words', '')}</textarea></div><div><button class="btn" type="submit">Add it</button></div>`;
    // Under a heading with nothing else, there's a line to write. Leaving the topic out is the exception.
    const none = press('right', /^whether something is missing/.test(c.notes[0]) ? "Nothing's missing" : c.only ? 'Leave this topic out' : 'Nothing to add', c.only);
    choices = c.only ? fold('add', 'Add a line', add, true) + none : none + fold('add', 'Add a line', add);
  }
  const label = [c.kind === 'heading' ? '' : c.topic, KINDS.find(([k]) => k === c.kind)?.[1] || ''].filter(Boolean).join(' · ');
  return `<li class="card" id="${id}"><details${open ? ' open' : ''}><summary><span id="${id}-line">${label ? `<span class="label">${e(label)}</span>` : ''}${c.words ? `${c.who ? `${e(c.who)}: ` : ''}${e(c.words)}` : ''}<span class="ask">Check: ${c.notes.map((t) => e(t)).join('; ')}</span></span></summary>
${said ? `<div class="said"><p><strong>${said.name}</strong></p><div>${said.html}</div></div>` : ''}<div class="choices">${choices}</div></details></li>`;
}

/** A card for each line with a note, the first one open. After the last one, it says what's next. */
export function checkCards(m: MinutesRow, from: Sources, done: CheckStep | null, typed?: TypedCheck): string {
  const checks = openChecks(m.text);
  const news = done ? `<p role="status" class="callout">${DONE[done]} ${checks.length ? `${checks.length} left.` : 'Nothing is left to check. Read the whole draft, then <a href="#h-done">say that you\'ve checked it</a>.'}</p>` : '';
  if (!checks.length) return news ? `<section class="noprint" id="h-checks">${news}</section>` : '';
  const first = Math.max(0, typed ? checks.findIndex((c) => c.at === typed.at) : 0);
  const listen = from.recording ? "A recorder can mishear, so press play when the words don't settle it." : "A recorder can mishear, so listen to the recording when the words don't settle it.";
  return `<section class="noprint" aria-labelledby="h-checks"><h2 id="h-checks">${linesLeft(checks.length)}</h2>${news}
<p>${from.words?.turns ? `Read what was said, then choose. ${listen}` : 'Look each one up, then choose.'} Each choice is saved right away.</p>
<datalist id="check-names">${namesIn(m.details.present).map((n) => `<option value="${e(n)}"></option>`).join('')}<option value="The board"></option></datalist>
<ol class="checks">${checks.map((c, n) => card(c, n, m, from, n === first, c.at === typed?.at ? typed : undefined)).join('')}</ol></section>`;
}

/** The end of a draft's page: saying it's checked, once no line is left. */
export function lastStep(m: MinutesRow): string {
  const left = openChecks(m.text).length;
  return `<section class="card noprint" aria-labelledby="h-done"><h2 id="h-done">When you've checked it all</h2>${left
    ? `<p style="margin:0"><a href="#h-checks">${linesLeft(left)}</a> first. Then you can say here that you've checked it.</p>`
    : `<p>Read the whole draft above, with who was there. A line with no note can be wrong, too.</p><form method="post" action="/desk/board/minutes/${m.id}"><input type="hidden" name="seen" value="${m.revision}"><button class="btn" type="submit" name="form-action" value="check">I've checked it</button></form>`}</section>`;
}
