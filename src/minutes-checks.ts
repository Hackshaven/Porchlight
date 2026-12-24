// Clearing a draft's [check: …] notes one line at a time, in plain words, so that nobody has to know
// the marks the minutes are kept with (docs/minutes.md).

import { minutesTopics, PLACE, withoutPlaces, type MinutesLine } from './minutes.ts';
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
}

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
  return lines.flatMap((raw, at) => {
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
}

/** What a person can do about a line: leave it as it is, change its words, take it out, or write what a note says is missing. */
export type CheckStep = 'right' | 'fix' | 'out' | 'add';
export const CHECK_STEPS: CheckStep[] = ['right', 'fix', 'out', 'add'];
export interface Typed {
  words: string;
  who: string;
  /** What a new line is. */
  kind: string;
}

/** Typed words as one line, without a mark in front that would make it something else. */
const oneLine = (typed: string) => typed.replace(/\s+/g, ' ').trim().replace(/^(?:[#!>*•-]+\s*)+/, '');

/** The place in the recording that a note says no line comes from, for the line that's written now. */
function placeMissed(raw: string): string {
  const where = /No line comes from ([^\]]+)\]/.exec(raw)?.[1].trim().replace(/^([\d:]+) on$/, 'From $1');
  return where && `[${where}]`.match(PLACE) ? ` [${where}]` : '';
}

/**
 * The text with one line's notes cleared, the way someone chose. The line is found by what it said when
 * they saw it, so a change to another line meanwhile is kept.
 */
export function clearCheck(text: string, at: number, raw: string, step: CheckStep, typed: Typed): { text: string } | { problem: string; gone?: boolean } {
  const lines = linesIn(text);
  const found = lines.flatMap((l, i) => (l === raw ? [i] : []));
  const i = found.includes(at) ? at : found.length === 1 ? found[0] : -1;
  const seen = openChecks(raw)[0];
  if (!seen) return { problem: 'That form could not be read.' };

  let now: string[] = [];
  if (step === 'right') {
    if (seen.blank) return { problem: 'Fill in the blank first.' };
    now = seen.words ? [raw.replace(CHECK, '').trimEnd()] : [];
  } else if (step !== 'out') {
    const kind = step === 'fix' ? seen.kind : typed.kind === 'motion' || typed.kind === 'action' ? typed.kind : 'point';
    const said = (step === 'fix' ? [typed.words] : typed.words.split('\n')).map(oneLine).filter(Boolean);
    const who = oneLine(typed.who).replace(/:/g, '').trim().slice(0, 60);
    if (!said.length) return { problem: step === 'fix' ? 'Write what the line should say, or take it out.' : 'Write the line to add.' };
    if (said.some((s) => /_{2,}/.test(s))) return { problem: `Fill in the blank (${BLANK}).` };
    if (kind === 'action' && who.length < 2) return { problem: 'Say who has the task. It can be "The board".' };
    const places = step === 'fix' ? (raw.match(PLACE) || []).map((p) => ` ${p.trim()}`).join('') : placeMissed(raw);
    now = said.map((s) => `${MARKS[kind]}${kind === 'action' ? `${who}: ` : ''}${s}${places}`);
  }
  if (i < 0) {
    // Pressed twice: the first press did it.
    if (now.length && now.every((l) => lines.includes(l))) return { text };
    return { problem: "That line isn't there any more the way you saw it. Someone changed it, or it was already taken out. Here's the draft as it is now.", gone: true };
  }
  const alone = !now.length && standsAlone(lines, i);
  lines.splice(i, 1, ...now);
  if (alone) {
    const heading = lines.slice(0, i).findLastIndex(isHeading);
    lines.splice(heading, 1);
  }
  return { text: lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() };
}
