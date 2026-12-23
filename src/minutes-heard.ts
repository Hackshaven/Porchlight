// Checks an AI's draft of the minutes against what was said (docs/minutes.md). Small models fill in
// what usually happens at a meeting: a motion nobody made, a second, "3 to 0". What the transcript
// doesn't back up is taken out, and the note beside the line says so.

import type { Part } from './transcript.ts';

interface Said {
  /** Empty when the recorder didn't name who spoke. */
  who: string;
  text: string;
}

const NUMBERED = /^(?:speaker|participant|person|voice) ?\d{1,2}$/i;

function linesOf(parts: Part[]): Said[] {
  return parts.flatMap((p) => p.text.split('\n')).map((l) => {
    const m = /^(\p{L}[\p{L}\p{N} .'’()-]{0,58}?): (.*)$/u.exec(l);
    return m ? { who: NUMBERED.test(m[1]) ? '' : m[1], text: m[2] } : { who: '', text: l };
  });
}

/** Someone makes a motion themselves. */
const MOVES = /\bso moved\b|\bI(?:['’]ll| will| would| want to| would like to|['’]d like to)? (?:so )?(?:move (?:to|that|we|for)|make (?:a|the|that) motion|vote to adjourn)\b|(?:^|[.!?,] )(?:move|moved|motion) (?:to|that|we)\b/i;
/** Someone talks of one: "Do I have a motion?" */
const MOTION = /\bmotions?\b(?! (?:sensor|detector|light|activated))/i;
/** "Second." on its own, not "one second" or "the second bid". */
const SECONDS = /\bseconded\b|\bI(?:['’]ll| will| can)? second\b|(?:^|[.!?,] )second(?: it| that| the motion)?(?=[.!]|$)/i;
const OPENED = /\bto order\b|\bquorum\b|\b(?:let['’]?s|we(?:['’]ll| can| will)?|I(?:['’]ll| will)?) (?:go ahead and )?(?:get )?(?:start|started|begin|going)\b/i;

const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = 'zero ten twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const upTo99 = (n: number) => (n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}`);
const upTo999 = (n: number) => (n < 100 ? upTo99(n) : `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ` ${upTo99(n % 100)}` : ''}`);
/** "sixty one twenty seven", "four eighty" or "four oh five": a pair of digits said after others. */
const pair = (n: number) => (n < 10 ? `oh ${ONES[n]}` : upTo99(n));

/** The ways people say a whole number of dollars: "$4,200" is "forty two hundred" or "four thousand two hundred". */
function waysToSay(n: number): string[] {
  const [thousands, rest] = [Math.floor(n / 1000), n % 1000];
  const [hundreds, last] = [Math.floor(n / 100), n % 100];
  const out = [String(n)];
  const short = rest >= 100 ? [upTo999(rest), rest % 100 ? `${ONES[Math.floor(rest / 100)]} ${pair(rest % 100)}` : ''] : [rest ? upTo99(rest) : ''];
  if (n < 1000) out.push(...short);
  else {
    for (const s of short) if (s || !rest) out.push(`${upTo999(thousands)} thousand ${s}`.trim(), `${thousands} thousand ${s}`.trim());
    // "thirteen six fifty" for $13,650
    if (thousands >= 10 && rest >= 100) for (const s of short) if (s) out.push(`${upTo999(thousands)} ${s}`);
    if (hundreds < 100) out.push(last ? `${upTo99(hundreds)} hundred ${upTo99(last)}` : `${upTo99(hundreds)} hundred`, ...(last ? [`${upTo99(hundreds)} ${pair(last)}`] : []));
  }
  return [...new Set(out.filter(Boolean))];
}

const NUMBER_WORD = new RegExp(`^(?:\\d+|${[...ONES, ...TENS, 'hundred', 'thousand', 'million', 'oh'].join('|')})$`);

/** Whether an amount such as "$4,200" is said in the parts without a dollar sign, in digits or in words. */
export function saysAmount(amount: string, parts: Part[]): boolean {
  const m = /^\$\s?([\d,]+)(?:\.00)?(?:\s?(thousand|K))?$/i.exec(amount.trim());
  const n = m ? Number(m[1].replace(/,/g, '')) * (m[2] ? 1000 : 1) : 0;
  if (!n || n >= 1_000_000) return false;
  const words = parts.map((p) => p.text).join('\n').toLowerCase().replace(/(\d),(?=\d{3}\b)/g, '$1').replace(/[-–]/g, ' ').split(/[^\p{L}\p{N}.']+/u).map((w) => w.replace(/^[.']+|[.']+$/g, '')).filter((w) => w && w !== 'and');
  return waysToSay(n).some((way) => {
    const want = way.split(' ');
    return words.some((_, i) => want.every((w, k) => words[i + k] === w)
      // "one hundred forty two hundred" doesn't say $4,200.
      && !(i > 0 && NUMBER_WORD.test(words[i - 1])) && !(NUMBER_WORD.test(words[i + want.length] || '') && words[i + want.length] !== 'one'));
  });
}

const spoken = (n: number) => `(?:${n}|${n < 20 ? ONES[n] : n}${n === 0 ? '|nothing|none|nil' : ''})`;
/** Whether someone says how the vote came out: "three to nothing", "that's three", "all three". */
function saysCount(yes: number, no: number, text: string): boolean {
  if (new RegExp(String.raw`\b${spoken(yes)} ?(?:to|-|–|against) ?${spoken(no)}\b`, 'i').test(text)) return true;
  return no === 0 && new RegExp(String.raw`\bthat['’]?s ${spoken(yes)}\b|\ball ${spoken(yes)}(?: of us)?(?=\s*(?:[.,!?]|$))|\b${spoken(yes)} (?:in favor|ayes?|yes(?:es)?)\b|\bunanimous`, 'i').test(text);
}

/** Whether one of these lines was said by the person the draft names. A line with no name on it could be anyone's. */
const byThem = (lines: Said[], name: string) => {
  const words: string[] = name.toLowerCase().match(/\p{L}+/gu) || [];
  return lines.some((l) => !l.who || (l.who.toLowerCase().match(/\p{L}+/gu) || []).some((w) => words.includes(w)));
};

const MOVER = /,?\s+(?:made |moved )?by ((?!the\b)\p{Lu}[^,.;]*?)(?=\s*(?:,|;|\.|\band seconded\b|$))/u;
const SECONDER = /,?\s+(?:and )?seconded by ([^,.;]+)/i;
const RESULT = String.raw`(?:passed|passes|carried|carries|approved|adopted|failed|defeated)`;
const TALLY = new RegExp(String.raw`(\b${RESULT}\b[^.;,]*?),?\s+(?:(?:by |on |with )?(?:a vote of )?(\d{1,2}) ?(?:to|-|–) ?(\d{1,2})|(unanimously))(?=\s*(?:[.,;]|$))`, 'i');

/**
 * A motion or decision as far as the recording backs it up, and what a person should listen for.
 * `parts` are the ones the draft names, and `next` the part after them, since a vote can run on.
 */
export function heardMotion(words: string, parts: Part[], next?: Part): { words: string; note: string } {
  const isMotion = /\bmotion\b|\bmoved\b|\bseconded\b/i.test(words);
  // A motion to adjourn close by says nothing about this one.
  const lines = linesOf(next ? [...parts, next] : parts).filter((l) => /\badjourn/i.test(words) || !/\badjourn/i.test(l.text));
  const text = lines.map((l) => l.text).join('\n');
  const moves = lines.filter((l) => MOVES.test(l.text));
  let out = words;
  const gone: string[] = [];
  const count = TALLY.exec(out);
  const counted = !count || (count[4] ? /\bunanimous|\ball in favor\b/i.test(text) : saysCount(Number(count[2]), Number(count[3]), text));
  if (!counted) {
    out = out.replace(TALLY, '$1');
    gone.push('the count');
  }
  if (isMotion && !moves.length && !MOTION.test(text)) {
    // Nobody made a motion, so all the minutes can say is what was agreed.
    out = out.replace(TALLY, '$1').replace(SECONDER, '').replace(MOVER, '')
      .replace(/^(?:an? |the )?motion to /i, 'The board agreed to ').replace(/^(?:an? |the )?motion that /i, 'The board agreed that ')
      .replace(new RegExp(String.raw`(?<=[.!?])\s+(?:The motion |It |Motion )?(?:was )?${RESULT}\s*\.?$`, 'i'), '').replace(new RegExp(String.raw`,\s*${RESULT}\s*\.?$`, 'i'), '.');
    return { words: out, note: 'how the board decided. Nobody makes a motion there' };
  }
  if (isMotion) {
    const seconder = SECONDER.exec(out);
    if (seconder && !byThem(lines.filter((l) => SECONDS.test(l.text)), seconder[1])) {
      out = out.replace(SECONDER, '');
      gone.unshift('who seconded it');
    }
    const mover = MOVER.exec(out);
    if (mover && !/seconded\s*$/i.test(out.slice(0, mover.index)) && moves.length && !byThem(moves, mover[1])) {
      out = out.replace(MOVER, '');
      gone.unshift('who moved it');
    }
  }
  const what = isMotion ? 'the motion and the vote' : 'how the board decided';
  return { words: out, note: gone.length ? `${what}. The recording doesn't back up ${gone.join(' or ')}` : what };
}

/** The opening line, without a person or a time nobody gave. Null when the recording backs it up, or the line is about something else. */
export function heardOpening(words: string, parts: Part[]): string | null {
  if (!/\b(?:called|came)\b[^.]*\bto order\b/i.test(words) || OPENED.test(parts.map((p) => p.text).join('\n'))) return null;
  return words.replace(/[^.]*\b(?:called|came)\b[^.]*\bto order\b[^.]*\.?/i, 'The meeting was called to order.');
}

/** A motion to adjourn that the draft left out, found by rule: who made it, who seconded, and the part it's in. */
export function adjournment(parts: Part[]): { words: string; at: number } | null {
  for (let at = parts.length - 1; at >= 0; at--) {
    const lines = linesOf([parts[at]]);
    const i = lines.findIndex((l) => /\b(?:move|moved|motion|vote)\b[^.?!]{0,20}\badjourn/i.test(l.text));
    if (i < 0) continue;
    const after = [...lines.slice(i + 1, i + 4), ...linesOf(parts.slice(at + 1, at + 2)).slice(0, 2)].slice(0, 3);
    // "Do I have a motion to adjourn?" is a question, so whoever answers made it.
    const asked = /\?/.test(lines[i].text) && !MOVES.test(lines[i].text);
    const mover = asked ? after.find((l) => MOVES.test(l.text)) : lines[i];
    const second = after.find((l) => l !== mover && SECONDS.test(l.text));
    return { words: `Motion to adjourn${mover?.who ? `, by ${mover.who}` : ''}${second?.who ? `, seconded by ${second.who}` : ''}.`, at };
  }
  return null;
}
