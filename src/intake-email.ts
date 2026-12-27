// Email forwarded to someone's private address (docs/minutes.md). Cloudflare Email Routing hands
// each message to the Worker, which keeps its words in that person's inbox. Nothing here answers,
// forwards or follows a message, and logs say only how many came and how big they were.

import PostalMime, { type Email } from 'postal-mime';
import type { Database } from './db.ts';
import { today } from './clocks.ts';
import { addItems, addressUsed, ownerOf, tokenIn, type NewItem } from './intake.ts';
import { readTranscript } from './transcript.ts';

/** What Cloudflare passes for each message. */
export interface InboundMessage {
  /** Who the sender's mail system says it's from. Empty for a message about mail that couldn't be delivered. */
  readonly from?: string;
  readonly to: string;
  readonly raw: ReadableStream<Uint8Array>;
  readonly rawSize: number;
  setReject(reason: string): void;
}

/** Email with photos can be big, and only its words are kept. */
export const EMAIL_MAX = 5_000_000;
/** The most text files taken from one message. */
const FILES_MAX = 5;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', hellip: '…', bull: '•', middot: '·', euro: '€', trade: '™', minus: '−', sbquo: '‚', bdquo: '„', lsaquo: '‹', rsaquo: '›', dagger: '†', permil: '‰', larr: '←', uarr: '↑', rarr: '→', darr: '↓', ne: '≠', le: '≤', ge: '≥', ensp: '\u2002', emsp: '\u2003', thinsp: '\u2009', zwnj: '\u200c', zwj: '\u200d' };

/** The letters from Latin-1 that have a name, from the one with number 160. */
const LETTERS = new Map(
  'nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml'
    .split(' ')
    .map((name, i) => [name, String.fromCharCode(160 + i)]),
);

/** HTML's own way of writing letters and signs, such as &amp; and &#39;, as the letters themselves. */
export const decoded = (html: string): string =>
  html.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w{2,8}));/gi, (all, dec?: string, hex?: string, name?: string) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? LETTERS.get(name) ?? all;
    const code = dec ? Number(dec) : parseInt(hex!, 16);
    return code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : '';
  });

/** Parts of an email whose words aren't part of the message. */
const HIDDEN: Record<string, RegExp> = { style: /<\/style\s*>/gi, script: /<\/script\s*>/gi, head: /<\/head\s*>/gi, title: /<\/title\s*>/gi };
const NEW_LINE = new Set(['br', 'p', 'div', 'tr', 'table', 'ul', 'ol', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote']);

/**
 * An email's HTML as plain text, for the ones that come with no text of their own. It goes through the
 * message once, from start to end, so an odd or damaged one takes no longer than a tidy one.
 */
export function htmlText(html: string): string {
  const out: string[] = [];
  const ends = new Map<RegExp, { at: number; after: number } | null>();
  // Where the next match starts and ends. Each kind is looked for from where the last search stopped.
  const next = (what: RegExp, from: number) => {
    const last = ends.get(what);
    if (last === null || (last && last.at >= from)) return last;
    what.lastIndex = from;
    const m = what.exec(html);
    const found = m && { at: m.index, after: m.index + m[0].length };
    ends.set(what, found);
    return found;
  };
  const tag = /<(?:!--|(\/?)([a-z][a-z0-9]*)|[/!?])/gi;
  const closing = />/g;
  const commentEnd = /-->/g;
  const words = (from: number, to: number) => out.push(html.slice(from, to).replace(/\s+/g, ' '));
  let at = 0;
  for (;;) {
    tag.lastIndex = at;
    const m = tag.exec(html);
    const end = m && next(closing, m.index);
    if (!m || !end) break;
    words(at, m.index);
    const name = m[1] === undefined ? '' : m[2].toLowerCase();
    const hidden = m[0] === '<!--' ? commentEnd : m[1] === '' && Object.hasOwn(HIDDEN, name) ? HIDDEN[name] : null;
    at = (hidden && next(hidden, m.index + m[0].length)?.after) || end.after;
    if (name === 'li' && !m[1]) out.push('\n- ');
    else if ((name === 'td' || name === 'th') && m[1]) out.push(' ');
    else if (NEW_LINE.has(name)) out.push('\n');
  }
  words(at, html.length);
  return decoded(out.join(''))
    .replace(/\u00a0/g, ' ')
    .split('\n')
    .map((l) => l.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const domainOf = (address: string) => address.slice(address.lastIndexOf('@') + 1).toLowerCase();

/**
 * Whether Cloudflare confirmed the sender's domain. Only the first Authentication-Results header
 * counts, and only from Cloudflare: a sender can write any others.
 */
export function senderConfirmed(mail: Pick<Email, 'headers' | 'from'>): boolean {
  const result = (mail.headers.find((h) => h.key === 'authentication-results')?.value || '').replace(/\([^)]*\)/g, ' ');
  if (!/^\s*mx\.cloudflare\.net\s*;/i.test(result)) return false;
  if (/\bdmarc=pass\b/i.test(result)) return true;
  const domain = domainOf(mail.from?.address || '');
  return Boolean(domain) && result.split(';').some((part) => {
    const signed = /\bdkim=pass\b/i.test(part) ? /\bheader\.[di]=@?([\w.-]+)/i.exec(part)?.[1].toLowerCase() : '';
    return Boolean(signed) && (domain === signed || domain.endsWith(`.${signed}`));
  });
}

/** The day in a date's text, as the clock in `timeZone` had it when the text gives an offset. */
const dayOf = (text: string | undefined, timeZone = 'UTC'): string | null => {
  const at = Date.parse((text || '').replace(/\bat\b/i, ' ').replace(/\s+/g, ' '));
  return Number.isNaN(at) ? null : today(timeZone, new Date(at));
};

/** Who wrote a forwarded message and when, from the lines mail apps put above it. */
export function forwardedFrom(text: string): { sender: string; sentOn: string | null } | null {
  const lines = text.split('\n').map((l) => l.replace(/^[>\s*]+/, '').replace(/\*/g, '').trim());
  const at = lines.findIndex((l) => /^From:\s*\S/i.test(l));
  // "From:" on its own could be anything. Mail apps put the date or the subject right after it.
  const block = at < 0 ? [] : lines.slice(at, at + 6);
  if (!block.some((l) => /^(?:Date|Sent|Subject):/i.test(l))) return null;
  const date = block.map((l) => /^(?:Date|Sent):\s*(.+)$/i.exec(l)?.[1]).find(Boolean);
  return { sender: block[0].replace(/^From:\s*/i, '').replace(/\s*\[mailto:[^\]]*\]/i, ''), sentOn: dayOf(date) };
}

const isTextFile = (name: string, type: string) => /\.(txt|md|srt|vtt)$/i.test(name) || (/^text\/(plain|markdown|vtt)$/i.test(type) && !/\.\w{1,5}$/.test(name));

/** A message as inbox items: its own words, then each text file that came with it, such as a transcript. */
export function itemsFrom(mail: Email, timeZone = 'UTC'): NewItem[] {
  const trusted = senderConfirmed(mail);
  const body = (mail.text?.trim() ? mail.text : htmlText(mail.html || '')).replace(/\r\n?/g, '\n').trim();
  const subject = (mail.subject || '').replace(/^(?:\s*(?:fwd?|fw)\s*:)+\s*/i, '').trim();
  const inner = forwardedFrom(body);
  const own = mail.from?.address ? (mail.from.name ? `${mail.from.name} <${mail.from.address}>` : mail.from.address) : null;
  const from = { sender: inner?.sender || own, forwarder: inner?.sender ? mail.from?.address || null : null, sentOn: inner?.sentOn || dayOf(mail.date, timeZone), via: 'email' as const, trusted };
  const files: NewItem[] = [];
  const left: string[] = [];
  for (const [i, a] of mail.attachments.entries()) {
    const name = a.filename || `file ${i + 1}`;
    const text = files.length < FILES_MAX && isTextFile(name, a.mimeType) ? (typeof a.content === 'string' ? a.content : new TextDecoder().decode(a.content)).trim() : '';
    if (!text) {
      // Pictures inside the message, such as a logo in a signature, aren't worth a mention.
      if (a.disposition !== 'inline') left.push(name);
      continue;
    }
    const title = name.replace(/\.\w+$/, '');
    files.push({ ...from, kind: readTranscript(text) ? 'recording' : 'notes', title: files.length || !subject ? title : `${subject}: ${title}`, text });
  }
  const main: NewItem = { ...from, kind: readTranscript(body) ? 'recording' : 'email', title: subject, text: body, attachments: left };
  if (body || !files.length) return [main, ...files];
  // With no words of its own there's nothing to file, so its first text file says what wasn't kept.
  return [{ ...files[0], attachments: left }, ...files.slice(1)];
}

/** Takes in one message, or turns it away with a reason its sender's mail system passes on. */
export async function receiveEmail(message: InboundMessage, db: Database | undefined, staff: string[], log: (data: Record<string, unknown>) => void, timeZone = 'UTC', now = new Date()): Promise<void> {
  const refuse = (step: string, reason: string) => {
    log({ event: 'intake', step, bytes: message.rawSize });
    message.setReject(reason);
  };
  const token = tokenIn(message.to);
  const owner = db && token ? await ownerOf(db, token) : null;
  // Someone who has left the staff can't open their inbox any more, so it stops filling.
  if (!db || !token || !owner || !staff.includes(owner)) return refuse('unknown', "This address doesn't take mail.");
  if (message.rawSize > EMAIL_MAX) return refuse('too-big', `This message is over ${EMAIL_MAX / 1_000_000} MB. Send it without its photos or large files.`);
  const items = itemsFrom(await PostalMime.parse(message.raw), timeZone);
  if (!(await addItems(db, owner, items, now))) return refuse('full', 'This inbox is full. File or delete some of what is in it, then send this again.');
  await addressUsed(db, token, now);
  log({ event: 'intake', step: 'kept', items: items.length, bytes: message.rawSize });
}
