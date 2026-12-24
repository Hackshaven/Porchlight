// The board room's minutes pages: starting a draft, choosing what the AI reads, checking and
// approving, and the finished document. See docs/minutes.md.

import type { Pack } from './types.ts';
import { showDate } from './clocks.ts';
import { draftedBy } from './drafting.ts';
import { editableColumns, meetingHref, type BoardItem, type DecisionRow } from './board.ts';
import type { FiledRow } from './intake.ts';
import { escapeHtml as e } from './markdown.ts';
import { meetingFor, MINUTES_MAX, minutesTopics, outcomeOf, peopleIn, withoutPlaces, type CleanPart, type FollowUp, type MinutesDetails, type MinutesLine, type MinutesRow, type MinutesTopic, type NamedMeeting } from './minutes.ts';
import { asideProblems } from './minutes-aside.ts';
import { CHECK } from './packets.ts';
import { clip, problemsBox, projectHref, shell, type BoardContext } from './pages-board.ts';
import { stampText } from './pages-requests.ts';
import { player, RECORDING_STYLE, recordingSpot } from './pages-recordings.ts';
import { mayName } from './private-text.ts';
import type { RecordingRow } from './recordings.ts';
import { startOf, turnAt, wordsFor } from './minutes-words.ts';
import { clock, partName, withoutTimes, type Turn } from './transcript.ts';

export const MINUTES = '/desk/board/minutes';
const filedHref = (id: number) => `/desk/board/filed/${id}`;
export const minutesHref = (id: number) => `${MINUTES}/${id}`;
export const newMinutesHref = (m: BoardItem, o: { from?: number; by?: 'hand' } = {}) => `${MINUTES}/new?meeting=${encodeURIComponent(m.id)}${o.from ? `&from=${o.from}` : ''}${o.by ? '&by=hand' : ''}`;

const STYLE = `
.minutes{background:var(--raised);border:1px solid var(--line);border-radius:6px;padding:20px 28px 24px;margin:0 0 20px;overflow-wrap:anywhere}
.minutes tr>:first-child{overflow-wrap:break-word}
.minutes h2{font-size:26px;margin:0 0 4px}
.minutes h3{font-size:19px;margin:22px 0 6px}
.minutes ul{margin:0 0 8px;padding-left:20px}
.minutes li{margin:6px 0}
.minutes p{margin:6px 0}
.minutes dl{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:4px 16px;margin:14px 0}
.minutes dt{font-weight:700}
.minutes dd{margin:0;white-space:pre-line}
.minutes .motion{border-left:4px solid var(--brand);padding:4px 0 4px 14px;margin:10px 0}
.minutes mark{border:1px solid var(--accent);color:var(--ink);font-weight:700;padding:0 4px;border-radius:4px;background:var(--warm)}
.minutes .at{color:var(--muted);font-size:14px;white-space:nowrap}
.minutes table{margin:8px 0}
.said{margin:4px 0 12px}
.said summary{display:flex;align-items:center;min-height:44px;color:var(--accent);font-weight:700;cursor:pointer}
.said summary::before{content:"+";width:1.2em}
.said[open] summary::before{content:"\\2212"}
.said div{background:var(--surface);border-left:4px solid var(--line);padding:8px 14px}
.said p{margin:0 0 8px}
.said p:last-child{margin:0}
@media (max-width:520px){.minutes{padding:16px 18px}.minutes dl{grid-template-columns:1fr;gap:0}.minutes dd{margin-bottom:8px}}
.pages{list-style:none;margin:0 0 16px;padding:0}
.pages li{border-bottom:1px solid var(--line);padding:6px 0}
.pages details{margin:0 0 8px 32px}
.check{display:flex;align-items:center;gap:10px;min-height:44px;font-weight:700}
.check input{width:22px;height:22px;flex:none}
.who{display:grid;gap:14px;max-width:720px;margin-bottom:20px}
.who label{display:block;font-weight:700;margin-bottom:6px}
.who .hint{display:block;font-weight:400;color:var(--muted);font-size:15px}
.follow{list-style:none;margin:0 0 20px;padding:0}
.follow li{border-bottom:1px solid var(--line);padding:10px 0}
.follow p{margin:0}
.follow a{display:inline-flex;align-items:center;min-height:44px;font-weight:700;margin-right:20px}
input[type=file]{min-height:48px;width:100%;font:17px/1.4 var(--body)}
@media print{header.site,footer.site,.footer-sky,.skip,.board-nav,.proto,.noprint,.board-main>.label,.wrap>.label{display:none!important}.board{display:block;margin:0}.minutes{border:0;padding:0;background:none}body{background:#fff}}
`;

export const STATUS_WORDS: Record<MinutesRow['status'], string> = { draft: 'Draft to check', checked: 'Ready for the board', approved: 'Approved' };
const badge = (m: Pick<MinutesRow, 'status'>) => `<span class="badge${m.status === 'approved' ? ' done' : m.status === 'draft' ? ' waiting' : ''}">${STATUS_WORDS[m.status]}</span>`;

const meetingName = (m: BoardItem) => `${m.title}, ${showDate(m.on_date!)}`;
export const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const longDay = (date: string) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(`${date}T00:00:00Z`));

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

/** What was said about a line that has something to check, to read and to play, folded away under it. */
function saidAbout(line: MinutesLine, { words, recording }: Sources): string {
  if (!line.text.match(CHECK)) return '';
  const runs = words?.turns ? wordsFor(line, words.turns) : [];
  const listen = (at: number) => (recording ? player(recording, at) : '');
  if (!words || !runs.length) {
    const at = recording ? startOf(line.text) : null;
    return at === null ? '' : `<details class="said noprint"><summary>Listen from ${clock(at)}</summary><div>${listen(at)}</div></details>`;
  }
  const [first, last] = [runs[0][0].at!, runs[runs.length - 1].at(-1)!.at!];
  const turn = (t: Turn) => `<p><span class="at">${clock(t.at!)}</span> ${t.speaker ? `<strong>${e(t.speaker)}:</strong> ` : ''}${e(t.text)}</p>`;
  return `<details class="said noprint"><summary>What was said, ${clock(first)}${last > first ? ` to ${clock(last)}` : ''}</summary><div>${runs.map((r) => listen(r[0].at!) + r.map(turn).join('')).join('<p class="meta">Some talk is left out here.</p>')}<p><a href="${filedHref(words.id)}#t-${first}">Read it in the whole transcript</a></p></div></details>`;
}

/**
 * The minutes as a document. For the person checking, it keeps the places in the recording, marks
 * the [check: …] notes and shows what was said there, from the transcript and the recording; the
 * copy for everyone else leaves all of that out.
 */
export function minutesDocument(pack: Pack, item: NamedMeeting | null, m: Omit<MinutesRow, 'id'>, checking: boolean, level = 2, from: Sources = { words: null, recording: null }): string {
  const { words } = from;
  const meeting = meetingFor(m, item);
  const d = m.details;
  const h = (n: number, text: string) => `<h${level + n}>${text}</h${level + n}>`;
  const line = (t: string) =>
    e(checking ? t : withoutPlaces(t))
      .replace(/\[check: ([^\]]*)\]/g, '<mark>check: $1</mark>')
      .replace(/\[((?:From )?(?:\d{1,3}(?::\d\d){1,2}|Part \d+)[^\]]*)\]/gi, (_, place: string) => {
        const at = words?.turns ? turnAt(place, words.turns) : null;
        return at === null ? `<span class="at">${place}</span>` : `<a class="at" href="${filedHref(words!.id)}#t-${at}">${place}</a>`;
      });
  const said = (l: MinutesLine) => (checking ? saidAbout(l, from) : '');
  const facts: Array<[string, string]> = [
    ['Date', meeting?.on_date ? longDay(meeting.on_date) : ''], ['Time', d.time], ['Place', d.place],
    ['Present', peopleIn(d.present).join('\n')], ['Absent', peopleIn(d.absent).join('\n')],
  ];
  const actions: Array<{ who: string; text: string }> = [];
  const topicHtml = (list: MinutesTopic[]) => list
    .map((t) => {
      let html = t.title ? h(1, line(t.title)) : '';
      let points: string[] = [];
      const flush = () => {
        if (points.length) html += `<ul>${points.map((p) => `<li>${p}</li>`).join('')}</ul>`;
        points = [];
      };
      for (const l of t.lines) {
        if (l.kind === 'point') {
          points.push(line(l.text) + said(l));
          continue;
        }
        if (l.kind === 'action') {
          actions.push({ who: line(l.who || ''), text: line(capital(l.text)) + said(l) });
          continue;
        }
        flush();
        html += l.kind === 'motion' ? `<p class="motion"><strong>Decision:</strong> ${line(l.text)}</p>${said(l)}` : `<p>${line(l.text)}</p>${said(l)}`;
      }
      flush();
      // A topic with nothing but tasks says where they went.
      return t.title && t.lines.length && t.lines.every((l) => l.kind === 'action') ? `${html}<p>See the action items.</p>` : html;
    })
    .join('');
  const state = m.status === 'approved' && m.approved_on ? `Approved by the board on ${e(longDay(m.approved_on))}.` : 'Draft for the board to review. Not approved yet.';
  // The motion to adjourn goes last, with when the meeting ended.
  const all = minutesTopics(m.text);
  const closing = all.filter((t) => /^adjourn(?:ment|ed)?$/i.test(t.title) && t.lines.every((l) => l.kind !== 'action'));
  const topics = topicHtml(all.filter((t) => !closing.includes(t)));
  const end = [d.ended ? `The meeting ended at ${e(d.ended.replace(/\.$/, ''))}.` : '', d.next ? `Next meeting: ${e(d.next.replace(/\.$/, ''))}.` : ''].filter(Boolean);
  return `${h(0, `${e(meeting?.title || 'Board meeting')}: minutes${m.status === 'approved' ? '' : ' (DRAFT)'}`)}
<p><strong>${e(pack.community.name)}</strong><br>${state}</p>
<dl>${facts.filter(([, v]) => v).map(([k, v]) => `<dt>${k}</dt><dd>${e(v)}</dd>`).join('')}</dl>
${topics}
${actions.length ? `${h(1, 'Action items')}<table><thead><tr><th scope="col">Who</th><th scope="col">What</th></tr></thead><tbody>${actions.map((a) => `<tr><td>${a.who}</td><td>${a.text}</td></tr>`).join('')}</tbody></table>` : ''}
${topicHtml(closing)}${end.length ? `${closing.length ? '' : h(1, 'Adjournment')}<p>${end.join(' ')}</p>` : ''}`;
}

/** The document on its own, as a file Word and Google Docs open with its headings and table. */
export function minutesFile(pack: Pack, item: NamedMeeting | null, m: MinutesRow): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${e(meetingFor(m, item)?.title || 'Board meeting')}: minutes</title>
<style>body{font:12pt/1.45 Georgia,serif;max-width:7in;margin:0.5in auto;color:#000}dt{font-weight:bold}dd{margin:0 0 8pt;white-space:pre-line}td,th{border:1px solid #888;padding:4pt 8pt;text-align:left;vertical-align:top}table{border-collapse:collapse}</style></head>
<body>${minutesDocument(pack, item, m, false, 1)}</body></html>`;
}

const crumb = (m: BoardItem) => `<p class="label"><a href="${meetingHref(m)}">${e(meetingName(m))}</a></p>`;

function detailFields(d: MinutesDetails, whole: boolean): string {
  const short = (key: keyof MinutesDetails, label: string, hint: string) => `<div><label for="m-${key}">${label}${hint ? `<span class="hint">${hint}</span>` : ''}</label><input id="m-${key}" name="${key}" type="text" maxlength="200" value="${e(d[key])}"></div>`;
  const list = (key: keyof MinutesDetails, label: string, hint: string, need = false) => `<div><label for="m-${key}">${label}<span class="hint">${hint}</span></label><textarea id="m-${key}" name="${key}" maxlength="2000"${need ? ' required' : ''} style="min-height:${need ? 130 : 80}px">\n${e(d[key])}</textarea></div>`;
  return `${list('present', 'Who was there', 'One person on each line with their role, such as "Riley Stone, President". Only these names, and companies, stay in the draft. For owners, write a number, such as "4 owners".', true)}
${whole ? list('absent', 'Who was absent', 'Optional. One on each line.') : ''}
${short('time', 'When it started', 'Such as 6:05 PM.')}
${short('place', 'Where it was', 'Such as the clubhouse, or Zoom.')}
${whole ? `${short('ended', 'When it ended', '')}${short('next', 'Next meeting', '')}` : ''}`;
}

const hiddenDetails = (d: MinutesDetails) => Object.entries(d).map(([k, v]) => `<textarea name="${k}" hidden aria-hidden="true">\n${e(v)}</textarea>`).join('');

const FORMAT_HINT = 'Start a topic with #, a motion or decision with !, a point with a dash, and an action item with &gt; and who has it, such as "&gt; Riley: get a second bid". Of a closed session, say only that it was held and its general subject.';

const textField = (label: string, hint: string, text: string) => `<div><label for="m-text">${label}<span class="hint">${hint}</span></label><textarea id="m-text" name="text" maxlength="${MINUTES_MAX}" required style="min-height:460px">\n${e(text)}</textarea></div>`;

export interface NewMinutes {
  details: MinutesDetails;
  /** Notes and transcripts filed with the meeting. */
  filed: FiledRow[];
  from: number;
  pasted?: string;
}

export function newMinutesPage(pack: Pack, ctx: BoardContext, m: BoardItem, aiOn: boolean, v: NewMinutes, problems: string[] = []): string {
  const source = v.filed.length
    ? `<div><label for="m-from">Use something filed with this meeting</label><select id="m-from" name="from"><option value="">None of these</option>${v.filed.map((f) => `<option value="${f.id}"${f.id === v.from ? ' selected' : ''}>${e(clip(f.title, 80))}</option>`).join('')}</select></div>`
    : '';
  const inner = `${crumb(m)}<h1>Draft the minutes</h1>${problemsBox(problems)}
${aiOn ? '<p>An AI writes the draft from the transcript of the recording, or from your notes. First you see everything it will read, with owners\' names taken out, and choose what to leave out. Then you check the draft against the recording.</p>' : '<p class="callout">The AI isn\'t turned on for this site, so write the minutes yourself.</p>'}
${aiOn ? `<form method="post" action="${e(newMinutesHref(m))}" enctype="multipart/form-data" class="stack"><input type="hidden" name="step" value="look"><input type="hidden" name="next" value="${e(v.details.next)}">
${detailFields(v.details, false)}
${source}
<div><label for="m-file">${v.filed.length ? 'Or choose a text file' : 'The transcript or notes, as a text file'}<span class="hint">From Plaud, Zoom or another recorder (.txt, .srt or .vtt), or notes (.txt or .md).</span></label><input id="m-file" name="file" type="file" accept=".txt,.srt,.vtt,.md,text/plain"></div>
<div><label for="m-paste">Or paste it here</label><textarea id="m-paste" name="paste" style="min-height:160px">\n${e(v.pasted || '')}</textarea></div>
<div><button class="btn" type="submit">See what the AI will read</button></div></form>` : ''}
<p><a href="${e(newMinutesHref(m, { by: 'hand' }))}">Write the minutes yourself${aiOn ? ' instead' : ''}</a></p>`;
  return shell(pack, ctx, MINUTES, 'Draft the minutes', inner, STYLE);
}

export function writeMinutesPage(pack: Pack, ctx: BoardContext, m: BoardItem, details: MinutesDetails, text: string, problems: string[] = []): string {
  const inner = `${crumb(m)}<h1>Write the minutes</h1>${problemsBox(problems)}
<p>This starts from the projects that came to the meeting and the decisions already in the log. Fill in the rest, and take out each [check: …] note as you go. If you have a draft from somewhere else, paste it over this one.</p>
<form method="post" action="${e(newMinutesHref(m, { by: 'hand' }))}" enctype="multipart/form-data" class="stack"><input type="hidden" name="step" value="hand">
${detailFields(details, true)}
${textField('The minutes', `${FORMAT_HINT} Leave out owners' names.`, text)}
<div><button class="btn" type="submit">Save the draft</button></div></form>`;
  return shell(pack, ctx, MINUTES, 'Write the minutes', inner, STYLE);
}

export interface PartChoice extends CleanPart {
  use: boolean;
}

export function choosePartsPage(pack: Pack, ctx: BoardContext, m: BoardItem, details: MinutesDetails, parts: PartChoice[], speakers: Array<{ name: string; said: string }>, names: string[], known: string[], reader: string, from = 0, problems: string[] = [], who: string[] = []): string {
  const removed = parts.reduce((n, p) => n + p.removed, 0);
  const closed = parts.filter((p) => p.closed).length;
  const list = parts
    .map((p, i) => `<li><input type="hidden" name="at-${i}" value="${p.from ?? ''}-${p.to ?? ''}"><input type="hidden" name="closed-${i}" value="${p.closed ? 1 : ''}">${p.unsure ? `<input type="hidden" name="unsure-${i}" value="1">` : ''}<label class="check"><input type="checkbox" name="use-${i}" value="1"${p.use ? ' checked' : ''}> ${e(partName(p))}${p.closed ? ' <span class="badge waiting">May be private</span>' : ''}${p.unsure || mayName(withoutTimes(p.text), known) ? ' <span class="badge waiting">May name someone</span>' : ''}</label>
<details><summary>${e(clip(p.text.replace(/\s+/g, ' '), 90) || 'No text')}</summary><label for="t-${i}" class="sr">Text of ${e(partName(p))}</label><textarea id="t-${i}" name="text-${i}" style="min-height:260px">\n${e(p.text)}</textarea></details></li>`)
    .join('');
  const people = speakers.length
    ? `<section aria-labelledby="h-who"><h2 id="h-who">Who is speaking?</h2><p>The recorder didn't know these voices. Naming them helps the draft say who made each motion. Leave one empty if you aren't sure or it's an owner.</p><div class="who">${speakers
        .map((s, i) => `<div><input type="hidden" name="speaker-${i}" value="${e(s.name)}"><label for="who-${i}">${e(s.name)}<span class="hint">Said: "${e(clip(s.said, 140))}"</span></label><input id="who-${i}" name="who-${i}" type="text" maxlength="60" list="who-list" value="${e(who[i] || '')}"></div>`)
        .join('')}</div><datalist id="who-list">${names.map((n) => `<option value="${e(n)}"></option>`).join('')}</datalist></section>`
    : '';
  const inner = `${crumb(m)}<h1>Choose what the AI reads</h1>${problemsBox(problems)}
<p>${parts.length} part${parts.length === 1 ? '' : 's'} to choose from. ${removed ? `${removed} name${removed === 1 ? ' or contact detail was' : 's and contact details were'} taken out.` : parts.some((p) => /\[(?:name|address|contact) removed\]/.test(p.text)) ? 'Names and contact details were already taken out when it was filed.' : 'No names or contact details were found to take out.'}</p>
<p class="callout"><strong>The AI reads the parts you tick, as they're shown here.</strong> It also gets the list of who was there and the names of the board's projects. ${reader ? `${e(reader)} ` : ''}Untick anything from a closed session, talk from before and after the meeting, and anything about one owner. Open a part to change its text.${from ? ' What you change here is changed in the copy filed with the meeting too.' : ' The parts it reads are also filed with the meeting, so that whoever checks the minutes can read what was said. Any that may be private aren\'t.'}${closed ? ` ${closed === 1 ? 'One part sounds' : `${closed} parts sound`} private, so ${closed === 1 ? 'it starts' : 'they start'} unticked. Once a closed session starts, every part counts as private until someone says it's over.` : ''}</p>
<form method="post" action="${e(newMinutesHref(m))}" enctype="multipart/form-data"><input type="hidden" name="step" value="draft"><input type="hidden" name="from" value="${from || ''}">${hiddenDetails(details)}
${people}
<h2>The recording</h2>
<ul class="pages">${list}</ul>
<p>It can take up to ${reader ? 'three' : 'two'} minutes. The draft stays a draft until someone has checked it.</p>
<div class="actions"><button class="btn" type="submit">Write the draft</button><a class="btn outline" href="${e(newMinutesHref(m))}">Start over</a></div></form>`;
  return shell(pack, ctx, MINUTES, 'Choose what the AI reads', inner, STYLE);
}

/** A motion or action item, and what the board room already has about it. */
export interface FollowUpLink extends FollowUp {
  n: number;
  project: BoardItem | null;
  /** For a motion: the decision already in the log, word for word. */
  decision?: DecisionRow;
  /** One from the same day in other words, which may or may not be the same decision. */
  similar?: DecisionRow;
}

function followUpSection(ctx: BoardContext, m: MinutesRow, links: FollowUpLink[]): string {
  if (!links.length || !ctx.canAct) return '';
  const ref = (l: FollowUpLink) => `minutes=${m.id}.${l.n}`;
  const items = links
    .map((l) => {
      const text = `<p>${l.kind === 'motion' ? '<strong>Decision:</strong> ' : `<strong>${e(l.who || 'Unassigned')}:</strong> `}${e(capital(l.text))}</p>`;
      if (l.kind === 'motion') {
        return `<li>${text}${l.decision ? `<p class="meta">Already in the decision log${outcomeOf(l.text).result ? '' : `: ${e(l.decision.result)}`}.</p>` : `${l.similar ? `<p class="meta">The log may already have it: "${e(clip(l.similar.text, 160))}"</p>` : ''}<a href="/desk/board/decisions?${ref(l)}#record">Put it in the decision log<span class="sr">: ${e(clip(l.text, 80))}</span></a>`}</li>`;
      }
      return `<li>${text}${l.project ? `<a href="${projectHref(l.project.id)}?${ref(l)}#change">Add it to ${e(l.project.id)}'s next step<span class="sr">: ${e(clip(l.text, 80))}</span></a>` : ''}<a href="/desk/board/projects/new?${ref(l)}">Start a project with it<span class="sr">: ${e(clip(l.text, 80))}</span></a></li>`;
    })
    .join('');
  return `<section class="noprint" aria-labelledby="h-follow"><h2 id="h-follow">Put the decisions and tasks where they belong</h2><p>Each link opens a form that's already filled in. Nothing is saved until you press its button.</p><ul class="follow">${items}</ul></section>`;
}

export interface MinutesView extends Sources {
  meeting: BoardItem | null;
  links: FollowUpLink[];
  /** Whether to offer another draft beside this one. */
  again?: boolean;
  /** It may name an owner, or give an address. */
  names: boolean;
  /** The sound of a deleted recording may still be in storage. */
  left: boolean;
  /** The meeting can take a recording, which people play from its page and from here. */
  takesRecording?: boolean;
  /** Who wrote what's typed in the form, when a save was turned down. */
  typed?: { details: MinutesDetails; text: string };
  notice?: string;
  /** The minutes were just checked or approved, so what the page says about that is news. */
  fresh?: boolean;
  problems?: string[];
}

/** What to check a draft against, given what the meeting has: its transcript, its recording, both or neither. */
function howToCheck(ctx: BoardContext, m: MinutesRow, v: MinutesView): string {
  const { words, recording, meeting } = v;
  const parts = [`Check it against ${words || recording ? 'what was said' : 'the recording'}, above all the motions, votes and amounts.`];
  if (words?.turns) {
    parts.push(recording
      ? 'Under each "check" note you can read the words and play the recording from there. A recorder can mishear, so listen when the words don\'t settle it.'
      : 'Under each "check" note you can read the words from the transcript. A recorder can mishear, so listen to the recording when they don\'t settle it.');
  } else {
    if (words) parts.push(`<a href="${filedHref(words.id)}">Read what it came from</a>.`);
    if (recording) parts.push('Under each "check" note with a time you can play the recording from there.');
    else if (!words && m.drafted_by === 'ai') parts.push('The times after each line say where to listen.');
  }
  parts.push("Fix what's off, then mark it checked.");
  if (meeting && ctx.canAct) {
    if (!words) parts.push('To read the words here too, <a href="/desk/board/inbox">add the recording\'s transcript to your inbox</a> and file it with this meeting.');
    if (!recording && v.takesRecording) parts.push(`To play it from here, <a href="${recordingSpot(meeting)}">add the recording to the meeting's page</a>.`);
  }
  return parts.join(' ');
}

export function minutesPage(pack: Pack, ctx: BoardContext, m: MinutesRow, v: MinutesView): string {
  const here = minutesHref(m.id);
  const seen = `<input type="hidden" name="seen" value="${m.revision}">`;
  const news = v.fresh ? ' role="status"' : '';
  const state = m.status === 'draft'
    ? `<p class="callout noprint"><strong>${m.drafted_by === 'ai' ? 'An AI wrote this draft, and it can be wrong.' : 'This is a draft.'}</strong> ${howToCheck(ctx, m, v)}</p>`
    : m.status === 'checked'
      ? `<p class="callout noprint"${news}>Checked by ${e(m.checked_by || '')} ${e(stampText(pack, m.checked_at || m.updated_at))}. The board can approve them now.</p>`
      : `<p class="callout noprint"${news}>Approved by the board on ${e(showDate(m.approved_on!))}. Recorded by ${e(m.approved_by || '')} ${e(stampText(pack, m.approved_at!))}.${v.words && ctx.canAct ? ` The transcript is still filed with the meeting. If the board doesn\'t keep transcripts once minutes are approved, <a href="${filedHref(v.words.id)}">open it to take it off</a>.` : ''}${(v.recording || v.left) && v.meeting ? ` The recording is still kept too: <a href="${recordingSpot(v.meeting)}">delete it on the meeting's page</a>.` : ''}</p>`;
  const names = v.names && m.status !== 'approved' ? '<p class="callout noprint"><strong>This may name an owner, or give an address.</strong> Minutes usually say "an owner" and leave the address out.</p>' : '';
  const { votes, closed } = m.status === 'approved' ? { votes: [], closed: false } : asideProblems(minutesTopics(m.text), pack.board?.minutes?.namedVotes);
  const care = `${votes.length ? `<p class="callout noprint"><strong>${votes.length === 1 ? 'One decision needs' : `${votes.length} decisions need`} each director's vote by name</strong> (${e(pack.board!.minutes!.namedVotes!.source)}). Add who voted after the result, such as "Voting yes: Riley and Morgan. Voting no: Casey." ${votes.length === 1 ? 'It is' : 'They are'}: ${votes.map((t) => `"${e(clip(withoutPlaces(t).replace(CHECK, '').trim(), 120))}"`).join('; ')}</p>` : ''}${closed ? '<p class="callout noprint"><strong>The closed session may say too much.</strong> Minutes usually say only that it was held and its general subject. What was said there stays out.</p>' : ''}`;
  const files = `<div class="actions noprint"><a class="btn outline" href="${here}.html">Download for Word or Google Docs</a>${v.again && v.meeting ? againButton(v.meeting) : ''}</div>${v.again && v.meeting ? '<p class="meta noprint">Drafting them again makes a second draft to compare. This one stays until you delete it.</p>' : ''}`;
  const now = v.typed || m;
  const edit = ctx.canAct && m.status !== 'approved'
    ? `<section class="noprint" aria-labelledby="h-edit"><h2 id="h-edit">${m.status === 'draft' ? 'Fix the draft' : 'Change the minutes'}</h2><form method="post" action="${here}" enctype="multipart/form-data" class="stack">${seen}
${textField('The minutes', `${FORMAT_HINT} Take out each [check: …] note once you've checked it. The times in brackets don't show in the finished minutes.`, now.text)}
${detailFields(now.details, true)}
<div class="actions"><button class="btn" type="submit" name="form-action" value="check">${m.status === 'draft' ? "I've checked it" : 'Save, still checked'}</button><button class="btn outline" type="submit" name="form-action" value="save">Save as a draft</button></div></form></section>`
    : '';
  const approve = ctx.canAct && m.status === 'checked'
    ? `<section class="card noprint" aria-labelledby="h-approve"><h2 id="h-approve">When the board approves them</h2><form method="post" action="${here}" class="stack">${seen}<input type="hidden" name="form-action" value="approve"><div><label for="m-on">The day the board approved them<span class="hint">Usually the next meeting. If the board asked for corrections, make them first.</span></label><input id="m-on" name="on" type="date" value="${e(ctx.today)}" max="${e(ctx.today)}" required></div>${v.recording ? "<p>This also deletes the meeting's recording from the app.</p>" : ''}<div><button class="btn" type="submit">Record the approval</button></div></form></section>`
    : '';
  const reopen = ctx.canAct && m.status === 'approved'
    ? `<details class="noprint"><summary>Correct approved minutes</summary><form method="post" action="${here}"><input type="hidden" name="form-action" value="reopen"><p>The board has to approve them again after a correction.</p><button class="btn outline" type="submit">Open them for a correction</button></form></details>`
    : '';
  const remove = ctx.canAct && m.status !== 'approved'
    ? `<details class="noprint"><summary>Delete these minutes</summary><form method="post" action="${here}"><input type="hidden" name="form-action" value="remove"><button class="btn outline" type="submit">Delete them</button></form></details>`
    : '';
  const inner = `${v.meeting ? crumb(v.meeting) : `<p class="label"><a href="${MINUTES}">Minutes</a></p>`}<h1 class="noprint">Minutes ${badge(m)}</h1>${v.notice ? `<p role="status" class="callout noprint">${e(v.notice)}</p>` : ''}${problemsBox(v.problems || [])}
${state}${names}${care}
<article class="minutes">${minutesDocument(pack, v.meeting, m, m.status === 'draft', 2, v)}</article>
<p class="meta noprint">${draftedBy(m)} ${e(stampText(pack, m.created_at))} for ${e(m.created_by)}. Last changed ${e(stampText(pack, m.updated_at))} by ${e(m.updated_by)}.</p>
${files}${approve}${m.status === 'draft' ? '' : followUpSection(ctx, m, v.links)}${edit}${reopen}${remove}`;
  return shell(pack, ctx, MINUTES, 'Minutes', inner, STYLE + RECORDING_STYLE);
}

export function minutesHome(pack: Pack, ctx: BoardContext, all: Array<{ minutes: MinutesRow; meeting: NamedMeeting | null }>, missing: BoardItem[], notice = ''): string {
  const row = ({ minutes: m, meeting }: { minutes: MinutesRow; meeting: NamedMeeting | null }) => `<li><time datetime="${e(meeting?.on_date || '')}">${meeting?.on_date ? e(showDate(meeting.on_date).replace(/^\w+, /, '')) : ''}</time><div><a href="${minutesHref(m.id)}">${e(meeting?.title || 'Minutes')}</a> ${badge(m)}${m.status === 'approved' ? `<small>Approved ${e(showDate(m.approved_on!))}</small>` : m.status === 'checked' ? `<small>Checked by ${e(m.checked_by || '')}</small>` : `<small>${m.drafted_by === 'ai' ? 'Drafted by an AI' : 'Written'} for ${e(m.created_by)}</small>`}</div></li>`;
  const without = missing.length && ctx.canAct
    ? `<section aria-labelledby="h-missing"><h2 id="h-missing">Meetings with no minutes here</h2><ul class="dates">${missing.map((d) => `<li><time datetime="${e(d.on_date!)}">${e(showDate(d.on_date!).replace(/^\w+, /, ''))}</time><div><a href="${e(newMinutesHref(d))}">Draft the minutes<span class="sr"> of the ${e(d.title)}</span></a><small>${e(d.title)}</small></div></li>`).join('')}</ul></section>`
    : '';
  const inner = `<h1>Minutes</h1>${notice ? `<p role="status" class="callout">${e(notice)}</p>` : ''}
<p>An AI can draft a meeting's minutes from its recording's transcript. A person checks the draft, and it stays a draft until the board approves it.</p>
${all.length ? `<ul class="dates">${all.map(row).join('')}</ul>` : '<p>No minutes here yet.</p>'}${without}${ctx.canAct && editableColumns(pack, 'date').some((c) => c.key === 'category') ? '<p><a href="/desk/board/calendar/new?kind=meeting&amp;then=minutes">Draft minutes for a meeting that isn\'t on the calendar</a></p>' : ''}`;
  return shell(pack, ctx, MINUTES, 'Minutes', inner, STYLE);
}

/** A meeting can have a few drafts at once, so that they can be compared, until someone has checked one. */
export const canDraftAgain = (ctx: BoardContext, minutes: MinutesRow[]) => ctx.canAct && minutes.length > 0 && minutes.every((m) => m.status === 'draft');
const againButton = (meeting: BoardItem) => `<a class="btn outline" href="${e(newMinutesHref(meeting))}">Draft them again</a>`;

/** The part of a meeting's page about its minutes. Nothing before the meeting's day. */
export function minutesSection(pack: Pack, ctx: BoardContext, meeting: BoardItem, minutes: MinutesRow[]): string {
  if (!minutes.length && (!ctx.canAct || meeting.on_date! > ctx.today)) return '';
  // Newest first, so the first one made is draft 1.
  const list = minutes.map((m, i) => `<p>${badge(m)} <a href="${minutesHref(m.id)}">${m.status !== 'draft' ? 'Read the minutes' : minutes.length > 1 ? `Check draft ${minutes.length - i}` : 'Check the draft'}</a>${m.status === 'approved' ? ` <span class="meta">Approved ${e(showDate(m.approved_on!))}</span>` : m.status === 'draft' ? ` <span class="meta">${draftedBy(m)} ${e(stampText(pack, m.created_at))}</span>` : ''}</p>`).join('');
  return `<section aria-labelledby="h-minutes"><h2 id="h-minutes">Minutes</h2>${list || `<p>No minutes yet.</p><p><a class="btn outline" href="${e(newMinutesHref(meeting))}">Draft the minutes</a></p>`}${canDraftAgain(ctx, minutes) ? `<p>${againButton(meeting)}</p><p class="meta">${minutes.length > 1 ? 'The drafts above stay until you delete them.' : 'The draft above stays until you delete it.'}</p>` : ''}</section>`;
}
