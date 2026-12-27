// The words of the board's mail (docs/mail.md): what a person's mail app wrapped around their answer, the
// lines at the top of an email that say who it's for, and what the site adds to what it passes on.

import { escapeHtml as e } from './markdown.ts';

/** The web addresses in words, without the signs that end a sentence. */
export const WEB = /\bhttps?:\/\/[^\s<>]+[^\s<>.,;:!?)'\]]/g;
/** Plain words as HTML, with their lines, and links on the web addresses in them. */
export const wordsHtml = (text: string): string => e(text).replace(WEB, (url) => `<a href="${url}">${url}</a>`).replace(/\n/g, '<br>\n');

/** One line, for a subject or a name. */
export const oneLine = (text: string, max: number): string => {
  const flat = text.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
};

/** A subject without the Re: and Fwd: that mail apps pile up in front of it. */
export const plainSubject = (subject: string): string => oneLine(subject.replace(/^(?:\s*(?:re|fwd?|aw|sv)\s*(?:\[\d+\])?\s*:)+/i, ''), 200) || 'No subject';

/**
 * The address a word is, or null when it isn't one. An apostrophe or a star can be part of someone's address,
 * as in o'connor@example.org, so the ones a mail app put around it come off only in pairs or after its end.
 */
function addressIn(word: string): string | null {
  let w = word;
  while (/^(['*]).+\1$/.test(w)) w = w.slice(1, -1);
  w = w.replace(/['*.:]+$/, '').toLowerCase();
  return w.length <= 200 && /^(?!['*])[^\s@:\p{C}]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+$/u.test(w) ? w : null;
}

/** Every address in a line, whichever way it's written, each once. */
export function addressesIn(text: string): { good: string[]; bad: string[] } {
  const good = new Set<string>();
  const bad = new Set<string>();
  // "Jane Smith <jane@example.org>", "jane@example.org<mailto:jane@example.org>" and a plain list are all fine.
  for (const word of text.replace(/mailto:/gi, ' ').split(/[\s,;<>()[\]"]+/)) {
    if (!word.includes('@')) continue;
    const email = addressIn(word);
    if (email) good.add(email);
    else bad.add(word.slice(0, 100));
  }
  // "Jane, bo@example.org" names someone it has no address for. Leaving Jane out without a word would be worse than asking.
  const pieces = text.replace(/"[^"]*"/g, ' ').split(/[,;]/).map((p) => p.trim());
  pieces.forEach((p, i) => {
    // "Smith, Jane <jane@example.org>" is one person.
    if (p && !p.includes('@') && !/[^<]+<[^>]*@/.test(pieces[i + 1] ?? '')) bad.add(p.slice(0, 100));
  });
  return { good: [...good], bad: [...bad] };
}

export interface Addressed {
  to: string[];
  cc: string[];
  /** What looked like an address and isn't one. */
  bad: string[];
  /** The message without those lines. */
  text: string;
}

/**
 * Reads "To: jane@example.org" and "Cc: ..." from the first lines of a message. A line with no address in it
 * is part of the message, so "To: whom it may concern" stays where it is.
 */
export function addressed(text: string): Addressed {
  const out: Addressed = { to: [], cc: [], bad: [], text };
  const lines = text.replace(/^\s+/, '').split('\n');
  let used = 0;
  for (; used < lines.length && used < 6; used++) {
    const m = /^\s*\*?(to|cc)\*?\s*:\s*\*?\s*(.+)$/i.exec(lines[used]);
    if (!m || !m[2].includes('@')) break;
    const { good, bad } = addressesIn(m[2]);
    out[m[1].toLowerCase() as 'to' | 'cc'].push(...good);
    out.bad.push(...bad);
  }
  if (used) out.text = lines.slice(used).join('\n').trim();
  out.to = [...new Set(out.to)];
  out.cc = [...new Set(out.cc)].filter((a) => !out.to.includes(a));
  return out;
}

/** The first line of what the site adds under a copy. A mail app quotes it back, and that's how it's found again. */
export const FOOT = 'Board mail ·';

const QUOTED = /^\s*>/;
/** "On Tue, Jan 5, 2027 at 6:30 PM Jane Smith wrote:", which some apps break over two or three lines. */
const WROTE = /^[ \t]*(?:On|Le|El|Am|Il|Em|Op|Den)\b(?=[^\n]*\d)[^\n]{0,300}(?:\n(?!\n)[^\n]{0,200}){0,2}?\b(?:wrote|a écrit|escribió|schrieb|ha scritto|escreveu|schreef|skrev)\b[^\n]{0,40}:[ \t]*$/im;
const DIVIDER = /^\s*(?:-{2,}\s*(?:Original Message|Forwarded message)\s*-{2,}|_{20,})\s*$/im;
const HEADERS = /^[\s*]*From:\s*[^\n]+\n(?:[^\n]*\n){0,3}?[\s*]*(?:Sent|Date|To|Subject)\*?:/im;

/**
 * What someone wrote, without the message their mail app put under it. Someone who answered between the
 * lines of that message keeps it all, since leaving it out would drop their answers.
 */
export function ownWords(text: string): string {
  const flat = text.replace(/\r\n?/g, '\n');
  const starts = [WROTE, DIVIDER, HEADERS].map((what) => what.exec(flat)?.index ?? -1);
  const lines = flat.split('\n');
  const first = lines.findIndex((l) => QUOTED.test(l));
  if (first >= 0) starts.push(lines.slice(0, first).join('\n').length);
  const start = Math.min(...starts.filter((i) => i >= 0), flat.length);
  if (start === flat.length) return flat.trim();
  const after = flat.slice(start).split('\n');
  const quoteAt = after.findIndex((l) => QUOTED.test(l));
  const between = quoteAt >= 0 && after.slice(quoteAt).some((l) => l.trim() && !QUOTED.test(l));
  return between ? withoutFoot(flat) : flat.slice(0, start).trim();
}

/** Takes the site's own lines out of a quoted copy: they're for the person who got it, and nobody else. */
function withoutFoot(text: string): string {
  const out: string[] = [];
  let skipping = false;
  for (const l of text.split('\n')) {
    if (QUOTED.test(l) && l.includes(FOOT)) skipping = true;
    else if (!QUOTED.test(l)) skipping = false;
    if (!skipping) out.push(l);
  }
  return out.join('\n').trim();
}

/**
 * Joins the lines that a mail app broke at about 76 letters, so a paragraph is one line again. Only lines
 * whose next word wouldn't have fit are joined, so a list or an address keeps its lines.
 */
export function unwrapped(text: string): string {
  const lines = text.split('\n');
  if (lines.some((l) => l.length > 80 && !/^\S+$/.test(l))) return text;
  const out: string[] = [];
  let last = '';
  for (const l of lines) {
    const word = /^[^\s>*•-]\S*|^[-*•]\S+/.exec(l)?.[0] ?? '';
    if (out.length && last.length >= 50 && word && last.length + 1 + word.length > 74) out[out.length - 1] += ` ${l}`;
    else out.push(l);
    last = l;
  }
  return out.join('\n');
}

/** The message being answered, under the answer, the way mail apps show it. */
export function quoted(text: string, who: string, day: string): string {
  const max = 10_000;
  const body = text.length > max ? `${text.slice(0, max).trimEnd()}\n[The rest is left out here.]` : text;
  return `On ${day}, ${who} wrote:\n${body.split('\n').map((l) => (l ? `> ${l}` : '>')).join('\n')}`;
}

/** A name for the From line. An address in its place would look like a forgery to mail apps, so it's cut at the @. */
export const personName = (name: string | undefined, email: string): string => oneLine((name || '').replace(/["<>]/g, ''), 60).split('@')[0].trim() || email.split('@')[0];
