import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { handle, type Env } from '../src/index.ts';
import { cleanJpeg, cleanPng, cleanWebp, findFile, pdfProblem, prepareFiles, readCameraDetails, removeFile, sniff, type FileStore } from '../src/files.ts';
import { answerQuestion, questionFiles, tidyName } from '../src/question-files.ts';
import { decideQuestions, listQuestions, markAsked } from '../src/reports.ts';
import type { DeskUser } from '../src/access.ts';
import type { Pack } from '../src/types.ts';
import { testDatabase } from './helpers/d1.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const origin = 'http://localhost:8787';
const enc = (s: string) => [...s].map((c) => c.charCodeAt(0));
const text = (b: Uint8Array) => String.fromCharCode(...b);

/** EXIF (little-endian TIFF) with orientation 6, a time taken and a location. */
function exif(): Uint8Array {
  const b = new Uint8Array(190);
  const v = new DataView(b.buffer);
  const entry = (at: number, tag: number, type: number, count: number, value: number) => {
    v.setUint16(at, tag, true);
    v.setUint16(at + 2, type, true);
    v.setUint32(at + 4, count, true);
    v.setUint32(at + 8, value, true);
  };
  b.set([0x49, 0x49]);
  v.setUint16(2, 42, true);
  v.setUint32(4, 8, true);
  v.setUint16(8, 3, true);
  entry(10, 0x0112, 3, 1, 6);
  entry(22, 0x8769, 4, 1, 50);
  entry(34, 0x8825, 4, 1, 88);
  v.setUint16(50, 1, true);
  entry(52, 0x9003, 2, 20, 68);
  b.set(enc('2026:12:03 14:05:09\0'), 68);
  v.setUint16(88, 4, true);
  entry(90, 1, 2, 2, 'N'.charCodeAt(0));
  entry(102, 2, 5, 3, 142);
  entry(114, 3, 2, 2, 'W'.charCodeAt(0));
  entry(126, 4, 5, 3, 166);
  const rationals = (at: number, values: number[][]) => values.forEach(([n, d], i) => (v.setUint32(at + i * 8, n, true), v.setUint32(at + i * 8 + 4, d, true)));
  rationals(142, [[40, 1], [0, 1], [3600, 100]]);
  rationals(166, [[105, 1], [6, 1], [0, 1]]);
  return b;
}

const segment = (marker: number, data: number[]) => [0xff, marker, (data.length + 2) >> 8, (data.length + 2) & 0xff, ...data];

/** A phone-style JPEG: camera details, a comment, IPTC, a second picture after the end. */
function phoneJpeg(): Uint8Array {
  return new Uint8Array([
    0xff, 0xd8,
    ...segment(0xe0, [...enc('JFIF\0'), 1, 1, 0, 0, 1, 0, 1, 0, 0]),
    ...segment(0xe1, [...enc('Exif\0\0'), ...exif()]),
    ...segment(0xe2, [...enc('MPF\0'), 1, 2, 3]),
    ...segment(0xe2, [...enc('ICC_PROFILE\0'), 1, 1, 9, 9]),
    ...segment(0xfe, enc('secret comment')),
    ...segment(0xed, enc('Photoshop 3.0\0IPTC name')),
    ...segment(0xdb, new Array(65).fill(1)),
    ...segment(0xc0, [8, 3000 >> 8, 3000 & 0xff, 4000 >> 8, 4000 & 0xff, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]),
    ...segment(0xc4, new Array(29).fill(0)),
    ...segment(0xda, [3, 1, 0, 2, 0x11, 3, 0x11, 0, 0x3f, 0]),
    0x12, 0x34, 0xff, 0x00, 0x56, 0xff, 0xd0, 0x78, 0x9a,
    0xff, 0xd9,
    0xff, 0xd8, ...segment(0xe1, [...enc('Exif\0\0'), ...exif()]), 0xff, 0xd9,
  ]);
}

function pngChunk(type: string, data: number[]): number[] {
  const n = data.length;
  return [n >>> 24, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff, ...enc(type), ...data, 0, 0, 0, 0];
}

function png(): Uint8Array {
  return new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ...pngChunk('IHDR', [0, 0, 2, 128, 0, 0, 1, 224, 8, 2, 0, 0, 0]),
    ...pngChunk('tEXt', enc('Author\0Jane Example')),
    ...pngChunk('eXIf', [...exif()]),
    ...pngChunk('IDAT', [1, 2, 3]),
    ...pngChunk('IEND', []),
  ]);
}

function webp(): Uint8Array {
  const chunk = (type: string, data: number[]) => {
    const n = data.length;
    return [...enc(type), n & 0xff, (n >> 8) & 0xff, 0, 0, ...data, ...(n & 1 ? [0] : [])];
  };
  const body = [
    ...enc('WEBP'),
    ...chunk('VP8X', [0x0c, 0, 0, 0, 639 & 0xff, 639 >> 8, 0, 479 & 0xff, 479 >> 8, 0]),
    ...chunk('VP8L', [0x2f, 1, 2, 3, 4]),
    ...chunk('EXIF', [...exif(), 7]),
    ...chunk('XMP ', enc('<x:xmpmeta>GPS</x:xmpmeta>')),
  ];
  const n = body.length;
  return new Uint8Array([...enc('RIFF'), n & 0xff, (n >> 8) & 0xff, 0, 0, ...body]);
}

function pdf(...objects: Array<string | Uint8Array>): Uint8Array {
  const parts = ['%PDF-1.7\n', ...objects, '\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n'].map((p) => (typeof p === 'string' ? new Uint8Array(enc(p)) : p));
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) (out.set(p, at), (at += p.length));
  return out;
}

const file = (bytes: Uint8Array, name: string, type = 'application/octet-stream') => new File([bytes as Uint8Array<ArrayBuffer>], name, { type });

test('files are known by their bytes, not their names', () => {
  assert.equal(sniff(phoneJpeg()), 'jpeg');
  assert.equal(sniff(png()), 'png');
  assert.equal(sniff(webp()), 'webp');
  assert.equal(sniff(pdf()), 'pdf');
  assert.equal(sniff(new Uint8Array([0, 0, 0, 24, ...enc('ftypheic'), 0, 0])), 'heic');
  assert.equal(sniff(new Uint8Array(enc('<html><script>'))), null);
});

test('camera details are read: orientation, time taken and location', () => {
  assert.deepEqual(readCameraDetails(exif()), { orientation: 6, takenAt: '2026-12-03 14:05', lat: 40.01, lon: -105.1 });
  assert.deepEqual(readCameraDetails(new Uint8Array([0x49, 0x49, 42, 0, 255, 255, 255, 255])), { orientation: 1 }, 'damaged details are ignored');
});

test('a phone JPEG loses its hidden details but keeps its picture, colors and orientation', () => {
  const cleaned = cleanJpeg(phoneJpeg())!;
  assert.equal(cleaned.details.lat, 40.01);
  const out = text(cleaned.bytes);
  for (const gone of ['MPF', 'secret comment', 'Photoshop', 'IPTC', '2026:12:03']) assert.doesNotMatch(out, new RegExp(gone));
  assert.match(out, /ICC_PROFILE/);
  assert.match(out, /JFIF/);
  assert.equal(cleaned.bytes.filter((b, i) => b === 0xff && cleaned.bytes[i + 1] === 0xd8).length, 1, 'the second picture is gone');
  assert.deepEqual([...cleaned.bytes.slice(-11)], [0x12, 0x34, 0xff, 0x00, 0x56, 0xff, 0xd0, 0x78, 0x9a, 0xff, 0xd9], 'the compressed picture is untouched');
  const app1 = out.indexOf('Exif\0\0');
  assert.ok(app1 > 0, 'an orientation-only EXIF block is added');
  assert.deepEqual(readCameraDetails(cleaned.bytes.subarray(app1 + 6)), { orientation: 6 });
  assert.equal(cleanJpeg(phoneJpeg().subarray(0, 300)), null, 'a cut-off JPEG is refused');
});

test('PNG and WebP lose their text and camera chunks', () => {
  const p = text(cleanPng(png())!);
  assert.doesNotMatch(p, /tEXt|Jane|eXIf/);
  assert.match(p, /IHDR[\s\S]*IDAT[\s\S]*IEND/);
  const w = cleanWebp(webp())!;
  assert.equal(w.details.lon, -105.1);
  const out = text(w.bytes);
  assert.doesNotMatch(out, /EXIF|XMP|GPS/);
  assert.equal(w.bytes[20] & 0x0c, 0, 'the header no longer promises EXIF or XMP');
  assert.equal(new DataView(w.bytes.buffer).getUint32(4, true), w.bytes.length - 8);
});

test('PDFs with scripts, launch actions, attachments or passwords are refused', async () => {
  assert.equal(await pdfProblem(pdf('1 0 obj\n<< /Type /Catalog /Pages 2 0 R /OpenAction [3 0 R /FitH null] >>\nendobj\n')), null);
  assert.equal(await pdfProblem(pdf('1 0 obj\n<< /OpenAction << /S /JavaScript /JS (app.alert(1)) >> >>\nendobj\n')), 'active');
  assert.equal(await pdfProblem(pdf('1 0 obj\n<< /OpenAction << /S /J#61vaScript >> >>\nendobj\n')), 'active', 'escaped names are caught');
  assert.equal(await pdfProblem(pdf('1 0 obj\n<< /Names << /EmbeddedFiles 4 0 R >> >>\nendobj\n')), 'active');
  assert.equal(await pdfProblem(pdf('1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer << /Encrypt 5 0 R >>\n')), 'encrypted');
  const hidden = deflateSync(Buffer.from('<< /S /Launch /F (cmd.exe) >>'));
  assert.equal(await pdfProblem(pdf(`3 0 obj\n<< /Type /ObjStm /N 1 /First 4 /Filter /FlateDecode /Length ${hidden.length} >>\nstream\n`, new Uint8Array(hidden), '\nendstream\nendobj\n')), 'active', 'names inside compressed object streams are caught');
  assert.equal(await pdfProblem(pdf('4 0 obj\n<< /Length 12 >>\nstream\nBT /JS 12 Tf\nendstream\nendobj\n')), null, 'page drawing text is not mistaken for a script');
});

test('object streams are opened however their names are written, and refused when they cannot be', async () => {
  const script = '<< /Type /Catalog /OpenAction << /S /JavaScript /JS (app.alert(1)) >> >>';
  const packed = (dict: string, inner = script, pack = (b: Buffer) => b, end = '\n') => {
    const data = pack(deflateSync(Buffer.from(`1 0 ${inner}`)));
    return pdf(`3 0 obj\n<< ${dict.replace('LENGTH', String(data.length))} >>\nstream\n`, new Uint8Array(data), `${end}endstream\nendobj\n`);
  };
  const usual = '/Type /ObjStm /N 1 /First 4 /Length LENGTH /Filter';
  const plain = '<< /Type /Catalog /Pages 2 0 R >>';
  assert.equal(await pdfProblem(packed(`${usual} /FlateDecode`, plain)), null);
  assert.equal(await pdfProblem(packed(`${usual} [ /FlateDecode ]`, plain, undefined, '\r\n')), null);
  assert.equal(await pdfProblem(packed('/Type /ObjStm /N 1 /First 4 /Length 9 0 R /Filter /FlateDecode', plain, undefined, '\r\n')), null, 'a length kept elsewhere is fine');
  assert.equal(await pdfProblem(packed('/Type /Obj#53tm /N 1 /First 4 /Length LENGTH /Filter /FlateDecode')), 'active');
  assert.equal(await pdfProblem(packed('/N 1 /First 4 /Length LENGTH /Filter /FlateDecode')), 'active', 'one that leaves out its type');
  assert.equal(await pdfProblem(packed(`${usual} /Flate#44ecode`)), 'active');
  assert.equal(await pdfProblem(packed(`/Type /ObjStm /Pad (${'x'.repeat(5000)}) /N 1 /First 4 /Length LENGTH /Filter /FlateDecode`)), 'unreadable', 'one with something extra in its dictionary');
  assert.equal(await pdfProblem(packed(`${usual} [ /ASCIIHexDecode /FlateDecode ]`, plain, (b) => Buffer.from(`${b.toString('hex')}>`))), 'unreadable');
  assert.equal(await pdfProblem(packed(`${usual} /FlateDecode`, plain, (b) => b.subarray(0, -9))), 'unreadable', 'one that is cut short');
  assert.equal(await pdfProblem(pdf(`3 0 obj\n<< /Type /ObjStm /N 1 /First 4 >>\nstream\n1 0 ${script}\nendstream\nendobj\n`)), 'active', 'one that is not compressed');
  assert.equal(await pdfProblem(pdf(`3 0 obj\n<< /X (>>stream\n) /OpenAction << /S /JavaScript /JS (x) >> /Y (endstream) >>\nendobj\n`)), 'active', 'words that look like a stream');
  assert.equal(await pdfProblem(pdf('4 0 obj\n<< /Length 40 >>\nstream\nBT (Kickoff/Launch at the pool) Tj\nendstream\nendobj\n')), null, 'words on a page can say anything');
  for (const pad of [`/Pad (${'x'.repeat(21_000)})`, '/Pad (obj)', '/Pad (2 0 obj << /Length 5 %)\n']) assert.equal(await pdfProblem(packed(`${usual} /FlateDecode ${pad}`)), 'unreadable', 'whatever else its dictionary says');
  for (const parms of ['/Predictor 1', '/Predictor  1', '/Columns 4 /Predictor\n    1']) assert.equal(await pdfProblem(packed(`${usual} /FlateDecode /DecodeParms << ${parms} >>`, plain)), null);
  for (const parms of ['/Note (/Predictor 1) /Predictor 15 /Columns 1', '/Predictor 1 /Predictor 15', '/Predictor 1.5', '/Predictor 12', '/Predictor  12', '/Predictor 9 0 R']) assert.equal(await pdfProblem(packed(`${usual} /FlateDecode /DecodeParms << ${parms} >>`, plain)), 'unreadable');
  assert.equal(await pdfProblem(pdf('2 0 obj\n<< /Type /Outlines /First 5 0 R /Last 5 0 R /Title (An obj, 100% \\(done\\)) >>\nendobj\n4 0 obj\n<< /Filter /DCTDecode /Length 4 >>\nstream\nabcd\nendstream\nendobj\n')), null, "a list of chapters isn't an object stream");
  assert.match((await prepareFiles([file(packed(`${usual} /LZWDecode`, plain), 'scan.pdf')])).problems[0], /"scan\.pdf" is saved in a way this site can't check\. Print it to a new PDF/);
});

test('words in a PDF can say anything, and nothing can hide among them', async () => {
  const page = (words: string) => pdf(`4 0 obj\n<< /Length 80 >>\nstream\nBT (${words}) Tj ET\nendstream\nendobj\n`);
  assert.equal(await pdfProblem(page('PDF syntax example: /S /JavaScript')), null);
  assert.equal(await pdfProblem(page('JavaScript objects use /JS in this example. An object has a /First property')), null);
  assert.equal(await pdfProblem(pdf('4 0 obj\n<< /Length 3 >>\n% producer comment\nstream\nabc\nendstream\nendobj\n')), null, 'a comment before the stream');
  assert.equal(await pdfProblem(page('7 0 obj << /S /JavaScript /JS 8 0 R >>')), 'active', 'a whole object');
  assert.equal(await pdfProblem(page('7 0%x\nobj << /N 1 /First 4 /Filter /FlateDecode >>')), 'unreadable');
  assert.equal(await pdfProblem(pdf('1 0 obj\n<< /S /JavaScript\0/JS\0(x) >>\nendobj\n')), 'active', 'names can end with a zero byte');
  assert.equal(await pdfProblem(pdf('1 0 obj\n<< /A (\n2 0 obj << >> stream\n) /S 5 0 R /JS (x) /B (endstream) >>\nendobj\n')), 'active', 'words that look like the start of a stream');
  for (const odd of ['1 0 obj\n<< /Title (never closed >>\nendobj\n', '1 0 obj\n<< /A 1 >> >>\nendobj\n', '4 0 obj\n<< /Length 9 >>\nstream\nno end\n', '% 7 0 obj << /N 1 /First 4 >>\n']) {
    assert.equal(await pdfProblem(pdf(odd)), 'unreadable', JSON.stringify(odd));
  }
  const slow = performance.now();
  for (const bit of ['(', '<<', '%', '\\', '<', 'obj ', '(\n \n obj)', '\n', '/First ', '<</A(obj)>>stream\n', '<< /First 1']) await pdfProblem(pdf(bit.repeat(Math.ceil(2_000_000 / bit.length))));
  assert.ok(performance.now() - slow < 5000, 'long and odd files are quick to turn away');
});

test('the checks speak plainly and refuse what the site does not take', async () => {
  const heic = await prepareFiles([file(new Uint8Array([0, 0, 0, 24, ...enc('ftypheic'), 0, 0]), 'IMG_0001.HEIC')]);
  assert.match(heic.problems[0], /"IMG_0001.HEIC" is an iPhone HEIC photo/);
  const page = await prepareFiles([file(new Uint8Array(enc('<html><script>alert(1)</script>')), 'photo.jpg', 'image/jpeg')]);
  assert.match(page.problems[0], /isn't a photo \(JPEG, PNG or WebP\) or a PDF/);
  const many = await prepareFiles(Array.from({ length: 7 }, (_, i) => file(png(), `p${i}.png`)));
  assert.match(many.problems[0], /up to 6 files/);
  const big = await prepareFiles([file(new Uint8Array(10_000_001), 'huge.jpg')]);
  assert.match(big.problems[0], /over 10 MB/);
  const ok = await prepareFiles([file(phoneJpeg(), 'IMG_2231.jpg'), file(pdf(), 'plan.pdf')]);
  assert.deepEqual(ok.problems, []);
  assert.deepEqual(
    ok.files.map((f) => [f.kind, f.contentType, f.width, f.height, f.lat, f.takenAt]),
    [
      ['photo', 'image/jpeg', 3000, 4000, 40.01, '2026-12-03 14:05'],
      ['pdf', 'application/pdf', undefined, undefined, undefined, undefined],
    ],
    'a sideways phone photo is measured the way it shows',
  );
});

// ---------------------------------------------------------------------------
// The pages

function memoryStore(): FileStore & { items: Map<string, { bytes: Uint8Array; type?: string }> } {
  const items = new Map<string, { bytes: Uint8Array; type?: string }>();
  return {
    items,
    put: async (key, value, options) => void items.set(key, { bytes: value instanceof Uint8Array ? value : new Uint8Array(await new Response(value).arrayBuffer()), type: options?.httpMetadata?.contentType }),
    get: async (key, options) => {
      const item = items.get(key);
      const { offset = 0, length = Infinity } = options?.range || {};
      return item ? { body: new Blob([item.bytes.slice(offset, offset + length)]).stream(), size: item.bytes.length } : null;
    },
    delete: async (key) => void items.delete(key),
  };
}

function envWithFiles(): Env & { FILES: ReturnType<typeof memoryStore> } {
  return { DB: testDatabase(), STAFF_EMAILS: 'manager@example.org', DEV_STAFF_EMAIL: 'manager@example.org', FILES: memoryStore() };
}

/** Posts a multipart form the way a browser does, with its length. */
async function postFiles(env: Env, path: string, fields: Record<string, string>, files: File[]): Promise<Response> {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  for (const f of files) form.append('files', f);
  if (!files.length) form.append('files', new File([], ''));
  const encoded = new Response(form);
  const body = new Uint8Array(await encoded.arrayBuffer());
  const headers = { origin, 'content-type': encoded.headers.get('content-type')!, 'content-length': String(body.length) };
  return handle(new Request(`${origin}${path}`, { method: 'POST', headers, body }), env, pack);
}

const get = (env: Env, path: string) => handle(new Request(`${origin}${path}`), env, pack);

test('a sender over the limit is told before their files are read', async () => {
  let asked = 0;
  let answer = false;
  const env = { ...envWithFiles(), FORM_LIMIT: { limit: async () => (asked++, { success: answer }) } };
  const photo = file(new Uint8Array([...phoneJpeg(), ...new Uint8Array(100_000)]), 'big.jpg');
  /** Posts a form with a big file, and says whether any of it was read. */
  const send = async (path: string) => {
    const form = new FormData();
    for (const [k, v] of Object.entries({ ...fields, message: 'Here it is.' })) form.append(k, v);
    form.append('files', photo);
    const encoded = new Response(form);
    const bytes = new Uint8Array(await encoded.arrayBuffer());
    let read = false;
    const body = new ReadableStream({ pull: (c) => ((read = true), c.enqueue(bytes), c.close()) }, { highWaterMark: 0 });
    const headers = { origin, 'content-type': encoded.headers.get('content-type')!, 'content-length': String(bytes.length) };
    asked = 0;
    const res = await handle(new Request(`${origin}${path}`, { method: 'POST', headers, body, duplex: 'half' } as RequestInit), env, pack);
    return { res, read };
  };
  for (const path of ['/request', '/forms/repair']) {
    const { res, read } = await send(path);
    assert.equal(res.status, 429, path);
    assert.match(await res.text(), /several forms in the last minute[\s\S]*Back button brings back what you typed/);
    assert.equal(read, false, path);
  }
  answer = true;
  const sent = await send('/request');
  assert.equal(sent.res.status, 303);
  assert.equal(asked, 1, 'one post counts once');
  const link = sent.res.headers.get('location')!.split('?')[0];
  answer = false;
  const more = await send(link);
  assert.equal(more.res.headers.get('location'), `${link}?slow=1`);
  assert.equal(more.read, false);
});

const fields = { kind: 'maintenance', title: 'Cracked siding', body: 'A board split near the door.', urgency: 'routine' };

test('without a file store the forms take no files', async () => {
  const body = await (await get({ DB: testDatabase() }, '/request')).text();
  assert.doesNotMatch(body, /type="file"/);
  assert.match(body, /<form class="stack" method="post" action="\/request">/);
  assert.match(await (await get({ DB: testDatabase() }, '/forms/repair')).text(), /The manager will tell you where to send these/);
});

test('a note without a file store shows the box switched off, and a file store wins over the note', async () => {
  const note = 'Not on this site.';
  const off = await (await get({ DB: testDatabase(), FILES_OFF_NOTE: note }, '/request')).text();
  assert.match(off, /<input [^>]*type="file"[^>]* disabled aria-describedby="files-off"><p [^>]*id="files-off"[^>]*><strong>Not on this site\.<\/strong><\/p>/);
  assert.match(off, /<form class="stack" method="post" action="\/request">/, 'the form itself still sends no files');
  const on = await (await get({ ...envWithFiles(), FILES_OFF_NOTE: note }, '/request')).text();
  assert.match(on, /type="file"/);
  assert.doesNotMatch(on, /type="file"[^>]*disabled|files-off|Not on this site/);
});

test('a request can bring photos and a PDF; the sender sees them, cleaned', async () => {
  const env = envWithFiles();
  const form = await (await get(env, '/request')).text();
  assert.match(form, /enctype="multipart\/form-data"/);
  assert.match(form, /<label for="files">Photos or PDFs/);
  assert.match(form, /accept="image\/jpeg,image\/png,image\/webp,application\/pdf"/);
  const res = await postFiles(env, '/request', fields, [file(phoneJpeg(), 'IMG_2231.jpg', 'image/jpeg'), file(pdf(), 'quote.pdf', 'application/pdf')]);
  assert.equal(res.status, 303);
  const link = res.headers.get('location')!.replace('?new=1', '');
  assert.equal(env.FILES.items.size, 2);
  const stored = [...env.FILES.items.values()];
  assert.ok(stored.every((s) => !text(s.bytes).includes('2026:12:03')), 'no camera details are stored');
  const page = await (await get(env, link)).text();
  assert.doesNotMatch(page, /IMG_2231|quote\.pdf/, 'file names are not kept');
  assert.doesNotMatch(page, /40\.01|Location in the photo/, 'the location is for staff only');
  const photo = /<img src="(\/r\/[^"]+\/f\/f_[^"]+)" alt="Photo 1, open full size" width="3000" height="4000"/.exec(page);
  assert.ok(photo, 'the photo shows on the private page');
  const pdfLink = /<a href="(\/r\/[^"]+\/f\/f_[^"]+)" download>PDF 1<\/a>/.exec(page);
  assert.ok(pdfLink);
  const img = await get(env, photo[1]);
  assert.equal(img.headers.get('content-type'), 'image/jpeg');
  assert.equal(img.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(img.headers.get('cache-control'), 'no-store');
  assert.match(img.headers.get('content-security-policy')!, /sandbox/);
  assert.match(img.headers.get('content-disposition')!, /^inline; filename="M-0001-photo-/);
  const doc = await get(env, pdfLink[1]);
  assert.match(doc.headers.get('content-disposition')!, /^attachment; filename="M-0001-pdf-[A-Za-z0-9_-]{6}\.pdf"$/);
  assert.equal((await get(env, photo[1].replace(/\/r\/[^/]+/, '/r/AAAAAAAAAAAAAAAAAAAAAAAA'))).status, 404, 'another link cannot open it');
});

test('a refused file keeps the typed answers and asks for the files again', async () => {
  const env = envWithFiles();
  const res = await postFiles(env, '/request', fields, [file(pdf('1 0 obj\n<< /JS (x) >>\nendobj\n'), 'form.pdf')]);
  assert.equal(res.status, 422);
  const body = await res.text();
  assert.match(body, /&quot;form.pdf&quot; has scripts/);
  assert.match(body, /choose your files again/);
  assert.match(body, /value="Cracked siding"/);
  assert.equal(env.FILES.items.size, 0);
  const tooBig = await handle(
    new Request(`${origin}/request`, { method: 'POST', headers: { origin, 'content-type': 'multipart/form-data; boundary=x', 'content-length': '40000000' }, body: '--x--' }),
    env,
    pack,
  );
  assert.equal(tooBig.status, 413);
  assert.match(await tooBig.text(), /more than 30 MB/);
});

test('the sender can add photos later, and staff see where they were taken and can remove them', async () => {
  const env = envWithFiles();
  const sent = await postFiles(env, '/request', fields, []);
  const link = sent.headers.get('location')!.replace('?new=1', '');
  const tracking = await (await get(env, link)).text();
  assert.match(tracking, /<form class="stack" method="post" action="\/r\/[^"]+" enctype="multipart\/form-data">/);
  assert.match(tracking, /Optional when you add files/);
  const added = await postFiles(env, link, { message: '' }, [file(phoneJpeg(), 'later.jpg')]);
  assert.equal(added.status, 303);
  assert.match(added.headers.get('location')!, /added=1/);
  const page = await (await get(env, link)).text();
  assert.match(page, /<ol class="events">[\s\S]*Photo 1, open full size/, 'the photo shows with its history entry');

  const desk = await (await get(env, '/desk/r/M-0001')).text();
  assert.match(desk, /Location in the photo: 40\.01000, -105\.10000/);
  assert.match(desk, /Taken Thu, Dec 3, 2026, 14:05 \(camera clock\)/);
  const deskPhoto = /<img src="(\/desk\/r\/M-0001\/f\/(f_[^"]+))"/.exec(desk)!;
  assert.equal((await get(env, deskPhoto[1])).status, 200);
  const remove = await handle(
    new Request(`${origin}/desk/r/M-0001`, { method: 'POST', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ action: 'remove-file', file: deskPhoto[2] }) }),
    env,
    pack,
  );
  assert.equal(remove.status, 303);
  assert.equal(env.FILES.items.size, 0, 'the stored copy is deleted');
  assert.match(await (await get(env, '/desk/r/M-0001')).text(), /Photo 1 was removed by manager@example.org/);
  assert.doesNotMatch(await (await get(env, link)).text(), /Photo 1/, 'the sender no longer sees it');
  assert.equal((await get(env, deskPhoto[1])).status, 404);
});

test('the daily limit stops files, not the request text', async () => {
  const env = { ...envWithFiles(), UPLOAD_DAILY_LIMIT: '1' };
  const res = await postFiles(env, '/request', fields, [file(png(), 'a.png'), file(png(), 'b.png')]);
  assert.equal(res.status, 422);
  assert.match(await res.text(), /limit of files for today/);
});

// ---------------------------------------------------------------------------
// Answers from the manager

const QUESTIONS = '/desk/board/reports/questions';
const staff = 'manager@example.org';

/** A question that has been sent to the manager. */
async function asked(env: Env, text = 'Please send the signed snow contract.'): Promise<number> {
  await decideQuestions(env.DB!, [{ key: `own:${text}`, text, keep: true }], staff);
  const { id } = (await listQuestions(env.DB!)).find((q) => q.text === text)!;
  await markAsked(env.DB!, [id], '2027-01-04', staff);
  return id;
}
const question = async (env: Env, id: number) => (await listQuestions(env.DB!)).find((q) => q.id === id)!;
const removeForm = (env: Env, id: number, fileId: string, as?: DeskUser) => handle(
  new Request(`${origin}${QUESTIONS}`, { method: 'POST', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ 'form-action': 'remove-file', id: String(id), file: fileId }) }),
  env, pack, undefined, as,
);

test('a file can answer a question, with its name, and only staff can open it', async () => {
  const env = envWithFiles();
  const id = await asked(env);
  const form = await (await get(env, QUESTIONS)).text();
  assert.match(form, new RegExp(`<label for="f-${id}">Photos or PDFs`));
  assert.match(form, /enctype="multipart\/form-data"/);
  const res = await postFiles(env, QUESTIONS, { 'form-action': 'answer', id: String(id), answer: '' }, [file(pdf(), 'Snow_contract 2027 "signed".pdf'), file(phoneJpeg(), 'IMG_2231.jpg')]);
  assert.equal(res.status, 303);
  const q = await question(env, id);
  assert.deepEqual([q.status, q.answer], ['answered', null]);
  assert.ok([...env.FILES.items.keys()].every((k) => k.startsWith(`questions/${id}/f_`)));
  assert.ok([...env.FILES.items.values()].every((f) => !text(f.bytes).includes('2026:12:03')), 'no camera details are stored');
  const page = await (await get(env, QUESTIONS)).text();
  const link = /<a href="([^"]+\/f\/f_[^"]+)" download>Snow contract 2027 &quot;signed&quot;<\/a>/.exec(page);
  assert.ok(link, 'the PDF is listed by its name');
  const doc = await get(env, link[1]);
  assert.equal(doc.headers.get('content-disposition'), 'attachment; filename="Snow contract 2027 signed.pdf"');
  assert.match(doc.headers.get('content-security-policy')!, /sandbox/);
  assert.equal(doc.headers.get('cache-control'), 'no-store');
  assert.equal((await get(env, link[1].replace(`questions/${id}/`, 'questions/999/'))).status, 404);
  assert.equal((await get({ ...env, DEV_STAFF_EMAIL: '' }, link[1])).status, 403, 'nobody else can open it');
});

test('part of an answer can be saved while the rest is still awaited', async () => {
  const env = envWithFiles();
  const id = await asked(env, 'Please send the certificate and the policy.');
  await postFiles(env, QUESTIONS, { 'form-action': 'answer', id: String(id), answer: 'The certificate came.', waiting: '1' }, [file(pdf(), 'certificate.pdf')]);
  assert.deepEqual([(await question(env, id)).status, (await question(env, id)).answer], ['asked', 'The certificate came.']);
  assert.match(await (await get(env, QUESTIONS)).text(), />The certificate came\.<\/textarea>/, 'what was saved is there to add to');
  await postFiles(env, QUESTIONS, { 'form-action': 'answer', id: String(id), answer: 'Both came.' }, [file(pdf(), 'policy.pdf')]);
  assert.equal((await question(env, id)).status, 'answered');
  assert.deepEqual((await questionFiles(env.DB!, [id])).map((f) => f.name), ['certificate', 'policy']);
});

test('a refused file saves nothing and keeps what was typed', async () => {
  const env = envWithFiles();
  const id = await asked(env);
  const res = await postFiles(env, QUESTIONS, { 'form-action': 'answer', id: String(id), answer: 'It came <today>.' }, [file(pdf(), 'fine.pdf'), file(pdf('1 0 obj\n<< /JS (x) >>\nendobj\n'), 'odd.pdf')]);
  assert.equal(res.status, 422);
  const body = await res.text();
  assert.match(body, /&quot;odd\.pdf&quot; has scripts/);
  assert.match(body, /Choose the files again/);
  assert.match(body, />It came &lt;today&gt;\.<\/textarea>/);
  assert.equal(env.FILES.items.size, 0);
  assert.equal((await question(env, id)).status, 'asked');
  const empty = await postFiles(env, QUESTIONS, { 'form-action': 'answer', id: String(id), answer: ' ' }, []);
  assert.equal(empty.status, 422);
  assert.match(await empty.text(), /Write an answer or choose a file/);
  const big = await handle(new Request(`${origin}${QUESTIONS}`, { method: 'POST', headers: { origin, 'content-type': 'multipart/form-data; boundary=x', 'content-length': '40000000' }, body: '--x--' }), env, pack);
  assert.equal(big.status, 413);
  assert.match(await big.text(), /more than 30 MB/);
});

test('a file that cannot be stored or recorded leaves nothing behind', async () => {
  const env = envWithFiles();
  const id = await asked(env);
  let puts = 0;
  const failing = { ...env.FILES, put: async (...args: Parameters<FileStore['put']>) => { if (++puts === 2) throw new Error('storage is down'); return env.FILES.put(...args); } };
  const res = await postFiles({ ...env, FILES: failing }, QUESTIONS, { 'form-action': 'answer', id: String(id), answer: 'Here they are.' }, [file(pdf(), 'one.pdf'), file(pdf(), 'two.pdf')]);
  assert.equal(res.status, 503);
  assert.match(await res.text(), />Here they are\.<\/textarea>/);
  assert.equal(env.FILES.items.size, 0, 'the first copy is taken back');
  assert.equal((await question(env, id)).status, 'asked');
  assert.deepEqual(await questionFiles(env.DB!, [id]), []);
  assert.match((await answerQuestion(env.DB!, env.FILES, 999, { text: 'x', files: [], waiting: false }, staff))[0], /isn't on the list/);
});

test('removing the only file of an answer without words puts the question back to waiting', async () => {
  const env = envWithFiles();
  const id = await asked(env);
  await postFiles(env, QUESTIONS, { 'form-action': 'answer', id: String(id), answer: '' }, [file(pdf(), 'wrong one.pdf')]);
  const [f] = await questionFiles(env.DB!, [id]);
  const viewer: DeskUser = { who: 'viewer', canAct: false };
  assert.equal((await removeForm(env, id, f.id, viewer)).status, 403);
  assert.doesNotMatch(await (await handle(new Request(`${origin}${QUESTIONS}`), env, pack, undefined, viewer)).text(), /type="file"|remove-file/);
  assert.equal((await removeForm(env, id, f.id)).status, 303);
  assert.equal(env.FILES.items.size, 0);
  assert.equal((await question(env, id)).status, 'asked');
  assert.equal((await get(env, `${QUESTIONS}/${id}/f/${f.id}`)).status, 404);
  assert.equal((await removeForm(env, id, f.id)).status, 303, 'a second press does no harm');
});

test('two people adding files at once cannot go past the limit', async () => {
  const env = envWithFiles();
  const id = await asked(env);
  const pdfs = (n: number) => Array.from({ length: n }, (_, i) => file(pdf(), `${i}.pdf`));
  await answerQuestion(env.DB!, env.FILES, id, { text: '', files: pdfs(6), waiting: true }, staff);
  // The second person saves while the first one's files are being stored.
  let other: string[] | null = null;
  const slow: FileStore = { ...env.FILES, put: async (...args: Parameters<FileStore['put']>) => {
    if (!other) other = await answerQuestion(env.DB!, env.FILES, id, { text: 'From the other person.', files: pdfs(6), waiting: false }, 'other@example.org');
    return env.FILES.put(...args);
  } };
  assert.match((await answerQuestion(env.DB!, slow, id, { text: 'Too late.', files: pdfs(6), waiting: false }, staff))[0], /up to 12 files/);
  assert.deepEqual(other, []);
  assert.equal((await questionFiles(env.DB!, [id])).length, 12);
  assert.equal(env.FILES.items.size, 12, 'the late copies are taken back');
  assert.equal((await question(env, id)).answer, 'From the other person.', 'nor does the late answer replace the saved one');
});

test('a file whose stored copy cannot be deleted stays listed, so it can be removed again', async () => {
  const env = envWithFiles();
  const id = await asked(env);
  await postFiles(env, QUESTIONS, { 'form-action': 'answer', id: String(id), answer: 'Here.' }, [file(pdf(), 'one.pdf')]);
  const [f] = await questionFiles(env.DB!, [id]);
  const down = { ...env, FILES: { ...env.FILES, delete: async () => { throw new Error('storage is down'); } } };
  const res = await removeForm(down, id, f.id);
  assert.equal(res.status, 503);
  assert.match(await res.text(), /couldn(&#39;|')t be removed just now[\s\S]*one<\/a>/);
  assert.equal((await removeForm(env, id, f.id)).status, 303);
  assert.equal(env.FILES.items.size, 0);
  assert.deepEqual(await questionFiles(env.DB!, [id]), []);

  await postFiles(env, '/request', fields, [file(png(), 'a.png')]);
  const sent = await env.DB!.prepare('SELECT id, request_id FROM request_files').first<{ id: string; request_id: string }>();
  await assert.rejects(removeFile(env.DB!, down.FILES, sent!.request_id, sent!.id, staff));
  assert.ok(await findFile(env.DB!, sent!.request_id, sent!.id), 'the same goes for a file sent with a request');
  assert.equal(await removeFile(env.DB!, env.FILES, sent!.request_id, sent!.id, staff), null);
  assert.equal(env.FILES.items.size, 0);
});

test('a question holds a limited number of files, and without storage takes none', async () => {
  const env = envWithFiles();
  const id = await asked(env);
  const six = Array.from({ length: 6 }, (_, i) => file(pdf(), `${i}.pdf`));
  for (const status of [303, 303, 422]) assert.equal((await postFiles(env, QUESTIONS, { 'form-action': 'answer', id: String(id), answer: 'More.' }, six)).status, status);
  assert.equal(env.FILES.items.size, 12);
  const bare: Env = { DB: testDatabase(), STAFF_EMAILS: staff, DEV_STAFF_EMAIL: staff };
  await asked(bare);
  const page = await (await get(bare, QUESTIONS)).text();
  assert.doesNotMatch(page, /type="file"/);
  assert.match(page, /<textarea id="a-\d+" name="answer" maxlength="1500" required>/);
});

test('file names are tidied', () => {
  assert.equal(tidyName('C:\\Users\\x\\Board_minutes  2027.final.pdf', 'pdf'), 'Board minutes 2027.final');
  assert.equal(tidyName('../../etc/invoice\u202Efdp.exe', 'pdf'), 'invoicefdp');
  assert.equal(tidyName('.pdf', 'pdf'), 'PDF');
  assert.equal(tidyName('', 'photo'), 'Photo');
  assert.equal([...tidyName('é'.repeat(200), 'pdf')].length, 80);
});
