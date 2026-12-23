// What minutes have to record with care: who stepped aside from a decision, that the board met in
// closed session, and votes a community has to record by name. Rules, not an AI (docs/minutes.md).

import { linesOf, NAME, samePerson, VOTERS } from './minutes-heard.ts';
import type { MinutesTopic } from './minutes.ts';
import type { Part } from './transcript.ts';
import type { NamedVotes } from './types.ts';

// ---- Stepping aside

const ME = String.raw`\bI(?:['’]m| am|['’]ll| will|['’]d| would|['’]ve| have| need| want| should| do| may| might)*(?: going| like| got)?(?: to)?(?: (?:just|also|probably))? `;
/** "I have a conflict of interest", "I'm recusing myself". A conflict on its own is as often about a date. */
const CONFLICT = new RegExp(String.raw`${ME}(?:recus(?:e|ing)\b|(?:have |see |disclose |declare )?(?:an? )?(?:possible |potential |small )?(?:conflict of interest|(?:personal|financial) interest|conflict (?:here|(?:on|with) this (?:one|item|vote|bid|contract|company|vendor|project)))\b)`, 'i');
const LEAVES = new RegExp(String.raw`(?:${ME}|\blet me )(?:step(?:ping)? (?:out|aside)|leav(?:e|ing) the (?:room|call|meeting)|sit(?:ting)? (?:this|that)(?: one)? out|stay(?:ing)? out of (?:this|that)(?: one)?)\b`, 'i');
const NOT_SO = /(?:n['’]t|\bnot|\bnever|\bno|\bif|\bwhether|\bunless)\b[^,;]*$/i;
/** Anyone, not only the speaker: "Casey will step out for this one." */
const SPOKEN_OF = /\b(?:recus\w*|abstain\w*|conflicts? of interest|conflict (?:here|(?:on|with) this)|(?:personal|financial) interest|step(?:s|ped|ping)? (?:out|aside)|(?:leav(?:e|es|ing)|left) the (?:room|call|meeting)|(?:sit|sits|sitting|sat) (?:this|that)(?: one)? out)\b/i;
/** A line of a draft that says someone did. */
const CLAIMS = /\b(?:recus\w*|abstain\w*|conflicts? of interest(?! (?:polic|form|statement|rule))|stepped (?:out|aside)|left (?:the (?:room|call|meeting)|for part of)|did(?: not|n['’]t) (?:vote|take part|participate))\b/i;

export interface Aside {
  /** Empty when the recorder didn't name who spoke. */
  who: string;
  kind: 'conflict' | 'leaves';
  /** Which part it's in. */
  at: number;
}

/** Everyone who says they have a conflict, or that they're leaving, once for each part. */
export function asidesIn(parts: Part[]): Aside[] {
  const found: Aside[] = [];
  parts.forEach((part, at) => {
    for (const l of linesOf([part])) {
      for (const said of l.text.match(/[^.?!]+[.?!]*/g) || []) {
        const m = said.trim().endsWith('?') ? null : CONFLICT.exec(said) || LEAVES.exec(said);
        if (!m || NOT_SO.test(said.slice(0, m.index))) continue;
        const kind = CONFLICT.test(said) ? 'conflict' : 'leaves';
        const same = found.find((f) => f.at === at && f.who === l.who);
        if (!same) found.push({ who: l.who, kind, at });
        else if (kind === 'conflict') same.kind = kind;
      }
    }
  });
  return found;
}

/** What to listen for on a line that says someone stepped aside, or "" when it says no such thing. */
export function asideNote(words: string, there: Part[]): string {
  if (!CLAIMS.test(words.replace(VOTERS, ''))) return '';
  return there.some((p) => SPOKEN_OF.test(p.text)) ? 'who stepped aside, from what, and when' : 'who stepped aside. Nobody says so there';
}

/** Whether a line already says this person stepped aside. */
export const saysAside = (words: string, a: Aside, everyone: string[]): boolean =>
  CLAIMS.test(words) && (!a.who || [...words.matchAll(new RegExp(NAME, 'gu'))].some((m) => samePerson(m[0], a.who, everyone)));

export const asideLine = (a: Aside): string =>
  (a.kind === 'conflict' ? `${a.who || 'A director'} disclosed a possible conflict of interest.` : `${a.who || 'Someone'} left for part of the meeting.`);
export const asideCheck = (a: Aside): string => (a.kind === 'conflict' ? 'what it was about, and whether they left the room or voted' : 'why, and whether they came back');

// ---- Closed sessions

const CLOSED = String.raw`(?:executive|closed)(?:[ -]door)? session`;
const IS_CLOSED = new RegExp(String.raw`\b${CLOSED}\b`, 'i');
const ABOUT_CLOSED = new RegExp(String.raw`\b(?:${CLOSED}|open session|reconvened?|adjourn\w*)\b`, 'i');
const GOES_IN = new RegExp(String.raw`\b(?:go|going|went|gone|mov(?:e|ed|ing)|adjourn(?:ed|ing)?|recess(?:ed|ing)?|enter(?:ed|ing)?|back)(?: now)?(?: in| into| to| for| from)?(?: an?| the| our)? ${CLOSED}\b|\b(?:we['’]re|we are|this is)(?: now)?(?: in)?(?: an?| the| our)? ${CLOSED}\b`, 'i');

export const isClosed = (title: string): boolean => IS_CLOSED.test(title);
/** A line that says no more than that the session was held. */
export const onlyHeld = (words: string): boolean => ABOUT_CLOSED.test(words);
export const HELD = 'The board met in closed session.';

/** The first part in which someone says the board is going into closed session, or null. */
export function closedAt(parts: Part[]): Part | null {
  const says = (said: string) => {
    const m = said.trim().endsWith('?') ? null : GOES_IN.exec(said);
    return Boolean(m) && !NOT_SO.test(said.slice(0, m!.index)) && !/\bnext (?:time|month|week|quarter|meeting)\b/i.test(said);
  };
  return parts.find((p) => linesOf([p]).some((l) => (l.text.match(/[^.?!]+[.?!]*/g) || []).some(says))) || null;
}

// ---- Votes by name

/** "account ... attorney" finds the two in that order, with anything between them in the same sentence. */
const pattern = (phrase: string) => phrase.trim().split(/\s*(?:\.{3}|…)\s*/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')).join('[^.]*(?<![\\p{L}\\d])');

/** Whether a decision is one the community records by name, and doesn't yet. */
export function needsNames(words: string, named: NamedVotes | undefined): boolean {
  if (!named || !named.words.some((w) => new RegExp(`(?<![\\p{L}\\d])${pattern(w)}`, 'iu').test(words))) return false;
  const how = [...words.matchAll(VOTERS)].map((m) => m[1].toLowerCase());
  return !how.includes('voting yes') && !(how.includes('voting no') && /\b(?:failed|defeated|did(?: not|n['’]t) pass)\b/i.test(words));
}

// ---- What the page says about finished text, whoever wrote it

/** Decisions that still need each director's vote by name, and closed sessions that say more than that they were held. */
export function asideProblems(topics: MinutesTopic[], named: NamedVotes | undefined): { votes: string[]; closed: boolean } {
  return {
    votes: topics.flatMap((t) => t.lines).filter((l) => l.kind === 'motion' && needsNames(l.text, named)).map((l) => l.text),
    closed: topics.some((t) => isClosed(t.title) && t.lines.some((l) => l.kind !== 'motion' && !onlyHeld(l.text))),
  };
}
