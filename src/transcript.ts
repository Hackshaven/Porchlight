// Reads a recording's transcript, the way Plaud, Zoom, Otter and most recorders write one, into who
// spoke when, and cuts it into parts short enough to check against the recording.

import type { ReportPage } from './report-text.ts';

export interface Turn {
  /** Seconds from the start, when the transcript says. */
  at: number | null;
  speaker: string;
  text: string;
}

/** A few minutes of a recording, or a stretch of notes that has no times. */
export interface Part extends ReportPage {
  from?: number;
  to?: number;
}

const STAMP = String.raw`(?:\d{1,2}:)?\d{1,3}:\d{2}(?:[.,]\d{1,3})?`;
/** A line that starts with a time. "6:00 PM Call to order" is a time of day in someone's notes, not one of these. */
const TIMED = new RegExp(String.raw`^[[(]?(${STAMP})[\])]?(?:\s*(?:-->|–|—|-|~|to)\s*[[(]?(${STAMP})[\])]?)?(?!\s*[ap]\.?m\b)(?![\d:])[\s:-]*(.*)$`, 'i');
/** "Speaker 1  00:12", with the time after the name. */
const NAMED_FIRST = new RegExp(String.raw`^(\p{L}[\p{L}\p{N} .'’()-]{0,58}?)[\s:-]+[[(]?(${STAMP})[\])]?$`, 'u');
const LABEL = /^(\p{L}[\p{L}\p{N} .'’()-]{0,48}?):(?:\s+(.*))?$/u;
const NUMBERED = /^(?:speaker|participant|person|voice)\s*\d{1,2}$/i;

/** "4:05" or "1:04:05" in seconds. */
export function secondsOf(stamp: string): number {
  return stamp.split(':').reduce((s, n) => s * 60 + Number(n.replace(/[.,].*$/, '')), 0);
}

/** A name alone on its line, such as "Riley Stone", rather than a few words someone said. */
const onlyName = (text: string) => NUMBERED.test(text) || (/^\p{Lu}[\p{L}.'’-]*(?:\s+\p{Lu}[\p{L}.'’-]*){0,3}$/u.test(text) && !/[.!?]$/.test(text));

/** Who spoke when, or null when the text isn't a transcript. `known` is for one the app kept, which can be a single line. */
export function readTranscript(text: string, known = false): Turn[] | null {
  const lines = text.replace(/\r\n?/g, '\n').split('\n').map((l) => l.trim()).filter((l) => l && !/^WEBVTT\b/.test(l));
  const timed = lines.map((l) => {
    const first = TIMED.exec(l);
    if (first) return { at: secondsOf(first[1]), rest: first[3].trim(), named: false };
    const after = NAMED_FIRST.exec(l);
    return after ? { at: secondsOf(after[2]), rest: after[1].trim(), named: true } : null;
  });
  const labels = new Map<string, number>();
  for (const [i, l] of lines.entries()) {
    const name = LABEL.exec(timed[i] ? timed[i]!.rest : l)?.[1];
    if (name) labels.set(name, (labels.get(name) || 0) + 1);
  }
  const speaks = (name: string) => NUMBERED.test(name) || (labels.get(name) || 0) > 1;
  const said = [...labels].filter(([name]) => speaks(name)).reduce((n, [, times]) => n + times, 0);
  const times = timed.filter(Boolean).length;
  if (!(times >= (known ? 1 : 2) && times === lines.length) && times < 3 && (said < 4 || said < lines.length * 0.4)) return null;

  // Where most of what's said has a name in front, a name that comes up once is a speaker, too.
  const named = said * 2 >= (times || lines.length);
  const speaker = (name: string) => speaks(name) || (named && onlyName(name));

  const turns: Turn[] = [];
  const last = () => turns[turns.length - 1];
  const add = (more: string) => {
    if (!turns.length) turns.push({ at: null, speaker: '', text: '' });
    last().text = `${last().text} ${more}`.trim();
  };
  lines.forEach((line, i) => {
    const t = timed[i];
    if (t) {
      const label = t.named ? null : LABEL.exec(t.rest);
      const alone = t.named || (!label && Boolean(t.rest) && !timed[i + 1] && i + 1 < lines.length && onlyName(t.rest));
      turns.push({ at: t.at, speaker: label ? label[1] : alone ? t.rest : '', text: label ? label[2] || '' : alone ? '' : t.rest });
      return;
    }
    // A subtitle file numbers its lines.
    if (/^\d{1,5}$/.test(line) && timed[i + 1]) return;
    const label = LABEL.exec(line);
    if (label && speaker(label[1])) {
      if (last() && !last().text && !last().speaker) Object.assign(last(), { speaker: label[1], text: label[2] || '' });
      else turns.push({ at: last()?.at ?? null, speaker: label[1], text: label[2] || '' });
      return;
    }
    add(line);
  });
  const out: Turn[] = [];
  for (const t of turns) {
    if (!t.text) continue;
    const prior = out[out.length - 1];
    // Recorders start a new line at each pause. Up to a minute by one speaker reads as one turn.
    if (prior && prior.speaker === t.speaker && (t.at === null || prior.at === null || t.at - prior.at < 60) && prior.text.length < 1200) prior.text += ` ${t.text}`;
    else out.push({ ...t });
  }
  return out.length ? out : null;
}

/** "4:05", or "1:04:05" past the hour. */
export function clock(at: number): string {
  const two = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(at / 3600);
  return `${h ? `${h}:${two(Math.floor((at % 3600) / 60))}` : Math.floor(at / 60)}:${two(at % 60)}`;
}

const PART_SECONDS = 180;
const PART_CHARS = 6000;

/** A transcript as plain lines, one for each turn, which readTranscript reads back the same way. */
export const turnLines = (turns: Turn[]) => turns.map((t) => `${t.at === null ? '' : `[${clock(t.at)}] `}${t.speaker ? `${t.speaker}: ` : ''}${t.text}`);

/** The time a line starts with, as turnLines writes it. */
export const STAMPED = /^\[((?:\d{1,2}:)?\d{1,3}:\d{2})\] /;
/** The same lines without the times. The AI gets the time of each part instead. */
export const withoutTimes = (text: string) => text.split('\n').map((l) => l.replace(STAMPED, '')).join('\n');

/** Cuts a transcript, or plain notes, into parts of about three minutes or a page each. `timed` keeps when each turn started. `known` is as for readTranscript. */
export function partsOf(text: string, timed = false, known = false): Part[] {
  const turns = readTranscript(text, known);
  const parts: Part[] = [];
  if (turns) {
    let start = 0;
    for (const t of turns) {
      const line = turnLines([timed ? t : { ...t, at: null }])[0];
      const now = parts[parts.length - 1];
      if (now && now.text.length + line.length < PART_CHARS && (t.at === null || t.at - start < PART_SECONDS)) {
        now.text += `\n${line}`;
        if (t.at !== null) now.to = t.at;
        continue;
      }
      if (t.at !== null) start = t.at;
      parts.push({ page: parts.length + 1, text: line, ...(t.at === null ? {} : { from: t.at, to: t.at }) });
    }
    // A part runs until the next one starts.
    parts.forEach((p, i) => {
      const next = parts[i + 1]?.from;
      if (p.from !== undefined && next !== undefined && next >= p.from) p.to = next;
    });
    return parts;
  }
  for (const line of text.replace(/\r\n?/g, '\n').split('\n').map((l) => l.trim()).filter(Boolean)) {
    const now = parts[parts.length - 1];
    if (now && now.text.length + line.length < PART_CHARS) now.text += `\n${line}`;
    else parts.push({ page: parts.length + 1, text: line });
  }
  return parts;
}

/** What a part is called: "4:05 to 9:12", or "Part 2" when there are no times. */
export const partName = (p: Part) => (p.from === undefined ? `Part ${p.page}` : p.to !== undefined && p.to > p.from ? `${clock(p.from)} to ${clock(p.to)}` : `From ${clock(p.from)}`);
