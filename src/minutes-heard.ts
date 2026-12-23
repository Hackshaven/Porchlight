// Checks an AI's draft of the minutes against what was said (docs/minutes.md). Small models fill in
// what usually happens at a meeting: a motion nobody made, a second, "3 to 0". What the transcript
// doesn't back up is taken out, and the note beside the line says so.

import { soundOf } from './private-text.ts';
import type { Part } from './transcript.ts';

export interface Said {
  /** Empty when the recorder didn't name who spoke. */
  who: string;
  text: string;
}

const NUMBERED = /^(?:speaker|participant|person|voice) ?\d{1,2}$/i;

export function linesOf(parts: Part[]): Said[] {
  return parts.flatMap((p) => p.text.split('\n')).map((l) => {
    const m = /^(\p{L}[\p{L}\p{N} .'’()-]{0,58}?): (.*)$/u.exec(l);
    return m ? { who: NUMBERED.test(m[1]) ? '' : m[1], text: m[2] } : { who: '', text: l };
  });
}

/** Everyone a recorder or a person named as speaking. */
export const speakersOf = (parts: Part[]): string[] => [...new Set(linesOf(parts).map((l) => l.who).filter(Boolean))];

/** A person's name as minutes write it: "Riley", "Riley Stone" or "Riley J. Stone". */
export const NAME = String.raw`(?!(?:The|An?)\b)\p{Lu}[\p{L}'’-]+(?: (?:\p{Lu}[\p{L}'’-]+|\p{Lu}\.(?= \p{Lu})))*`;
/** Words that make what follows a question or a maybe: "Should I move to…", "if we have a motion". */
const NOT_YET = String.raw`(?<!\b(?:do|did|does|can|could|may|might|shall|should|would|will|if|unless|until|before|whether) )`;
/** What people move to do, so that "Riley moved to the lake" isn't a motion. */
const DOES = String.raw`(?:approve|accept|adopt|adjourn|allow|amend|appoint|ask|authorize|change|close|deny|defer|elect|end|hire|hold|pay|postpone|put|raise|ratify|reject|renew|send|set|sign|spend|table|wait|withdraw)`;

/** Someone makes a motion themselves. */
const I_MOVE = new RegExp(String.raw`${NOT_YET}\bI(?:['’]ll| will| would| want to| would like to|['’]d like to)? (?:so )?(?:(?:move|motion) (?:to|that|we|for)|make (?:a|the|that) motion|vote to adjourn)\b|\blet me make (?:a|the|that) motion\b`, 'i');
/** The same without "I", which is a request when it's a question: "Motion to approve the bid?" */
const MOVED = new RegExp(String.raw`\bso moved\b|(?:^|[,;] )(?:(?:move|motion) (?:to|that|we)|moved (?:that|we|to ${DOES}))\b`, 'i');
/** Someone says who made one: "Casey moved to approve it." */
const THEY_MOVED = new RegExp(String.raw`(?:^|[\s,])(${NAME}) (?:has |had |just )?(?:moved (?:that|we|to ${DOES})|made (?:a|the|that) motion|motioned)\b`, 'u');
/** Words that show a motion was made, without who made it. */
const WAS_MADE = new RegExp(String.raw`\bmotion (?:has |was |is |then )?(?:been )?(?:made|seconded|withdrawn|carries|carried|passes|passed|approved|adopted|fails|failed|dies|died|defeated)\b|\bthere(?:['’]s| is| was) a motion\b|${NOT_YET}\b(?:we|I)(?:['’]ve got|['’]ve| have| had| hear| heard) a motion\b|\bmotion and (?:a )?second\b|\b(?:he|she|they) made (?:a|the|that) motion\b|\bmoved and seconded\b`, 'i');
/** "Second." on its own, not "one second" or "the second bid". */
const I_SECOND = new RegExp(String.raw`${NOT_YET}\bI(?:['’]ll| will| can)? second\b|(?:^|[,;] )second(?: it| that| the motion)?(?=\s*[.!]?$)`, 'i');
const THEY_SECONDED = new RegExp(String.raw`(?:^|[\s,])(${NAME}) (?:has |had |just )?seconded\b|\bseconded by (${NAME})`, 'u');
const WAS_SECONDED = /(?<!\b(?:nobody|no one|never|not|n['’]t) (?:has |was |been )*)\bseconded\b/i;
const NOBODY = /^(?:nobody|no|none|one|who|we|you|i|they|he|she|it|someone|somebody|anyone|anybody|everyone|if|when|once|that|and|but|so)$/i;

/** Someone making a motion or a second. `who` is empty when the recording doesn't show who. */
interface Act {
  who: string;
}

function actsIn(lines: Said[], mine: (sentence: string, asks: boolean) => boolean, theirs: RegExp, some: RegExp): Act[] {
  return lines.flatMap((l) => (l.text.match(/[^.?!]+[.?!]*/g) || []).flatMap((raw): Act[] => {
    const sentence = raw.trim();
    const asks = sentence.endsWith('?');
    if (mine(sentence, asks)) return [{ who: l.who }];
    if (asks || /\b(?:if|unless|until|before|whether)\b/i.test(sentence)) return [];
    const named = theirs.exec(sentence);
    const who = named?.[1] || named?.[2] || '';
    if (who && !NOBODY.test(who)) return [{ who }];
    return some.test(sentence) && !/\b(?:nobody|no one)\b/i.test(sentence) ? [{ who: '' }] : [];
  }));
}
/** Whether whoever says this makes the motion, or the second, themselves. A question may only ask for one. */
const iMove = (sentence: string, asks: boolean) => I_MOVE.test(sentence) || (!asks && MOVED.test(sentence));
const iSecond = (sentence: string, asks: boolean) => !asks && I_SECOND.test(sentence);
const doesIn = (l: Said, mine: typeof iMove) => (l.text.match(/[^.?!]+[.?!]*/g) || []).some((s) => mine(s.trim(), s.trim().endsWith('?')));
const movesIn = (lines: Said[]) => actsIn(lines, iMove, THEY_MOVED, WAS_MADE);
/** Whether this person makes a motion here, rather than saying that there is one. */
const makesOne = (l: Said) => doesIn(l, iMove);
const secondsIn = (lines: Said[]) => actsIn(lines, iSecond, THEY_SECONDED, WAS_SECONDED);

/** What people say when they agree without a vote: "Everyone okay with that?", "I'm good." */
const AGREES = /\b(?:everyone|everybody|all|you|we(?:['’]re)?|I(?:['’]m| am)?) (?:all )?(?:okay|ok|fine|good|happy|comfortable|agree(?:d|s)?)\b|\b(?:agreed|sounds good|no objections?)\b/i;
/** Whether these words make a motion, call a vote, or are someone's vote or agreement. */
export function decides(text: string): boolean {
  const line = [{ who: '', text }];
  return movesIn(line).length > 0 || secondsIn(line).length > 0 || votesIn(line).last >= 0 || UNANIMOUS.test(text) || AGREES.test(text);
}

/** Whether a voice the recorder didn't name does this. */
const byNobodyNamed = (lines: Said[], mine: typeof iMove) => lines.some((l) => !l.who && doesIn(l, mine));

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
      && !(i > 0 && NUMBER_WORD.test(words[i - 1]))
      // "The 4200 one" is a bid. "Four thousand two hundred one" is another amount.
      && !(NUMBER_WORD.test(words[i + want.length] || '') && !(words[i + want.length] === 'one' && way === String(n))));
  });
}

const spoken = (n: number) => `(?:${n}|${n < 20 ? ONES[n] : n}${n === 0 ? '|nothing|none|nil' : ''})`;
/** Whether someone says how the vote came out: "three to nothing", "that's three", "all three". A question isn't an answer. */
function saysCount(yes: number, no: number, text: string): boolean {
  if (new RegExp(String.raw`\b${spoken(yes)} ?(?:to|-|–|against) ?${spoken(no)}\b`, 'i').test(text)) return true;
  return no === 0 && new RegExp(String.raw`\bthat['’]?s ${spoken(yes)}\b(?!\s*\?)|\ball ${spoken(yes)}(?: of us)?(?=\s*(?:[.,!]|$))|\b${spoken(yes)} (?:in favor|ayes?|yes(?:es)?)\b(?!\s*\?)`, 'i').test(text);
}
/** Whether someone says everyone agreed. "All in favor?" only asks. */
const UNANIMOUS = /(?<!\b(?:not|n['’]t|if it['’]s) )\bunanimous(?:ly)?\b(?!\s*\?)|\b(?:everyone|everybody|we all|all of us)(?:['’]s| is| are)? (?:in favor|agrees?|voted (?:yes|for)|said (?:yes|aye))\b(?!\s*\?)/i;

const wordsOf = (name: string): string[] => (name.toLowerCase().match(/\p{L}+/gu) || []).filter((w) => !/^(?:mr|mrs|ms|miss|dr)$/.test(w));
const alike = (a: string, b: string) => a === b || (soundOf(a) !== '' && soundOf(a) === soundOf(b));
const within = (some: string[], all: string[]) => some.length > 0 && some.every((w) => all.some((x) => alike(w, x)));
/** Whether two names are one person: the same words, or a short form that fits nobody else who spoke. A shared last name isn't enough. */
export function samePerson(a: string, b: string, everyone: string[]): boolean {
  const [short, long] = [wordsOf(a), wordsOf(b)].sort((x, y) => x.length - y.length);
  if (short.join(' ') === long.join(' ')) return short.length > 0;
  return within(short, long) && !everyone.map(wordsOf).some((p) => p.length > short.length && p.join(' ') !== long.join(' ') && within(short, p));
}

const ASKS_FOR = /\b(?:in favor|roll call|call the roll|how do you vote|your vote|ayes?)\b|^let['’]?s (?:go ahead and )?(?:take (?:a|the) )?vote(?: on (?:it|that|this))?(?: now)?$/i;
const ASKS_AGAINST = /\b(?:opposed|opposition|against|nays?)\b/i;
/** A call for the no votes that is nothing else, so it starts a vote on its own: "Any opposed?" */
const CALLS_AGAINST = /^(?:(?:and|is|are|there|all|any|anyone|anybody|those) )*(?:opposed|opposition|nays?)(?: to (?:it|that|this|the motion))?$/i;
/** What someone says that is their vote, whether or not anyone asked for it. */
const VOTES_YES = /^i(?:['’]ll| will|['’]m| am)? vot(?:e|ing) (?:yes|aye|in favor|for (?:it|that|this))(?: on (?:it|that|this))?$/i;
const VOTES_NO = /^i(?:['’]ll| will|['’]m| am)? vot(?:e|ing) (?:no|nay|against(?: (?:it|that|this))?)(?: on (?:it|that|this))?$/i;
const ABSTAINS = /^(?:abstain(?:ing)?|i(?:['’]ll| will|['’]m going to| am going to|['’]m| am| have to|['’]ll have to| need to)? abstain(?:ing)?)\b(?!.*\b(?:if|unless)\b)/i;
/** The same as an answer. Before anyone asks, "I'm opposed" is only what someone thinks. */
const YES = /^(?:aye|yea|i(?:['’]m| am) (?:in favor|for it)|in favor)$/i;
const NO = /^(?:nay|i(?:['’]m| am) (?:opposed|against (?:it|that|this)|a no)|i oppose (?:it|that|this))$/i;

export interface Votes {
  yes: string[];
  no: string[];
  abstain: string[];
  /** Votes by people the recorder didn't name. */
  unnamed: Array<'yes' | 'no' | 'abstain'>;
  /** Which line has the last vote, or the last call for one. -1 when there is none. */
  last: number;
}

/**
 * Who says how they vote. "I vote no" always counts. A bare "Yes" or "No" counts only as an answer to
 * the call for the vote, because "Any opposed?" "No." is nobody voting no, and so is "Any questions?" "No."
 */
export function votesIn(lines: Said[]): Votes {
  const votes: Votes = { yes: [], no: [], abstain: [], unnamed: [], last: -1 };
  let asked: 'for' | 'against' | 'else' | '' = '';
  let asker = '';
  lines.forEach((l, at) => {
    for (const raw of l.text.match(/[^.?!]+[.?!]*/g) || []) {
      const said = raw.trim().replace(/[\s.,!?]+$/, '').replace(/^(?:(?:um|uh|well|okay|ok|and|so)\b,? )+/i, '');
      const asks = raw.trim().endsWith('?');
      // "Morgan?" passes the question on.
      const passes = asks && new RegExp(`^(?:and )?${NAME}$`, 'u').test(said);
      const how = asks ? '' : VOTES_YES.test(said) ? 'yes' : VOTES_NO.test(said) ? 'no' : ABSTAINS.test(said) ? 'abstain'
        : !asked ? '' : YES.test(said) || (asked === 'for' && /^(?:yes|yeah|yep)$/i.test(said)) ? 'yes'
        : NO.test(said) || (asked === 'for' && /^no$/i.test(said)) || (/^opposed$/i.test(said) && l.who !== asker) ? 'no' : '';
      if (how) {
        if (!l.who) votes.unnamed.push(how);
        else if (!votes[how].includes(l.who)) votes[how].push(l.who);
        votes.last = at;
      } else if (ASKS_AGAINST.test(said) && ((asked && asks) || (CALLS_AGAINST.test(said) && (asks || asked || !/^(?:opposed|opposition|nays?)$/i.test(said))))) {
        if (!asked) asker = l.who;
        [asked, votes.last] = ['against', at];
      } else if (ASKS_FOR.test(said) && (asks || /^(?:all|those|let['’]?s|roll)\b/i.test(said))) [asked, asker, votes.last] = ['for', l.who, at];
      else if (asks && asked && !passes) asked = 'else';
    }
  });
  return votes;
}

/** How each director voted, as minutes say it after the result: "Voting no: Casey. Abstaining: Riley and Morgan." */
export const VOTERS = /\s*\b(Voting (?:yes|no)|Abstaining): ((?:[^.;]|(?<=\b\p{Lu})\.)+)[.;]?/giu;
/** The names in "Riley, Casey and Morgan". */
export const namesIn = (list: string): string[] => list.split(/,\s*(?:and\s+)?|\s+and\s+/).map((n) => n.trim()).filter(Boolean);
/**
 * Takes out each name the recording doesn't show voting that way, or shows voting two ways, since
 * two votes can be close together. `unsaid` is who votes no or abstains there with no word of it.
 */
function heardVoters(words: string, votes: Votes, everyone: string[]): { text: string; gone: boolean; unsaid: string[] } {
  let gone = false;
  const ways = (name: string) => [votes.yes, votes.no, votes.abstain].filter((v) => v.includes(name)).length;
  const text = [...words.matchAll(VOTERS)].map(([, how, list]) => {
    const said = votes[/yes$/i.test(how) ? 'yes' : /no$/i.test(how) ? 'no' : 'abstain'].filter((n) => ways(n) === 1);
    const names = namesIn(list);
    const kept = names.filter((n) => said.some((s) => samePerson(s, n, everyone)));
    gone ||= kept.length < names.length;
    return kept.length ? ` ${how}: ${kept.length > 1 ? `${kept.slice(0, -1).join(', ')} and ${kept[kept.length - 1]}` : kept[0]}.` : '';
  }).join('');
  const listed = [...text.replace(/Voting yes: [^.;]*/gi, '').matchAll(new RegExp(NAME, 'gu'))].map((m) => m[0]);
  const against = [...new Set([...votes.no, ...votes.abstain])];
  const unsaid = against.filter((n) => !listed.some((l) => samePerson(l, n, everyone)));
  return { text, gone, unsaid: votes.unnamed.some((v) => v !== 'yes') ? [...unsaid, unsaid.length ? 'someone else' : 'Someone'] : unsaid };
}

/** The one person who does this, or '' when nobody with a name does, or more than one. */
const onlyOne = (acts: Act[], everyone: string[]) => (acts.length && acts.every((a) => a.who && samePerson(a.who, acts[0].who, everyone)) ? acts[0].who : '');
const byThem = (acts: Act[], name: string, everyone: string[]) => acts.some((a) => a.who !== '' && samePerson(a.who, name, everyone));

/** ", by Casey", "made by Casey" or "Motion by Casey". "The proposal by Example Tree Care" isn't who moved it. */
const MOVER = new RegExp(String.raw`(?:,\s*(?:made |moved )?|\s+(?:made |moved )|(?<=^(?:(?:An?|The) )?[Mm]otion)\s+|\s+(?=by ${NAME},? (?:and )?seconded\b))by (${NAME})(?=\s*(?:[,;.]|$)|\s+(?:and|to|that)\b)`, 'u');
/** "Casey moved to approve…" */
const MOVED_IT = new RegExp(String.raw`^(${NAME}) (?:moved|made (?:a|the) motion|motioned) (to|that) `, 'u');
const SECONDER = new RegExp(String.raw`,?\s+(?:and )?seconded by (${NAME}|(?:the|an?) \p{L}+)`, 'u');
const RESULT = String.raw`(?:passed|passes|carried|carries|approved|adopted|failed|defeated)`;
const TALLY = new RegExp(String.raw`(\b${RESULT}\b[^.;,]*?),?\s+(?:(?:by |on |with )?(?:a vote of )?(\d{1,2}) ?(?:to|-|–) ?(\d{1,2})|(unanimously))(?=\s*(?:[.,;]|$))`, 'i');

/** The words at the end that say it didn't pass, or was put off. What it's about can have them too: "Motion to replace the failed pump." */
const atEnd = (outcome: string) => new RegExp(String.raw`(?:(?<=[.!?])\s+|[,;]\s*(?:and\s+)?)(?:the motion |it |motion )?(?:was |has |is )?(?:${outcome})\b[^.;]*\.?$`, 'i');
const LOST = atEnd(String.raw`failed|fails|defeated|rejected|denied|withdrawn|voted down|did(?: not|n['’]t) (?:pass|carry)|not (?:passed|approved|adopted|carried)`);
const PUT_OFF = atEnd('tabled|postponed|deferred');
const WON = atEnd(RESULT);
const TO_ADJOURN = /\b(?:move|moved|motion|vote)\b[^.?!]{0,20}\badjourn/i;

/**
 * A motion or decision as far as the recording backs it up, and what a person should listen for.
 * `parts` are the ones the draft names, `next` the part after them, since a vote can run on, and
 * `everyone` who speaks at the meeting, so that a first name two people share isn't taken for one of them.
 */
export function heardMotion(words: string, parts: Part[], next?: Part, everyone: string[] = speakersOf(parts)): { words: string; note: string } {
  const isMotion = /\bmotion\b|\bmoved\b|\bseconded\b/i.test(words);
  const all = linesOf(next ? [...parts, next] : parts);
  // A motion to adjourn close by, and the second after it, say nothing about this one.
  const close = /\badjourn/i.test(words) ? -1 : all.findIndex((l) => TO_ADJOURN.test(l.text));
  const lines = close < 0 ? all : all.slice(0, close);
  const text = lines.map((l) => l.text).join('\n');
  const [moves, seconds] = [movesIn(lines), secondsIn(lines)];
  const { said, sure } = stretchFor(words, lines, everyone);
  const votes = votesIn(said);
  const voters = heardVoters(words, votes, everyone);
  let out = words.replace(VOTERS, '').trim();
  const gone: string[] = [];
  const instead: string[] = [];
  const count = TALLY.exec(out);
  // Counting who said what works only when everyone who voted has a name, and voted one way.
  const byRoll = (yes: number, no: number) => !votes.unnamed.length && votes.yes.length === yes && votes.no.length === no && !votes.yes.some((n) => votes.no.includes(n));
  if (count && !(count[4] ? UNANIMOUS.test(text) : saysCount(Number(count[2]), Number(count[3]), text) || byRoll(Number(count[2]), Number(count[3])))) {
    out = out.replace(TALLY, '$1');
    gone.push('the count');
  }
  if (voters.gone) gone.push('how each one voted');
  if (isMotion && !moves.length && !seconds.length) {
    // Nobody made a motion, so all the minutes can say is what was agreed, or wasn't.
    out = out.replace(TALLY, '$1').replace(SECONDER, '').replace(MOVER, '').replace(MOVED_IT, 'Motion $2 ');
    const [agreed, that] = LOST.test(out) ? ['The board did not agree to', 'The board did not agree that']
      : PUT_OFF.test(out) ? ['The board put off deciding whether to', 'The board put off deciding whether']
      : ['The board agreed to', 'The board agreed that'];
    const start = /^(?:an? |the )?motion (?:was made )?(to|that) /i;
    if (start.test(out)) out = out.replace(LOST, '.').replace(PUT_OFF, '.').replace(WON, '.').replace(/\.{2,}$/, '.').replace(start, (_, w: string) => `${w.toLowerCase() === 'to' ? agreed : that} `);
    return { words: out + voters.text, note: 'how the board decided. Nobody makes a motion there' };
  }
  if (isMotion) {
    const seconder = SECONDER.exec(out);
    if (seconder && !byThem(seconds, seconder[1], everyone)) {
      out = out.replace(SECONDER, '');
      gone.unshift('who seconded it');
      const who = sure ? onlyOne(secondsIn(said), everyone) : '';
      if (who) instead.unshift(`${who} may have seconded it`);
      else if (sure && byNobodyNamed(said, iSecond)) instead.unshift("The transcript doesn't name the voice that seconded it");
    }
    const [mover, moved] = [MOVER.exec(out), MOVED_IT.exec(out)];
    if ((mover && !byThem(moves, mover[1], everyone)) || (moved && !byThem(moves, moved[1], everyone))) {
      out = out.replace(MOVER, '').replace(MOVED_IT, 'A motion was made $2 ');
      gone.unshift('who moved it');
      const who = sure ? onlyOne(movesIn(said), everyone) : '';
      if (who) instead.unshift(`${who} may have moved it`);
      else if (sure && byNobodyNamed(said, iMove)) instead.unshift("The transcript doesn't name the voice that moved it");
    }
  }
  const what = isMotion ? 'the motion and the vote' : 'how the board decided';
  const heard = [gone.length ? `The recording doesn't back up ${gone.join(' or ')}` : '', ...instead, voters.unsaid.length ? `${voters.unsaid.join(' and ')} may have voted no or abstained` : ''].filter(Boolean);
  return { words: out + voters.text, note: [what, ...heard].join('. ') };
}

/** Words that any motion has, so sharing them says nothing. */
const ANY_MOTION = /^(?:motion|mov(?:e|ed|ing)|approv(?:e|ed|al)|second(?:ed)?|pass(?:ed)?|carried|failed|vot(?:e|ed|es|ing)|favor|opposed|board|that|this|with|from|have|will|would|make|made|like|there|then|they|them|their|what|when)$/;
/** The words that say what a line is about, in a form that "painting" and "painted" share. */
export const topicWords = (text: string) => new Set((text.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) || []).filter((w) => !ANY_MOTION.test(w)).map((w) => w.replace(/(?<=\p{L}{4})(?:ing|ed|es|s)$/u, '')));
const textOf = (lines: Said[]) => lines.map((l) => l.text).join('\n');

/**
 * The stretch about this motion, from where someone makes it to where the next one is made, so that
 * nobody's vote on another motion counts. With more than one, it's the one that shares the most words.
 * A vote before any of them is on a motion from an earlier part. That's this one, unless a later
 * motion is plainly about the same thing. `sure` is false when which motion it is was only a guess.
 */
function stretchFor(words: string, lines: Said[], everyone: string[]): { said: Said[]; sure: boolean } {
  const starts = lines.flatMap((l, i) => (makesOne(l) ? [i] : []));
  if (!starts.length) return { said: lines, sure: true };
  const mover = MOVER.exec(words)?.[1] || MOVED_IT.exec(words)?.[1] || '';
  const about = topicWords(words.replace(VOTERS, '').replace(MOVER, '').replace(SECONDER, '').replace(MOVED_IT, ''));
  const shares = (said: Said[]) => [...topicWords(textOf(said))].filter((w) => about.has(w)).length;
  const best = starts.map((from, k) => {
    const made = lines[from];
    // "So moved" and "I move that we approve it" answer a question, which says what it's about.
    const bare = /\bso moved\b|\b(?:make|made) that motion\b|\b(?:accept|adopt|approve|do|pass|reject|table) (?:it|that|this)\b/i.test(made.text);
    const shared = shares(lines.slice(bare ? Math.max(from - 2, k ? starts[k - 1] + 1 : 0) : from, from + 1));
    return { said: lines.slice(from, starts[k + 1]), shared, score: shared * 2 + (mover && made.who && samePerson(made.who, mover, everyone) ? 1 : 0) };
  }).reduce((a, b) => (b.score > a.score ? b : a));
  const before = lines.slice(0, starts[0]);
  const { last } = votesIn(before);
  return last < 0 || best.shared > 1 || best.shared > shares(before.slice(0, last + 1)) ? { said: best.said, sure: starts.length === 1 || best.shared > 0 } : { said: before, sure: false };
}

/** Whether someone says a time of day, in digits or in words: "6:02", "six oh two", "six o'clock". */
function saysTime(hour: number, minute: number, text: string): boolean {
  const said = minute ? `${hour}:${String(minute).padStart(2, '0')}|${ONES[hour]} ${pair(minute).replace(' ', '[ -]')}` : String.raw`${hour}:00|(?:${hour}|${ONES[hour]})\s*(?:[ap]\.?m\b|o['’]?\s?clock)`;
  return new RegExp(String.raw`(?<![\d:])\b(?:${said})(?![\d:])`, 'i').test(text);
}

/** The opening line, without a person or a time nobody gave. Null when the recording backs it up, or the line is about something else. */
export function heardOpening(words: string, parts: Part[], everyone: string[] = speakersOf(parts)): string | null {
  if (!/\b(?:called|came)\b[^.]*\bto order\b/i.test(words)) return null;
  const openers = linesOf(parts).filter((l) => OPENED.test(l.text));
  const text = parts.map((p) => p.text).join('\n');
  const backed = (name: string) => byThem(openers, name, everyone);
  const out = words
    .replace(new RegExp(String.raw`^(${NAME}) called the meeting to order`, 'u'), (all, name: string) => (backed(name) ? all : 'The meeting was called to order'))
    .replace(new RegExp(String.raw`(\bto order\b[^;]*?),?\s+by (${NAME})`, 'u'), (all, before: string, name: string) => (backed(name) ? all : before))
    .replace(/(\bto order\b[^;]*?),?\s+at (?:about |around |approximately )?(1[0-2]|0?[1-9])(?::(\d\d))?(?:\s?(?:[ap]m\b|[ap]\.m\.))?/i, (all, before: string, h: string, m: string | undefined) => (saysTime(Number(h), Number(m || 0), text) ? all : before));
  return out === words ? null : out.replace(/[^.!?]$/, '$&.');
}

/** A motion to adjourn that the draft left out, found by rule: who made it, who seconded, and the part it's in. Null when nobody made one. */
export function adjournment(parts: Part[]): { words: string; at: number } | null {
  for (let at = parts.length - 1; at >= 0; at--) {
    const lines = linesOf([parts[at]]);
    for (let i = lines.length - 1; i >= 0; i--) {
      if (!TO_ADJOURN.test(lines[i].text)) continue;
      const after = [...lines.slice(i + 1, i + 4), ...linesOf(parts.slice(at + 1, at + 2)).slice(0, 2)].slice(0, 3);
      // "Do I have a motion to adjourn?" is a request, so whoever answers it made the motion. A motion to do something else doesn't answer it.
      const answers = after.filter((l) => /\badjourn/i.test(l.text) || !new RegExp(String.raw`\b(?:move|motion) (?:to|that|we)\b`, 'i').test(l.text));
      const move = movesIn([lines[i]])[0] || movesIn(answers)[0];
      const second = secondsIn(after)[0];
      if (!move && !second) continue;
      return { words: `Motion to adjourn${move?.who ? `, by ${move.who}` : ''}${second?.who ? `, seconded by ${second.who}` : ''}.`, at };
    }
  }
  return null;
}
