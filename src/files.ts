// Photos and PDFs sent with requests: checking them, removing hidden details, storing them.
// A file is judged by its own bytes, never by the name or type the browser sends.
// Stored copies live in a private R2 bucket (binding FILES); nothing here renders HTML.

import type { Database } from './db.ts';
import { imageSize } from './art.ts';
import { base64url } from './requests.ts';

/** The small part of an R2 bucket binding that Porchlight uses. Tests pass a stand-in. */
export interface FileStore {
  /** A stream needs a length known ahead, as a request's body has. */
  put(key: string, value: Uint8Array | ReadableStream, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  /** `size` is the whole file's, even when only a `range` of it is asked for. */
  get(key: string, options?: { range?: { offset: number; length: number } }): Promise<{ body: ReadableStream; size: number } | null>;
  delete(key: string): Promise<unknown>;
}

/** How much one form may carry. Phone photos are usually 2 to 5 MB. */
export const FILE_LIMITS = { perSend: 6, eachBytes: 10_000_000, totalBytes: 30_000_000, perRequest: 30, megapixels: 50 };
/** Most files the whole site takes in a day, unless UPLOAD_DAILY_LIMIT says otherwise. */
export const DEFAULT_DAILY_FILES = 200;
/** What the file input accepts. iPhones turn HEIC photos into JPEG when a page asks for JPEG. */
export const FILE_ACCEPT = 'image/jpeg,image/png,image/webp,application/pdf';

export type FileKind = 'photo' | 'pdf';
type Format = 'jpeg' | 'png' | 'webp' | 'pdf';

const FORMATS: Record<Format, { contentType: string; ext: string; kind: FileKind }> = {
  jpeg: { contentType: 'image/jpeg', ext: 'jpg', kind: 'photo' },
  png: { contentType: 'image/png', ext: 'png', kind: 'photo' },
  webp: { contentType: 'image/webp', ext: 'webp', kind: 'photo' },
  pdf: { contentType: 'application/pdf', ext: 'pdf', kind: 'pdf' },
};

export function extensionFor(contentType: string): string {
  return Object.values(FORMATS).find((f) => f.contentType === contentType)?.ext || 'bin';
}

/** A checked file, ready to store. Photos have their camera details removed already. */
export interface PreparedFile {
  kind: FileKind;
  contentType: string;
  bytes: Uint8Array;
  sha256: string;
  width?: number;
  height?: number;
  takenAt?: string;
  lat?: number;
  lon?: number;
}

export interface FileRow {
  id: string;
  request_id: string;
  event_id: number | null;
  added_by: string;
  kind: FileKind;
  content_type: string;
  bytes: number;
  sha256: string;
  width: number | null;
  height: number | null;
  taken_at: string | null;
  lat: number | null;
  lon: number | null;
  created_at: string;
  removed_at: string | null;
  removed_by: string | null;
  /** 1 when the history entry it came with is visible to the sender. */
  public: number | null;
}

// ---------------------------------------------------------------------------
// Reading bytes

function ascii(b: Uint8Array, at: number, length: number): string {
  if (at < 0 || at + length > b.length) return '';
  return String.fromCharCode(...b.subarray(at, at + length));
}

function latin1(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return s;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** What a file really is, from its first bytes. HEIC is named so the person can be told what to do. */
export function sniff(b: Uint8Array): Format | 'heic' | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b[i] === v)) return 'png';
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return 'webp';
  if (ascii(b, 0, 5) === '%PDF-') return 'pdf';
  if (ascii(b, 4, 4) === 'ftyp' && /^(heic|heix|hevc|heim|heis|hevm|hevs|mif1|msf1|avif)$/.test(ascii(b, 8, 4))) return 'heic';
  return null;
}

// ---------------------------------------------------------------------------
// Camera details (EXIF): read the few that help staff, then drop them all

export interface CameraDetails {
  /** EXIF orientation, 1 to 8. Kept in the stored photo so it isn't shown sideways. */
  orientation: number;
  takenAt?: string;
  lat?: number;
  lon?: number;
}

const TIFF_SIZES: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };

/** Reads orientation, the time taken and the location from EXIF (TIFF) data. Never throws. */
export function readCameraDetails(t: Uint8Array): CameraDetails {
  const out: CameraDetails = { orientation: 1 };
  try {
    if (t.length < 8) return out;
    const le = t[0] === 0x49 && t[1] === 0x49;
    if (!le && !(t[0] === 0x4d && t[1] === 0x4d)) return out;
    const v = new DataView(t.buffer, t.byteOffset, t.byteLength);
    const u16 = (o: number) => v.getUint16(o, le);
    const u32 = (o: number) => v.getUint32(o, le);
    if (u16(2) !== 42) return out;
    type Entry = { type: number; count: number; at: number };
    const entries = (off: number) => {
      const map = new Map<number, Entry>();
      if (off < 8 || off + 2 > t.length) return map;
      const n = u16(off);
      for (let i = 0; i < n && i < 400; i++) {
        const e = off + 2 + i * 12;
        if (e + 12 > t.length) break;
        const type = u16(e + 2);
        const count = u32(e + 4);
        const size = TIFF_SIZES[type];
        if (!size || count > 1_000_000) continue;
        const at = size * count <= 4 ? e + 8 : u32(e + 8);
        if (at + size * count > t.length) continue;
        map.set(u16(e), { type, count, at });
      }
      return map;
    };
    const text = (x: Entry) => ascii(t, x.at, x.count).replace(/\0[\s\S]*$/, '').trim();
    const ifd0 = entries(u32(4));
    const o = ifd0.get(0x0112);
    if (o?.type === 3 && u16(o.at) >= 1 && u16(o.at) <= 8) out.orientation = u16(o.at);
    const exif = ifd0.get(0x8769);
    if (exif?.type === 4) {
      const sub = entries(u32(exif.at));
      const when = sub.get(0x9003) || sub.get(0x9004);
      const m = when?.type === 2 ? /^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d)/.exec(text(when)) : null;
      if (m && m[1] !== '0000') out.takenAt = `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}`;
    }
    const gps = ifd0.get(0x8825);
    if (gps?.type === 4) {
      const g = entries(u32(gps.at));
      const coord = (valueTag: number, refTag: number, negative: string) => {
        const x = g.get(valueTag);
        const r = g.get(refTag);
        if (x?.type !== 5 || x.count < 3 || r?.type !== 2) return undefined;
        const part = (k: number) => {
          const d = u32(x.at + k * 8 + 4);
          return d ? u32(x.at + k * 8) / d : NaN;
        };
        const deg = part(0) + part(1) / 60 + part(2) / 3600;
        if (!Number.isFinite(deg)) return undefined;
        return text(r).toUpperCase() === negative ? -deg : deg;
      };
      const lat = coord(2, 1, 'S');
      const lon = coord(4, 3, 'W');
      if (lat !== undefined && lon !== undefined && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && (lat !== 0 || lon !== 0)) {
        out.lat = Math.round(lat * 1e5) / 1e5;
        out.lon = Math.round(lon * 1e5) / 1e5;
      }
    }
  } catch {
    // Damaged camera details: keep whatever was read.
  }
  return out;
}

/** An EXIF block that holds only the orientation, so a phone photo isn't shown sideways. */
function orientationSegment(orientation: number): Uint8Array {
  const tiff = [0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0];
  const body = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  const length = body.length + 2;
  return new Uint8Array([0xff, 0xe1, length >> 8, length & 0xff, ...body]);
}

/**
 * A JPEG with every hidden-details block removed (EXIF, XMP, IPTC, comments, extra
 * pictures after the main one). Keeps what decoding needs, the color profile and the
 * orientation. Returns null when the file isn't a whole JPEG.
 */
export function cleanJpeg(b: Uint8Array): { bytes: Uint8Array; details: CameraDetails } | null {
  let details: CameraDetails = { orientation: 1 };
  const kept: Array<{ marker: number; bytes: Uint8Array }> = [];
  let i = 2;
  let ended = false;
  while (i + 2 <= b.length) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1];
    if (marker === 0xff) {
      i += 1;
      continue;
    }
    if (marker === 0xd9) {
      ended = true;
      break;
    }
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      i += 2;
      continue;
    }
    if (i + 4 > b.length) return null;
    const length = (b[i + 2] << 8) | b[i + 3];
    const end = i + 2 + length;
    if (length < 2 || end > b.length) return null;
    const data = i + 4;
    const decoding = (marker >= 0xc0 && marker <= 0xcf) || marker === 0xdb || marker === 0xdc || marker === 0xdd || marker === 0xda;
    if (marker === 0xe1 && ascii(b, data, 6) === 'Exif\0\0') details = readCameraDetails(b.subarray(data + 6, end));
    if (decoding || (marker === 0xe0 && ascii(b, data, 5) === 'JFIF\0') || (marker === 0xe2 && ascii(b, data, 12) === 'ICC_PROFILE\0') || (marker === 0xee && ascii(b, data, 5) === 'Adobe')) {
      kept.push({ marker, bytes: b.subarray(i, end) });
    }
    i = end;
    if (marker === 0xda) {
      // The compressed picture runs until the next marker that isn't a restart or a stuffed byte.
      let j = i;
      while (j + 1 < b.length && !(b[j] === 0xff && b[j + 1] !== 0x00 && b[j + 1] !== 0xff && !(b[j + 1] >= 0xd0 && b[j + 1] <= 0xd7))) j++;
      kept.push({ marker: 0, bytes: b.subarray(i, j) });
      i = j;
    }
  }
  if (!ended) return null;
  const parts: Uint8Array[] = [b.subarray(0, 2)];
  const jfif = kept[0]?.marker === 0xe0 ? kept.shift()! : null;
  if (jfif) parts.push(jfif.bytes);
  if (details.orientation !== 1) parts.push(orientationSegment(details.orientation));
  for (const k of kept) parts.push(k.bytes);
  parts.push(new Uint8Array([0xff, 0xd9]));
  return { bytes: concat(parts), details };
}

// PNG pieces a picture needs. Text, time and EXIF chunks are dropped.
const PNG_KEEP = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'cICP', 'sBIT', 'pHYs', 'bKGD', 'acTL', 'fcTL', 'fdAT']);

export function cleanPng(b: Uint8Array): Uint8Array | null {
  const parts: Uint8Array[] = [b.subarray(0, 8)];
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let i = 8;
  while (i + 12 <= b.length) {
    const length = v.getUint32(i);
    const type = ascii(b, i + 4, 4);
    const end = i + 12 + length;
    if (end > b.length) return null;
    if (PNG_KEEP.has(type)) parts.push(b.subarray(i, end));
    i = end;
    if (type === 'IEND') return concat(parts);
  }
  return null;
}

/** A WebP without its EXIF and XMP chunks. Reads the EXIF first for the location and time. */
export function cleanWebp(b: Uint8Array): { bytes: Uint8Array; details: CameraDetails } | null {
  let details: CameraDetails = { orientation: 1 };
  const chunks: Uint8Array[] = [];
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let i = 12;
  while (i + 8 <= b.length) {
    const type = ascii(b, i, 4);
    const length = v.getUint32(i + 4, true);
    if (i + 8 + length > b.length) return null;
    if (type === 'EXIF') {
      const data = b.subarray(i + 8, i + 8 + length);
      details = readCameraDetails(ascii(data, 0, 6) === 'Exif\0\0' ? data.subarray(6) : data);
    } else if (type !== 'XMP ') {
      const chunk = new Uint8Array(8 + length + (length & 1));
      chunk.set(b.subarray(i, i + 8 + length));
      if (type === 'VP8X') chunk[8] &= ~0x0c; // no EXIF, no XMP
      chunks.push(chunk);
    }
    i += 8 + length + (length & 1);
  }
  if (!chunks.length) return null;
  const header = new Uint8Array(12);
  header.set([0x52, 0x49, 0x46, 0x46], 0);
  new DataView(header.buffer).setUint32(4, 4 + chunks.reduce((n, c) => n + c.length, 0), true);
  header.set([0x57, 0x45, 0x42, 0x50], 8);
  return { bytes: concat([header, ...chunks]), details: { ...details, orientation: 1 } };
}

// ---------------------------------------------------------------------------
// PDFs: refuse the kinds that can run code or carry other files

// PDF names that run scripts, start programs or carry other files.
const ACTIVE = new Set(['JavaScript', 'JS', 'Launch', 'EmbeddedFile', 'EmbeddedFiles', 'RichMedia', 'XFA', 'GoToE', 'ImportData']);

const NAME = /\/([^\s\0/[\]()<>{}%]+)/g;
const plainName = (name: string) => (name.includes('#') ? name.replace(/#([0-9a-fA-F]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16))) : name);
const plainNames = (text: string) => text.replace(NAME, (_, name: string) => `/${plainName(name)}`);

function activeNames(text: string, found: Set<string>): void {
  for (const m of text.matchAll(NAME)) {
    const name = plainName(m[1]);
    if (ACTIVE.has(name)) found.add(name);
  }
}

/**
 * Whether text has the start of an object in it ("7 0 obj"). A PDF's index can point to any place in the file,
 * words and pictures included. A comment can come between the numbers and "obj", so a new line counts too.
 */
function holdsObject(text: string): boolean {
  for (const m of text.matchAll(/obj(?![A-Za-z])/g)) {
    let at = m.index;
    let line = false;
    for (; at && /[\s\0]/.test(text[at - 1]); at--) if (/[\r\n]/.test(text[at - 1])) line = true;
    if (line || !at || /\d/.test(text[at - 1])) return true;
  }
  return false;
}
/** An object stream keeps other objects, packed. Only that kind says where its First object is. */
const OBJECT_STREAM = /\/(?:ObjStm|First)\b/;

/** Just past the ")" that ends the words starting at `from`, or -1. */
function endOfWords(text: string, from: number): number {
  const mark = /[()\\]/g;
  mark.lastIndex = from;
  let depth = 0;
  for (let m = mark.exec(text); m; m = mark.exec(text)) {
    if (m[0] === '\\') mark.lastIndex = m.index + 2;
    else if (m[0] === '(') depth++;
    else if (--depth === 0) return m.index + 1;
  }
  return -1;
}

/**
 * The next stream after `pos`: where its dictionary starts and ends, and where its data starts. Words and
 * comments are stepped over, so nothing in them is taken for a dictionary. 'end' when there are no more, and
 * 'unclear' when the file isn't put together the way PDFs are, because then another program may read it differently.
 */
function nextStream(text: string, pos: number): { dict: number; close: number; data: number } | 'end' | 'unclear' {
  const mark = /[(%)]|<<|>>|[<>]|(?<![^\s\0>\])])stream(?:[ \t]*(?:\r\n|\n|\r))?/g;
  mark.lastIndex = pos;
  let depth = 0;
  let dict = -1;
  let close = -1;
  for (let m = mark.exec(text); m; m = mark.exec(text)) {
    const at = m.index;
    if (m[0] === '<<') {
      if (depth++ === 0) dict = at;
    } else if (m[0] === '>>') {
      if (--depth < 0) return 'unclear';
      if (depth === 0) close = at + 2;
    } else if (m[0] === '(' || m[0] === '%') {
      const line = m[0] === '%' ? text.slice(at).search(/[\r\n]/) : 0;
      const end = m[0] === '(' ? endOfWords(text, at) : line < 0 ? text.length : at + line;
      if (end < 0) return 'unclear';
      const words = text.slice(at, end);
      if (holdsObject(words) && OBJECT_STREAM.test(plainNames(words))) return 'unclear';
      mark.lastIndex = end;
    } else if (m[0] === '<') {
      const hex = /<[\da-fA-F\s\0]*>/y;
      hex.lastIndex = at;
      if (!hex.test(text)) return 'unclear';
      mark.lastIndex = hex.lastIndex;
    } else if (m[0].startsWith('stream')) {
      if (depth || close < 0 || /[^\s\0]/.test(text.slice(close, at).replace(/%[^\r\n]*/g, ''))) return 'unclear';
      return { dict, close, data: at + m[0].length };
    } else return 'unclear';
  }
  return depth ? 'unclear' : 'end';
}

/**
 * How an object stream is packed, from its dictionary. `length` is -1 when the dictionary doesn't give it.
 * One with anything out of the ordinary in it counts as packed some other way.
 */
function objectStream(dict: string): { packing: 'none' | 'deflate' | 'other'; length: number } {
  const other = { packing: 'other', length: -1 } as const;
  const entry = /\s*\/(Type|N|First|Length|DL|Extends|Filter|DecodeParms)\s*(\/\w+|\[\s*\/\w+\s*\]|\d+\s+\d+\s+R\b|\d+|null\b|<<[^<>]*>>|\[\s*(?:null|<<[^<>]*>>)\s*\])/y;
  const inside = dict.slice(2, -2);
  const has = new Map<string, string>();
  let at = 0;
  for (let m = entry.exec(inside); m; m = entry.exec(inside)) {
    if (has.has(m[1])) return other;
    has.set(m[1], m[2]);
    at = entry.lastIndex;
  }
  if (inside.slice(at).trim()) return other;
  const length = /^\d+$/.test(has.get('Length') || '') ? Number(has.get('Length')) : -1;
  const filter = has.get('Filter');
  if (!filter) return { packing: 'none', length };
  // Settings that leave the data as it is: a predictor, when there is one, has to be 1.
  const plain = /^\[?\s*(?:null|<<(?:\s*\/(?:Predictor\s+1|(?:Colors|BitsPerComponent|Columns|EarlyChange)\s+\d+)(?!\d))*\s*>>)\s*\]?$/;
  const deflate = /^\[?\s*\/(?:FlateDecode|Fl)\s*\]?$/.test(filter) && plain.test(has.get('DecodeParms') || 'null');
  return deflate ? { packing: 'deflate', length } : other;
}

/** Unpacked bytes, or null when they are damaged, cut short or over `max`. */
async function inflate(data: Uint8Array, max: number): Promise<Uint8Array | null> {
  const parts: Uint8Array[] = [];
  let total = 0;
  try {
    const reader = new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return concat(parts);
      total += value.length;
      if (total > max) {
        await reader.cancel().catch(() => {});
        return null;
      }
      parts.push(value);
    }
  } catch {
    return null;
  }
}

export const PDF_PROBLEMS = {
  encrypted: "is password-protected, so it can't be checked. Please send a copy without a password.",
  unreadable: "is saved in a way this site can't check. Print it to a new PDF and send that instead.",
  active: "has scripts, attached files or other active parts, which this site doesn't accept. Print it to a new PDF and send that instead.",
} as const;

/**
 * Why a PDF can't be accepted, or null. Looks at everything outside the streams, and inside object
 * streams, for names that run code or carry files. What a page draws and what a picture holds can say
 * anything, so there only a whole object counts. Refuses object streams it can't open and files whose
 * parts it can't tell apart.
 * PDFs are only ever offered as downloads, never shown in the page.
 */
export async function pdfProblem(b: Uint8Array): Promise<keyof typeof PDF_PROBLEMS | null> {
  const text = latin1(b);
  const outside: string[] = [];
  const found = new Set<string>();
  let inflated = 0;
  let unreadable = false;
  let pos = 0;
  for (;;) {
    const stream = nextStream(text, pos);
    const close = typeof stream === 'string' ? -1 : text.indexOf('endstream', stream.data);
    if (typeof stream === 'string' || close < 0) {
      outside.push(text.slice(pos));
      if (stream !== 'end') unreadable = true;
      break;
    }
    outside.push(text.slice(pos, stream.data));
    const from = stream.data;
    const dict = plainNames(text.slice(stream.dict, stream.close));
    const packed = OBJECT_STREAM.test(dict) ? objectStream(dict) : null;
    let end = close;
    if (packed?.packing === 'deflate') {
      // The length it gives, when that is right. Otherwise up to "endstream", less the line end before it.
      const given = from + packed.length;
      const right = packed.length > 0 && /^\s*endstream/.test(text.slice(given, given + 20));
      if (right) end = text.indexOf('endstream', given);
      const tries = right ? [given] : [...new Set([text.slice(close - 2, close) === '\r\n' ? close - 2 : close - 1, close])];
      let out: Uint8Array | null = null;
      for (const to of tries) out ??= inflated < 50_000_000 ? await inflate(b.subarray(from, to), 20_000_000) : null;
      inflated += out?.length ?? 0;
      if (out) activeNames(latin1(out), found);
      else unreadable = true;
    } else if (packed?.packing === 'none') activeNames(text.slice(from, close), found);
    else if (packed) unreadable = true;
    else {
      const data = text.slice(from, close);
      if (holdsObject(data)) {
        activeNames(data, found);
        if (OBJECT_STREAM.test(plainNames(data))) unreadable = true;
      }
    }
    pos = end + 'endstream'.length;
  }
  const dictionaries = outside.join('\n');
  if (/\/Encrypt\b/.test(plainNames(dictionaries))) return 'encrypted';
  activeNames(dictionaries, found);
  return found.size ? 'active' : unreadable ? 'unreadable' : null;
}

// ---------------------------------------------------------------------------
// Checking what a form brought

/** The files a form brought: browsers send an empty part when none were chosen. */
export function chosenFiles(form: FormData, field = 'files'): File[] {
  return form.getAll(field).filter((v): v is File => typeof v === 'object' && v !== null && 'arrayBuffer' in v && (v as File).size > 0);
}

function label(f: File, n: number): string {
  const name = (f.name || '').replace(/[\u0000-\u001f]/g, '').slice(0, 60);
  return name ? `"${name}"` : `File ${n}`;
}

/** Checks each file and prepares the copies to store. Problems are worded for the person. */
export async function prepareFiles(files: File[]): Promise<{ files: PreparedFile[]; problems: string[] }> {
  const problems: string[] = [];
  const out: PreparedFile[] = [];
  if (files.length > FILE_LIMITS.perSend) problems.push(`Send up to ${FILE_LIMITS.perSend} files at a time.`);
  const total = files.reduce((n, f) => n + f.size, 0);
  if (total > FILE_LIMITS.totalBytes) problems.push(`The files add up to more than ${FILE_LIMITS.totalBytes / 1_000_000} MB. Send fewer or smaller ones.`);
  if (problems.length) return { files: [], problems };
  for (const [index, f] of files.entries()) {
    const name = label(f, index + 1);
    if (f.size > FILE_LIMITS.eachBytes) {
      problems.push(`${name} is over ${FILE_LIMITS.eachBytes / 1_000_000} MB.`);
      continue;
    }
    const bytes = new Uint8Array(await f.arrayBuffer());
    const format = sniff(bytes);
    if (format === 'heic') {
      problems.push(`${name} is an iPhone HEIC photo. Choose it from your photo library instead of Files, or send a screenshot of it.`);
      continue;
    }
    if (!format) {
      problems.push(`${name} isn't a photo (JPEG, PNG or WebP) or a PDF.`);
      continue;
    }
    const type = FORMATS[format];
    if (type.kind === 'pdf') {
      const problem = await pdfProblem(bytes);
      if (problem) problems.push(`${name} ${PDF_PROBLEMS[problem]}`);
      else out.push({ kind: 'pdf', contentType: type.contentType, bytes, sha256: await sha256(bytes) });
      continue;
    }
    const size = imageSize(bytes, `x.${type.ext}`);
    const cleaned = format === 'jpeg' ? cleanJpeg(bytes) : format === 'webp' ? cleanWebp(bytes) : cleanPng(bytes);
    const clean = cleaned instanceof Uint8Array ? { bytes: cleaned, details: { orientation: 1 } as CameraDetails } : cleaned;
    if (!size || !clean) {
      problems.push(`${name} couldn't be read as a photo. It may be damaged.`);
      continue;
    }
    if (size.width * size.height > FILE_LIMITS.megapixels * 1_000_000) {
      problems.push(`${name} is larger than ${FILE_LIMITS.megapixels} megapixels.`);
      continue;
    }
    // Orientations 5 to 8 turn the picture on its side, so it shows taller than it's stored.
    const turned = clean.details.orientation >= 5;
    out.push({
      kind: 'photo',
      contentType: type.contentType,
      bytes: clean.bytes,
      sha256: await sha256(clean.bytes),
      width: turned ? size.height : size.width,
      height: turned ? size.width : size.height,
      takenAt: clean.details.takenAt,
      lat: clean.details.lat,
      lon: clean.details.lon,
    });
  }
  return { files: problems.length ? [] : out, problems };
}

// ---------------------------------------------------------------------------
// Storing and finding files

export function fileKey(requestId: string, fileId: string): string {
  return `requests/${requestId}/${fileId}`;
}

export const FILE_ID = /^f_[A-Za-z0-9_-]{16}$/;

function stamp(now: Date): string {
  return now.toISOString().slice(0, 19) + 'Z';
}

/** Files taken in today (UTC), counting removed ones, for the site's daily limit. */
export async function filesToday(db: Database, now = new Date()): Promise<number> {
  const row = await db.prepare('SELECT COUNT(*) AS n FROM request_files WHERE created_at >= ?').bind(`${now.toISOString().slice(0, 10)}T00:00:00Z`).first<{ n: number }>();
  return row?.n ?? 0;
}

export async function fileCount(db: Database, requestId: string): Promise<number> {
  const row = await db.prepare('SELECT COUNT(*) AS n FROM request_files WHERE request_id = ? AND removed_at IS NULL').bind(requestId).first<{ n: number }>();
  return row?.n ?? 0;
}

/** Why these files can't be taken now, or null: the site's daily limit and each request's limit. */
export async function roomFor(db: Database, requestId: string | null, count: number, dailyLimit: number, now = new Date()): Promise<string | null> {
  if ((await filesToday(db, now)) + count > dailyLimit) return 'The site has taken in its limit of files for today. Send it without files for now, and add them tomorrow from your private link.';
  if (requestId && (await fileCount(db, requestId)) + count > FILE_LIMITS.perRequest) return `A request can hold up to ${FILE_LIMITS.perRequest} files.`;
  return null;
}

/** Stores the files and records them. If any copy can't be stored, none are recorded. */
export async function saveFiles(db: Database, store: FileStore, requestId: string, eventId: number | null, addedBy: string, files: PreparedFile[], now = new Date()): Promise<void> {
  const at = stamp(now);
  const stored: string[] = [];
  try {
    const rows = [];
    for (const f of files) {
      const id = `f_${base64url(crypto.getRandomValues(new Uint8Array(12)))}`;
      await store.put(fileKey(requestId, id), f.bytes, { httpMetadata: { contentType: f.contentType } });
      stored.push(id);
      rows.push(
        db
          .prepare(
            `INSERT INTO request_files (id, request_id, event_id, added_by, kind, content_type, bytes, sha256, width, height, taken_at, lat, lon, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(id, requestId, eventId, addedBy, f.kind, f.contentType, f.bytes.length, f.sha256, f.width ?? null, f.height ?? null, f.takenAt ?? null, f.lat ?? null, f.lon ?? null, at),
      );
    }
    if (rows.length) await db.batch(rows);
  } catch (err) {
    await Promise.all(stored.map((id) => store.delete(fileKey(requestId, id)).catch(() => {})));
    throw err;
  }
}

export async function filesFor(db: Database, requestId: string): Promise<FileRow[]> {
  const sql = `SELECT f.*, e.public AS public FROM request_files f LEFT JOIN request_events e ON e.id = f.event_id
    WHERE f.request_id = ? ORDER BY f.created_at, f.rowid`;
  return (await db.prepare(sql).bind(requestId).all<FileRow>()).results;
}

/** One file of one request, if it exists and hasn't been removed. With `sharedOnly`, files of a request kept to the board aren't there. */
export async function findFile(db: Database, requestId: string, fileId: string, sharedOnly = false): Promise<FileRow | null> {
  if (!FILE_ID.test(fileId)) return null;
  const row = await db
    .prepare('SELECT f.*, e.public AS public FROM request_files f LEFT JOIN request_events e ON e.id = f.event_id WHERE f.id = ? AND f.request_id = ? AND f.removed_at IS NULL' + (sharedOnly ? ' AND EXISTS (SELECT 1 FROM requests r WHERE r.id = f.request_id AND r.board_only IS NULL)' : ''))
    .bind(fileId, requestId)
    .first<FileRow>();
  return row ?? null;
}

/**
 * Staff remove a file: the stored copy is deleted, and the desk shows who removed it and when. The
 * copy goes first: if either step fails the file stays listed, and removing it again finishes the job.
 */
export async function removeFile(db: Database, store: FileStore, requestId: string, fileId: string, actor: string, now = new Date(), sharedOnly = false): Promise<string | null> {
  const row = await findFile(db, requestId, fileId, sharedOnly);
  if (!row) return 'That file was already removed.';
  await store.delete(fileKey(requestId, fileId));
  const at = stamp(now);
  await db.batch([
    db.prepare('UPDATE request_files SET removed_at = ?, removed_by = ? WHERE id = ?').bind(at, actor, fileId),
    db.prepare('INSERT INTO audit_log (at, actor, action, target) VALUES (?, ?, ?, ?)').bind(at, actor, 'file:remove', `${requestId}/${fileId}`),
  ]);
  return null;
}
