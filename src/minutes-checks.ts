// Clearing a draft's [check: …] notes one line at a time, in plain words, so that nobody has to know
// the marks the minutes are kept with (docs/minutes.md).

import { MINUTES_MAX, minutesTopics, PLACE, withoutPlaces, type MinutesLine } from './minutes.ts';
import { CHECK } from './packets.ts';

/** A line with something to check. */
export interface OpenCheck {
  /** Which line of the text it is, and the whole line as it's kept. Both, since someone may have changed the lines above it. */
  at: number;
  raw: string;
  /** The heading it's under. */
  topic: string;
  kind: MinutesLine['kind'] | 'heading';
  who: string;
  /** The line without its marks, places and notes. A note in the middle of it is a blank to fill in. Empty when the note stands on its own. */
  words: string;
  /** What to check. */
  notes: string[];
  blank: boolean;
  /** Nothing else is under its heading, so the heading goes with it. */
  only: boolean;
  /** Another line under the same heading, or one named the same, says exactly this. */
  twin: boolean;
}

/** The line someone's card was about, as they saw it. */
export type SeenCheck = Pick<OpenCheck, 'at' | 'raw' | 'topic' | 'twin'>;

export const BLANK = '____';
const NOTES_LAST = new RegExp(`(?:${CHECK.source}|${PLACE.source})+(?=[\\s.,;]*$)`, 'gi');
/** A note that stands where words are missing, though only a full stop comes after it: "ended at [check: the time]." */
const GAP_LAST = /(\b(?:at|by|to|of|for|from|on|in|with|was|were|is|the|an?|and))\s*\[check: [^\]]*\](?=\s*[.,;])/gi;
const MARKS: Record<OpenCheck['kind'], string> = { heading: '# ', motion: '! ', action: '> ', point: '- ', text: '' };

/** The text's lines. A note someone broke over two lines is put back on one. */
const linesIn = (text: string) => text.replace(/\r\n?/g, '\n').replace(/\[check: [^\]]*\]/g, (n) => n.replace(/\s+/g, ' ')).split('\n');
const isHeading = (line: string | undefined) => /^\s*#/.test(line || '');

/** Whether the heading above a line has nothing else under it. */
function standsAlone(lines: string[], at: number): boolean {
  let from = at;
  while (from >= 0 && !isHeading(lines[from])) from--;
  let to = at + 1;
  while (to < lines.length && !isHeading(lines[to])) to++;
  return from >= 0 && lines.slice(from + 1, to).every((l, i) => !l.trim() || from + 1 + i === at);
}

/** Every line that has something to check, in order. */
export function openChecks(text: string): OpenCheck[] {
  const lines = linesIn(text);
  let topic = '';
  const found = lines.flatMap((raw, at): Array<Omit<OpenCheck, 'twin'>> => {
    const heading = isHeading(raw);
    const plain = withoutPlaces(raw.replace(GAP_LAST, `$1 ${BLANK}`).replace(NOTES_LAST, '').replace(CHECK, ` ${BLANK}`)).trim();
    if (heading) topic = plain.replace(/^#+\s*/, '');
    const notes = [...raw.matchAll(CHECK)].map((m) => m[0].trim().slice('[check: '.length, -1).trim());
    if (!notes.length) return [];
    const mark = /^[!>*•-]$/.test(plain);
    const line = heading || mark || !plain ? null : minutesTopics(plain)[0].lines[0];
    return [{
      at, raw, topic, notes,
      kind: heading ? 'heading' : line?.kind ?? 'text',
      who: line?.who || '',
      words: heading ? topic : line?.text || '',
      blank: plain.includes(BLANK),
      only: !heading && standsAlone(lines, at),
    }];
  });
  return found.map((c) => ({ ...c, twin: found.some((o) => o.at !== c.at && same(o, c)) }));
}

const same = (a: Pick<OpenCheck, 'raw' | 'topic'>, b: Pick<OpenCheck, 'raw' | 'topic'>) => a.raw === b.raw && a.topic === b.topic;

/** What a person can do about a line: leave it as it is, change its words, take it out, or write what a note says is missing. */
export type CheckStep = 'right' | 'fix' | 'out' | 'add';
export const CHECK_STEPS: CheckStep[] = ['right', 'fix', 'out', 'add'];
export interface Typed {
  words: string;
  who: string;
  /** What a new line is. */
  kind: string;
}

/** Typed words as one line, without a mark in front that would make it something else. The minus in "-5 degrees" isn't one. */
const oneLine = (typed: string) => typed.replace(/\s+/g, ' ').trim().replace(/^(?:[#!>*•-]+(?:\s+|$))+/, '');

/** The place in the recording that a note says no line comes from, for the line that's written now. */
function placeMissed(raw: string): string {
  const where = /No line comes from ([^\]]+)\]/.exec(raw)?.[1].trim().replace(/^([\d:]+) on$/, 'From $1');
  return where && `[${where}]`.match(PLACE) ? ` [${where}]` : '';
}

/** The lines under a heading, and under any other named the same. */
function under(topic: string, lines: string[]): string[] {
  let now = '';
  return lines.filter((l) => {
    if (isHeading(l)) now = withoutPlaces(l.replace(CHECK, '')).replace(/^\s*#+\s*/, '').trim();
    return now === topic;
  });
}

/** What takes the line's place, or what's wrong with what someone typed. */
function instead(line: OpenCheck, step: CheckStep, typed: Typed): string[] | string {
  const { raw } = line;
  if (step === 'out') return [];
  if (step === 'right') {
    if (line.blank) return 'Fill in the blank first.';
    return line.words ? [raw.replace(CHECK, '').trimEnd()] : [];
  }
  const kind = step === 'fix' ? line.kind : typed.kind === 'motion' || typed.kind === 'action' ? typed.kind : 'point';
  const said = (step === 'fix' ? [typed.words] : typed.words.split('\n')).map(oneLine).filter(Boolean);
  const who = oneLine(typed.who).replace(/:/g, '').trim().slice(0, 60);
  if (!said.length) return step === 'fix' ? 'Write what the line should say, or take it out.' : 'Write the line to add.';
  if (said.some((s) => /_{2,}/.test(s))) return `Fill in the blank (${BLANK}).`;
  if (kind === 'action' && who.length < 2) return 'Say who has the task. It can be "The board".';
  const places = step === 'fix' ? (raw.match(PLACE) || []).map((p) => ` ${p.trim()}`).join('') : placeMissed(raw);
  // Plain words can't start with one of the marks, so those become a point.
  const mark = (s: string) => (kind === 'text' && /^[#!>*•-]/.test(s) ? MARKS.point : MARKS[kind]);
  return said.map((s) => `${mark(s)}${kind === 'action' ? `${who}: ` : ''}${s}${places}`);
}

/**
 * The text with one line's notes cleared, the way someone chose. `fresh` says that the text is still
 * the one they saw. If it isn't, the line is found by its words and its heading, so a change to another
 * line is kept. When that could be a different line that says the same, nothing is changed.
 */
export function clearCheck(text: string, seen: SeenCheck, fresh: boolean, step: CheckStep, typed: Typed): { text: string } | { problem: string; at: number | null } {
  const lines = linesIn(text);
  const alike = openChecks(text).filter((c) => same(c, seen));
  const line = fresh ? alike.find((c) => c.at === seen.at) : !seen.twin && alike.length === 1 ? alike[0] : undefined;
  if (!line) {
    // Pressed twice: the first press did it.
    const before = openChecks(`# ${seen.topic}\n${seen.raw}`).find((c) => c.raw === seen.raw);
    const done = before && !seen.twin && !alike.length ? instead(before, step, typed) : [];
    const there = under(seen.topic, lines);
    if (Array.isArray(done) && done.length && done.every((l) => there.includes(l))) return { text };
    return { problem: "That line isn't there any more the way you saw it. Someone changed it, or it was already taken care of. Here's the draft as it is now.", at: null };
  }
  const now = instead(line, step, typed);
  if (typeof now === 'string') return { problem: now, at: line.at };
  lines.splice(line.at, 1, ...now);
  if (!now.length && line.only) lines.splice(lines.slice(0, line.at).findLastIndex(isHeading), 1);
  const next = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  // Saving cuts off what doesn't fit, which would be the end of the minutes.
  if (next.length > MINUTES_MAX) return { problem: `That would make the minutes longer than the ${MINUTES_MAX.toLocaleString('en-US')} characters the app keeps. Use fewer words, or shorten another part first.`, at: line.at };
  return { text: next };
}
