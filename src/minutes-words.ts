// The words behind a line of the minutes, from the transcript filed with the meeting, so that
// whoever checks a draft can read what was said without the recording (docs/minutes.md).

import type { MinutesLine } from './minutes.ts';
import { decides, saysAmount, topicWords } from './minutes-heard.ts';
import { CHECK } from './packets.ts';
import { secondsOf, type Turn } from './transcript.ts';

/** A stretch of the recording, in seconds, up to but not including `to`, unless that's where the last thing is said. */
interface Stretch {
  from: number;
  to: number;
}

const TIME = String.raw`(\d{1,3}(?::\d\d){1,2})`;
/** "3:15 to 6:18", "From 10:14", "10:14 on" or "about 55:55", but not the time of day "6:04 PM". */
const TIMES = new RegExp(String.raw`(?<![\d:])(from (?:about )?)?${TIME}(?:(?: to (?:about )?| ?[-–] ?)${TIME}|( on)\b)?(?![\d:]|\s*[ap]\.?m\b)`, 'gi');
/** How much of a recording to show from a time that names no end. */
const ONWARD = 180;

function stretchesIn(text: string): Stretch[] {
  return [...text.matchAll(TIMES)].map(([, start, from, to, on]) => {
    const at = secondsOf(from);
    // One moment, give or take: people start to listen a little before it.
    return to ? { from: at, to: secondsOf(to) } : start || on ? { from: at, to: at + ONWARD } : { from: at - 20, to: at + 40 };
  });
}

/** A stretch this short is shown whole. */
const SHORT = 8;

/**
 * The turns that say most about a line: around the vote for a decision, and around the line's own
 * amounts and words for the rest. A time in its [check: …] note says where to look more closely than
 * the line's own place does. Turns that follow each other come as one run.
 */
export function wordsFor(line: Pick<MinutesLine, 'kind' | 'text'>, turns: Turn[]): Turn[][] {
  const noted = stretchesIn((line.text.match(CHECK) || []).join(' '));
  const places = noted.length ? noted : stretchesIn((line.text.replace(CHECK, '').match(/\[[^\]]*\]/g) || []).join(' '));
  const last = turns.findLast((t) => t.at !== null)?.at;
  const near = turns.flatMap((t, i) => (t.at !== null && places.some((p) => t.at! >= p.from && (t.at! < p.to || (t.at === p.to && t.at === last))) ? [i] : []));
  if (places.length && !near.length) {
    // Someone was already talking when it starts, and goes on past its end.
    const talking = turns.findLastIndex((t) => t.at !== null && t.at <= places[0].from);
    if (talking >= 0) near.push(talking);
  }
  let keep = near;
  if (near.length > SHORT) {
    const own = line.text.replace(/\s*\[[^\]]*\]/g, '');
    const about = topicWords(own);
    const amounts = own.match(/\$\d[\d,]*(?:\.\d\d)?/g) || [];
    const score = (t: Turn) =>
      (line.kind === 'motion' && decides(t.text) ? 4 : 0)
      + (amounts.some((a) => t.text.includes(a) || saysAmount(a, [{ page: 1, text: t.text }])) ? 3 : 0)
      + Math.min(3, [...topicWords(t.text)].filter((w) => about.has(w)).length);
    // Between two as good, the later one: a board talks first and settles it at the end.
    const best = near.map((i) => ({ i, n: score(turns[i]) })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n || b.i - a.i).slice(0, 4);
    // An answer comes after its question, so more is kept after than before.
    keep = best.length ? near.filter((i) => best.some((b) => i >= b.i - 1 && i <= b.i + 2)) : near.slice(0, SHORT);
  }
  return keep.reduce<Turn[][]>((runs, i, k) => {
    if (k && keep[k - 1] === i - 1) runs[runs.length - 1].push(turns[i]);
    else runs.push([turns[i]]);
    return runs;
  }, []);
}

/** Where in the recording to start listening for a line, in seconds: the time its note gives, or else the line's own. */
export function startOf(text: string): number | null {
  const place = (s: string[]) => stretchesIn(s.join(' '))[0]?.from;
  const from = place(text.match(CHECK) || []) ?? place(text.replace(CHECK, '').match(/\[[^\]]*\]/g) || []);
  return from === undefined ? null : Math.max(0, from);
}

/** Where in the transcript a place such as "[3:15 to 6:18]" starts: the first turn at or after it. */
export function turnAt(place: string, turns: Turn[]): number | null {
  const start = stretchesIn(place.replace(/^\[?(?!from)/i, 'from '))[0]?.from;
  return start === undefined ? null : turns.find((t) => t.at !== null && t.at >= start)?.at ?? null;
}
