// What minutes have to record with care: who stepped aside from a decision, that the board met in
// closed session, and votes a community has to record by name. Rules, not an AI (docs/minutes.md).

import { linesOf, NAME, namesIn, samePerson, VOTERS } from './minutes-heard.ts';
import { outcomeOf, type MinutesTopic } from './minutes.ts';
import type { Part } from './transcript.ts';
import type { NamedVotes } from './types.ts';

// ---- Stepping aside

const ME = String.raw`\bI(?:['’]m| am|['’]ll| will|['’]d| would|['’]ve| have| need| want| should| do| may| might)*(?: going| like| got)?(?: to)?(?: (?:just|also|probably))? `;
/** "I have a conflict of interest", "I'm recusing myself". A conflict on its own is as often about a date. */
const CONFLICT = new RegExp(String.raw`${ME}(?:recus(?:e|ing)\b|(?:have |see |disclose |declare )?(?:an? )?(?:possible |potential |small )?(?:conflict of interest|(?:personal|financial) interest|conflict (?:here|(?:on|with) this (?:one|item|vote|bid|contract|company|vendor|project)))\b)`, 'i');
/** Taking no part in a decision, which someone can do without leaving the table. */
const SITS_OUT = new RegExp(String.raw`(?:${ME}|\blet me )(?:step(?:ping)? aside|sit(?:ting)? (?:this|that)(?: one)? out|stay(?:ing)? out of (?:this|that)(?: one)?)\b`, 'i');
const LEAVES = new RegExp(String.raw`(?:${ME}|\blet me )(?:step(?:ping)? out|leav(?:e|ing) the (?:room|call|meeting))\b`, 'i');
/** The first that fits is what the minutes say, so a conflict comes before leaving over it. */
const KINDS = [['conflict', CONFLICT], ['sits out', SITS_OUT], ['leaves', LEAVES]] as const;
const NOT_SO = /(?:n['’]t|\bnot|\bnever|\bno|\bif|\bwhether|\bunless)\b[^,;]*$/i;
/** Anyone, not only the speaker: "Casey will step out for this one." */
const SPOKEN_OF = /\b(?:recus\w*|abstain\w*|conflicts? of interest|conflict (?:here|(?:on|with) this)|(?:personal|financial) interest|step(?:s|ped|ping)? (?:out|aside)|(?:leav(?:e|es|ing)|left) the (?:room|call|meeting)|(?:sit|sits|sitting|sat) (?:this|that)(?: one)? out)\b/i;
/** A line of a draft that says someone did. */
const CLAIMS = /\b(?:recus\w*|abstain\w*|conflicts? of interest(?! (?:polic|form|statement|rule))|stepped (?:out|aside)|left (?:the (?:room|call|meeting)|for part of)|did(?: not|n['’]t) (?:vote|take part|participate))\b/i;

export interface Aside {
  /** Empty when the recorder didn't name who spoke. */
  who: string;
  kind: (typeof KINDS)[number][0];
  /** Which part it's in. */
  at: number;
}

const sentences = (text: string): string[] => text.match(/[^.?!]+[.?!]*/g) || [];

/**
 * Everyone who says they have a conflict, are sitting a decision out or are leaving, once for each part.
 * What's said in a closed session stays out. `unread` are the parts nobody ticked, since a session can
 * run on from one of those. `lost` is true when someone was left out and nobody says the session ended,
 * so it may have been said in the open.
 */
export function asidesIn(parts: Part[], unread: Part[] = []): { found: Aside[]; lost: boolean } {
  const found: Aside[] = [];
  let closed = false;
  let lost = false;
  for (const part of [...parts, ...unread].sort((a, b) => a.page - b.page)) {
    const at = parts.indexOf(part);
    for (const l of linesOf([part])) {
      for (const said of sentences(l.text)) {
        closed = staysIn(closed, said);
        if (!closed) lost = false;
        if (at < 0 || said.trim().endsWith('?')) continue;
        const hits = KINDS.filter(([, words]) => {
          const m = words.exec(said);
          return m && !NOT_SO.test(said.slice(0, m.index));
        });
        if (!hits.length) continue;
        if (closed) {
          lost = true;
          continue;
        }
        const kind = hits[0][0];
        const same = found.find((f) => f.at === at && f.who === l.who);
        const rank = (k: Aside['kind']) => KINDS.findIndex(([name]) => name === k);
        if (!same) found.push({ who: l.who, kind, at });
        else if (rank(kind) < rank(same.kind)) same.kind = kind;
      }
    }
  }
  return { found, lost };
}

/** What to listen for on a line that says someone stepped aside, or "" when it says no such thing. */
export function asideNote(words: string, there: Part[]): string {
  if (!CLAIMS.test(words.replace(VOTERS, ''))) return '';
  return there.some((p) => SPOKEN_OF.test(p.text)) ? 'who stepped aside, from what, and when' : 'who stepped aside. Nobody says so there';
}

/** Whether a line already says this person stepped aside. */
export const saysAside = (words: string, a: Aside, everyone: string[]): boolean =>
  CLAIMS.test(words) && (!a.who || [...words.matchAll(new RegExp(NAME, 'gu'))].some((m) => samePerson(m[0], a.who, everyone)));

const LINES: Record<Aside['kind'], [director: string, does: string, check: string]> = {
  conflict: ['A director', 'disclosed a possible conflict of interest', 'what it was about, and whether they left the room or voted'],
  'sits out': ['A director', 'stepped aside from a decision', 'which one, and whether they left the room or voted'],
  leaves: ['Someone', 'left for part of the meeting', 'why, and whether they came back'],
};
export const asideLine = (a: Aside): string => `${a.who || LINES[a.kind][0]} ${LINES[a.kind][1]}.`;
export const asideCheck = (a: Aside): string => LINES[a.kind][2];

// ---- Closed sessions

const CLOSED = String.raw`(?:executive|closed)(?:[ -]door)? session`;
const IS_CLOSED = new RegExp(String.raw`\b${CLOSED}\b`, 'i');
const GOES_IN = new RegExp(String.raw`\b(?:go|going|went|gone|mov(?:e|ed|ing)|adjourn(?:ed|ing)?|recess(?:ed|ing)?|enter(?:ed|ing)?|back)(?: now)?(?: in| into| to| for| from)?(?: an?| the| our)? ${CLOSED}\b|\b(?:we['’]re|we are|this is)(?: now)?(?: in)?(?: an?| the| our)? ${CLOSED}\b(?! (?:items?|topics?|matters?|materials?|stuff|issues?)\b)`, 'i');
/** Someone says when the closed session comes, rather than that it starts. */
const LATER = /\b(?:after|later|when|once|until|before|at the end)\b/i;
const COMES_OUT = new RegExp(String.raw`\b(?:back|out|return(?:ed|ing)?|com(?:e|ing) out)\b[^.?!]{0,20}\b(?:open session|(?:from|of)(?: the| our| an?)? ${CLOSED})\b|\b(?:in|resum(?:e|ed|ing)|start(?:ing)?)(?: the| our)? open session\b|\breconven(?:e|ed|ing)\b|\b(?:we['’]re|we are) back\b(?! in(?:to)?\b(?! (?:the )?(?:open|regular)))|\bback (?:on the record|to order)\b|\b(?:end(?:s|ed|ing)?|clos(?:e|es|ed|ing)|conclud(?:e|es|ed|ing)|adjourn(?:ed|ing)?)(?: of)?(?: the| our| this)? ${CLOSED}\b|\b${CLOSED} (?:is|has|was) (?:now )?(?:over|done|ended|closed|adjourned|concluded)\b`, 'i');

export const isClosed = (title: string): boolean => IS_CLOSED.test(title);
export const HELD = 'The board met in closed session.';

/** The words a minutes line needs to say that a closed session was held, when, and about what in general. */
const TIME = String.raw`\d{1,2}(?::\d\d(?: ?[ap]\.?m\b\.?)?| ?[ap]\.?m\b\.?)`;
const WHEN = new RegExp(String.raw`,?\s(?:at|from|until|around|about|to|between)(?: about| around| approximately)? (?:\d{1,2} (?:to|and|until) )?${TIME}(?: (?:to|and|until) ${TIME})?|\sfor (?:about |around |approximately )?\d{1,3} minutes\b`, 'gi');
const WENT = String.raw`(?:met|moved|went|entered|adjourned|recessed|reconvened|returned|resumed|came|convened|held|began|started|ended|closed|opened|(?:was|were) (?:held|closed|ended|adjourned|reconvened))`;
const WHERE = String.raw`(?: (?:back|out))?(?: (?:in|into|to|of|from|for))?(?: an?| the| its)? (?:${CLOSED}|(?:open|regular) session|(?:open |regular )?meeting)`;
const GOES = String.raw`${WENT}(?: briefly)?(?:${WHERE})*`;
/** A few plain words. A name, an amount or a word that tells what someone said, did or wants is more than a subject. */
const PLAIN = String.raw`(?: (?!(?:that|who|which|whether|because|if|after|since|sa(?:id|ys?)|told|wants?|would|will|should|could|can|may|is|are|was|were|has|have|had|heard|owes?|owing|us|our|\p{Ll}+ed)\b)\p{Ll}[\p{Ll}'’-]*){1,7}`;
const SUBJECT = String.raw`(?: (?:on|about|over|for|regarding|concerning|to (?:discuss|consider|review)))${PLAIN}`;
const BOARD = String.raw`(?:(?:the|an?) )?(?:board(?: of directors| members)?|directors|members|meeting|${CLOSED}|it|they)`;
const ONLY_HELD = new RegExp([
  String.raw`^${BOARD}(?: then| also| briefly)? ${GOES}(?: with (?:the|its) (?:association['’]s |board['’]s )?(?:attorney|legal counsel|counsel|manager))?(?:,? and(?: then)? ${GOES})*(?:${SUBJECT})?(?:,? (?:and|then|and then) ${GOES})*$`,
  String.raw`^${BOARD} (?:discussed|considered|reviewed)${PLAIN} in(?: an?| the)? ${CLOSED}$`,
  String.raw`^(?:in|during)(?: an?| the)? ${CLOSED},? ${BOARD} (?:discussed|considered|reviewed)${PLAIN}$`,
  String.raw`^no (?:action|actions|votes?|decisions?) (?:was|were) (?:taken|made|held)(?: in(?: the)? ${CLOSED})?$`,
].join('|'), 'u');
/** A line that says no more than that the session was held, when, and its general subject. */
export function onlyHeld(words: string): boolean {
  const plain = words.replace(/\s*\[(?:check:|from |part |\d)[^\]]*\]/gi, '')
    // "at 8:05 p.m. No action was taken." is still two sentences.
    .replace(WHEN, (time, at: number, all: string) => (time.endsWith('.') && /^(?:$|\s+\p{Lu})/u.test(all.slice(at + time.length)) ? '.' : ''))
    .replace(/\b(?:Board|Directors|Members|Meeting|Executive|Closed|Open|Regular|Session)\b/g, (w) => w.toLowerCase());
  const said = sentences(plain).map((s) => s.trim().replace(/[\s.!,]+$/, '')).filter(Boolean);
  return said.length > 0 && said.every((s) => ONLY_HELD.test(s[0].toLowerCase() + s.slice(1)));
}

/** Whether someone says the board is going into closed session, or is in one, or comes to one at this meeting. */
function goesIn(said: string): boolean {
  const m = said.trim().endsWith('?') ? null : GOES_IN.exec(said);
  return Boolean(m) && !NOT_SO.test(said.slice(0, m!.index)) && !/\bnext (?:time|month|week|quarter|meeting)\b/i.test(said) && !comesOut(said);
}
/** Whether someone says the closed session is over. "We'll vote when we're back in open session" doesn't. */
function comesOut(said: string): boolean {
  const m = said.trim().endsWith('?') ? null : COMES_OUT.exec(said);
  return Boolean(m) && !NOT_SO.test(said.slice(0, m!.index)) && !LATER.test(said) && (!/(?:['’]ll|\b(?:will|should|can))\b/i.test(said) || /\bnow\b/i.test(said));
}

/** Whether the board is in closed session once someone has said this. */
const staysIn = (closed: boolean, said: string): boolean => (closed ? !comesOut(said) : goesIn(said) && !LATER.test(said));

/** Which parts have any of a closed session in them, from where it starts until someone says it's over. */
export function inClosedSession(parts: Part[]): boolean[] {
  let closed = false;
  return parts.map((p) => {
    let any = closed;
    for (const said of linesOf([p]).flatMap((l) => sentences(l.text))) {
      closed = staysIn(closed, said);
      any ||= closed;
    }
    return any;
  });
}

/** The first part in which someone says the board is going into closed session, or is back from one. Null when nobody does. */
export function closedAt(parts: Part[]): Part | null {
  const says = (said: string) => goesIn(said) || (comesOut(said) && IS_CLOSED.test(said));
  return parts.find((p) => linesOf([p]).some((l) => sentences(l.text).some(says))) || null;
}

// ---- Votes by name

/** "account ... attorney" finds the two in that order, with anything between them in the same sentence. */
const pattern = (phrase: string) => phrase.trim().split(/\s*(?:\.{3}|…)\s*/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')).join('[^.]*(?<![\\p{L}\\d])');

/**
 * Whether a decision is one the community records by name, and doesn't yet. With a count, each side
 * needs that many names. Without one, only a unanimous no goes without the names of who voted yes.
 */
export function needsNames(words: string, named: NamedVotes | undefined): boolean {
  if (!named || !named.words.some((w) => new RegExp(`(?<![\\p{L}\\d])${pattern(w)}`, 'iu').test(words))) return false;
  const listed = (how: string) => [...words.matchAll(VOTERS)].filter((m) => m[1].toLowerCase() === how).flatMap((m) => namesIn(m[2])).length;
  const [yes, no] = [listed('voting yes'), listed('voting no')];
  const { result, vote } = outcomeOf(words.replace(VOTERS, ''));
  const count = /^(\d+) to (\d+)$/.exec(vote);
  if (count) return yes < Number(count[1]) || no < Number(count[2]);
  return !yes && !(no && result === 'Failed' && vote === 'Unanimous');
}

// ---- What the page says about finished text, whoever wrote it

/** Decisions that still need each director's vote by name, and closed sessions that say more than that they were held. */
export function asideProblems(topics: MinutesTopic[], named: NamedVotes | undefined): { votes: string[]; closed: boolean } {
  return {
    votes: topics.flatMap((t) => t.lines).filter((l) => l.kind === 'motion' && needsNames(l.text, named)).map((l) => l.text),
    closed: topics.some((t) => isClosed(t.title) && t.lines.some((l) => l.kind !== 'motion' && !onlyHeld(l.text))),
  };
}
