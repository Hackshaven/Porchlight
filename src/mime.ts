// Reading a whole email without unpacking the files in it (docs/mail.md). A message with photos can be
// 25 MB, and turning all of that back into files each time would take longer than a Worker gets. So this
// finds where each file sits in the message, hands the rest to postal-mime, and unpacks a file only when
// someone wants it.

import PostalMime, { type Email } from 'postal-mime';

/** A file inside a stored message: what it's called, and where it is. */
export interface MailFile {
  name: string;
  type: string;
  /** Shown inside the message, such as a logo in a signature. */
  inline: boolean;
  /** What the message's HTML calls it. */
  cid?: string;
  /** Where it starts in the message, or -1 when it can't be taken out alone. */
  at: number;
  length: number;
  encoding: 'base64' | 'quoted-printable' | '';
}

export interface ReadMail {
  mail: Email;
  files: MailFile[];
}

interface Part {
  at: number;
  length: number;
  encoding: MailFile['encoding'];
  /** Its headers, and the line in them that says how it's packed. */
  head: [from: number, to: number];
  packing: [from: number, to: number] | null;
}

const HEAD_MAX = 65_536;
const DEPTH_MAX = 10;
const PARTS_MAX = 200;
/** The most a message may be without its files, for its words to be read. */
export const WORDS_MAX = 2_000_000;

const unfold = (head: string) => head.replace(/\r?\n[ \t]+/g, ' ');
const header = (head: string, name: string) => new RegExp(`^${name}:[ \\t]*(.*)$`, 'im').exec(head)?.[1].trim() || '';

/** Where a part's headers end and what's in it starts. */
function bodyStart(s: string): { head: number; body: number } {
  const first = /^\r?\n/.exec(s);
  if (first) return { head: 0, body: first[0].length };
  const gap = /\n\r?\n/.exec(s.slice(0, HEAD_MAX));
  return gap ? { head: gap.index + 1, body: gap.index + gap[0].length } : { head: s.length, body: s.length };
}

/** Finds the files in one part, going into the parts inside it. `base` is where the part starts in the message. */
function find(s: string, base: number, depth: number, out: Part[]): void {
  const { head, body } = bodyStart(s);
  const raw = s.slice(0, head);
  const headers = unfold(raw);
  const type = header(headers, 'content-type').toLowerCase();
  const attached = /^attachment\b/i.test(header(headers, 'content-disposition'));
  if (type.startsWith('multipart/') && depth < DEPTH_MAX) {
    const named = /boundary\s*=\s*(?:"([^"]+)"|([^\s;"]+))/i.exec(header(headers, 'content-type'));
    if (!named) return;
    const line = `--${named[1] ?? named[2]}`;
    const inside = s.slice(body);
    const next = (i: number) => (i === 0 && inside.startsWith(line) ? 0 : inside.indexOf(`\n${line}`, Math.max(0, i - 1)) + 1 || -1);
    let from = -1;
    for (let at = next(0); at >= 0; at = next(at + line.length)) {
      const eol = inside.indexOf('\n', at);
      const rest = inside.slice(at + line.length, eol < 0 ? undefined : eol).trimEnd();
      // A longer boundary can start with this one, so the rest of the line has to be empty or the end mark.
      if (rest !== '' && rest !== '--') continue;
      if (from >= 0) {
        const end = inside[at - 2] === '\r' ? at - 2 : at - 1;
        if (end > from) find(inside.slice(from, end), base + body + from, depth + 1, out);
      }
      if (rest === '--' || eol < 0 || out.length >= PARTS_MAX) return;
      from = eol + 1;
    }
    // The end mark is missing, as in a message that was cut short.
    if (from >= 0 && from < inside.length) find(inside.slice(from), base + body + from, depth + 1, out);
    return;
  }
  const words = !attached && (!type || /^text\/(plain|html)\b/.test(type));
  if (words || out.length >= PARTS_MAX) return;
  const packed = /^content-transfer-encoding:[^\n]*\n(?:[ \t][^\n]*\n)*/im.exec(raw);
  const how = header(headers, 'content-transfer-encoding').toLowerCase();
  out.push({
    at: base + body,
    length: s.length - body,
    encoding: how === 'base64' || how === 'quoted-printable' ? how : '',
    head: [base, base + body],
    packing: packed && [base + packed.index, base + packed.index + packed[0].length],
  });
}

function joined(pieces: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(pieces.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of pieces) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** Reads a message's words and headers, and where its files are. Throws when what's left without the files is too much to read. */
export async function readMail(raw: Uint8Array): Promise<ReadMail> {
  // One character for each byte, so a place in the text is a place in the message.
  const parts: Part[] = [];
  find(new TextDecoder('latin1').decode(raw), 0, 0, parts);
  // Each file is swapped for a note only this call knows, so what the message says can't be taken for one.
  const nonce = crypto.randomUUID();
  const pieces: Uint8Array[] = [];
  let at = 0;
  for (const [i, p] of parts.entries()) {
    const [skip, on] = p.packing ?? [p.head[1], p.head[1]];
    pieces.push(raw.subarray(at, skip), raw.subarray(on, p.head[1]), new TextEncoder().encode(`${nonce} ${i}`));
    at = p.at + p.length;
  }
  pieces.push(raw.subarray(at));
  const slim = joined(pieces);
  if (slim.length > WORDS_MAX) throw new Error('The words of this message are too long to read.');
  const mail = await PostalMime.parse(slim, { forceRfc822Attachments: true });
  const files = mail.attachments.map((a, i): MailFile => {
    const note = typeof a.content === 'string' ? a.content : a.content.byteLength < 100 ? new TextDecoder().decode(a.content) : '';
    const which = note.trim().startsWith(`${nonce} `) ? parts[Number(note.trim().slice(nonce.length + 1))] : undefined;
    const type = /^[\w.+-]+\/[\w.+-]+$/.test(a.mimeType || '') ? a.mimeType.toLowerCase() : 'application/octet-stream';
    const cid = a.contentId?.replace(/^<|>$/g, '');
    return {
      name: (a.filename || (type === 'message/rfc822' ? 'forwarded message.eml' : `file ${i + 1}`)).replace(/[\u0000-\u001f\u007f/\\]+/g, ' ').trim().slice(0, 150) || `file ${i + 1}`,
      type,
      inline: a.disposition === 'inline' || Boolean(a.related),
      ...(cid ? { cid } : {}),
      at: which?.at ?? -1,
      length: which?.length ?? 0,
      encoding: which?.encoding ?? '',
    };
  });
  return { mail, files };
}

const text = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes);

/** A file as the message has it, in the shape Cloudflare's email service takes: base64 as it is, anything else as bytes. */
export function packedFile(bytes: Uint8Array, encoding: MailFile['encoding']): string | Uint8Array {
  if (encoding !== 'base64') return unpackFile(bytes, encoding);
  // Nearly every line ends the same way, and taking those out first is much quicker.
  const flat = text(bytes).replaceAll('\r\n', '');
  return /[^A-Za-z0-9+/=]/.test(flat) ? flat.replace(/[^A-Za-z0-9+/=]+/g, '') : flat;
}

/** A file's own bytes. */
export function unpackFile(bytes: Uint8Array, encoding: MailFile['encoding']): Uint8Array<ArrayBuffer> {
  if (encoding === 'base64') {
    const flat = (packedFile(bytes, encoding) as string).replace(/=+/g, '');
    const plain = atob(flat.length % 4 === 1 ? flat.slice(0, -1) : flat);
    const out = new Uint8Array(plain.length);
    for (let i = 0; i < plain.length; i++) out[i] = plain.charCodeAt(i);
    return out;
  }
  if (encoding === 'quoted-printable') {
    const plain = text(bytes).replace(/[ \t]+(?=\r?\n|$)/g, '').replace(/=\r?\n/g, '');
    const out: number[] = [];
    for (let i = 0; i < plain.length; i++) {
      const hex = plain[i] === '=' && /^[\dA-Fa-f]{2}$/.test(plain.slice(i + 1, i + 3)) ? parseInt(plain.slice(i + 1, i + 3), 16) : -1;
      out.push(hex < 0 ? plain.charCodeAt(i) : hex);
      if (hex >= 0) i += 2;
    }
    return new Uint8Array(out);
  }
  return joined([bytes]);
}

const top = (raw: Uint8Array) => bodyStart(text(raw.subarray(0, HEAD_MAX * 4)));

/** What comes after a message's headers. Mail systems add headers on the way, and leave this as it was. */
export const bodyOf = (raw: Uint8Array): Uint8Array => raw.subarray(top(raw).body);

/** Reads a message's headers alone, which is quick whatever comes after them. */
export function readHead(raw: Uint8Array): Promise<Email> {
  const { head } = top(raw);
  return PostalMime.parse(joined([raw.subarray(0, head), new TextEncoder().encode('\r\n')]));
}
