import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { SAMPLE_DETAILS, SAMPLE_TRANSCRIPT } from '../demo/minutes.ts';
import { addItem, getItem } from '../src/board.ts';
import type { BoardHttp } from '../src/board-routes.ts';
import { today } from '../src/clocks.ts';
import type { FileStore } from '../src/files.ts';
import { handle, type Env } from '../src/index.ts';
import { fileTranscript } from '../src/intake.ts';
import { addMinutes } from '../src/minutes.ts';
import { startOf } from '../src/minutes-words.ts';
import type { BoardContext } from '../src/pages-board.ts';
import { recordingRoutes } from '../src/recording-routes.ts';
import { audioType, RECORDING_MAX, rangeOf } from '../src/recordings.ts';
import { timeZoneOf } from '../src/requests.ts';
import type { Pack } from '../src/types.ts';
import { testDatabase } from './helpers/d1.ts';

const pack = JSON.parse(readFileSync('src/generated/pack.json', 'utf8')) as Pack;
const origin = 'http://localhost:8787';
const staff = 'manager@example.org';
// The community's own day, which isn't UTC's in the evening.
const now = today(timeZoneOf(pack));

/** A bucket that keeps what it's given, and can be told to fail. */
function bucket() {
  const items = new Map<string, Uint8Array>();
  const broken = { put: false, get: false, delete: false };
  /** What else happens while the bucket is busy, once. */
  const during: { put?: () => Promise<unknown>; delete?: () => Promise<unknown> } = {};
  const meanwhile = async (step: 'put' | 'delete') => {
    const run = during[step];
    delete during[step];
    await run?.();
  };
  const store: FileStore = {
    put: async (key, value) => {
      const bytes = value instanceof Uint8Array ? value : new Uint8Array(await new Response(value).arrayBuffer());
      if (broken.put) throw new Error('storage is down');
      await meanwhile('put');
      items.set(key, bytes);
    },
    get: async (key, options) => {
      if (broken.get) throw new Error('storage is down');
      const bytes = items.get(key);
      const { offset = 0, length = Infinity } = options?.range || {};
      return bytes ? { body: new Blob([bytes.slice(offset, offset + length)]).stream(), size: bytes.length } : null;
    },
    delete: async (key) => {
      if (broken.delete) throw new Error('storage is down');
      await meanwhile('delete');
      items.delete(key);
    },
  };
  return { items, broken, during, store };
}

async function room() {
  const db = testDatabase();
  const files = bucket();
  const env: Env = { DB: db, STAFF_EMAILS: staff, DEV_STAFF_EMAIL: staff, FILES: files.store };
  const date = new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10);
  const { id } = await addItem(db, 'date', { date, title: 'Board meeting', category: 'Meeting' }, staff);
  const item = (await getItem(db, 'date', id!))!;
  return { db, env, files, item, page: `/desk/board/meeting/${date}/${id}`, add: `/desk/board/recordings/new?meeting=${id}`, remove: `/desk/board/recordings/remove?meeting=${id}`, clear: `/desk/board/recordings/clear?meeting=${id}` };
}

const get = (env: Env, path: string, headers: Record<string, string> = {}) => handle(new Request(origin + path, { headers }), env, pack);
const read = async (env: Env, path: string) => (await get(env, path)).text();

/** Sends a file the way a browser does, with its length. */
async function send(env: Env, path: string, bytes: Uint8Array<ArrayBuffer>, headers: Record<string, string> = {}): Promise<Response> {
  const form = new FormData();
  form.append('recording', new File([bytes], 'Board "meeting".mp3', { type: 'audio/mpeg' }));
  const encoded = new Response(form);
  const body = new Uint8Array(await encoded.arrayBuffer());
  return handle(new Request(origin + path, { method: 'POST', body, headers: { origin, 'content-type': encoded.headers.get('content-type')!, 'content-length': String(body.length), ...headers } }), env, pack);
}
const press = (env: Env, path: string, fields: Record<string, string> = {}) =>
  handle(new Request(origin + path, { method: 'POST', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) }), env, pack);

/** An MP3's first bytes, then bytes that would trip a careless look for the end of a form. */
const mp3 = (n = 5000) => {
  const b = Uint8Array.from({ length: n }, (_, i) => (i * 7) % 256);
  b.set([0x49, 0x44, 0x33, 4, 0, 0], 0);
  b.set(new TextEncoder().encode('\r\n\r\n--\r\n'), 40);
  return b;
};
const soundOf = (html: string) => /\/desk\/board\/recordings\/r_[A-Za-z0-9_-]{16}/.exec(html)?.[0] || '';

test('sound is known by its own bytes, not its name', () => {
  const of = (...b: Array<number | string>) => audioType(Uint8Array.from([...b.flatMap((x) => (typeof x === 'string' ? [...x].map((c) => c.charCodeAt(0)) : [x])), ...Array(16).fill(0)]));
  assert.equal(of('ID3', 4), 'audio/mpeg');
  assert.equal(of(0xff, 0xfb, 0x90), 'audio/mpeg');
  assert.equal(of(0xff, 0xf3, 0x40), 'audio/mpeg', 'as speech is often recorded');
  assert.equal(of(0xff, 0xf1, 0x50), 'audio/aac');
  assert.equal(of(0, 0, 0, 24, 'ftypM4A '), 'audio/mp4');
  assert.equal(of('OggS'), 'audio/ogg');
  assert.equal(of('RIFF', 1, 2, 3, 4, 'WAVE'), 'audio/wav');
  for (const other of [of('%PDF-1.7'), of('<html>'), of(0xff, 0xd8, 0xff, 0xe0), of('RIFF', 1, 2, 3, 4, 'WEBP'), of(0xff, 0xff, 0xff)]) assert.equal(other, null);
});

test('a player asks for the stretch it needs', () => {
  assert.deepEqual(rangeOf('bytes=0-', 100), { from: 0, to: 99 });
  assert.deepEqual(rangeOf('bytes=10-19', 100), { from: 10, to: 19 });
  assert.deepEqual(rangeOf('bytes=90-500', 100), { from: 90, to: 99 });
  assert.deepEqual(rangeOf('bytes=-10', 100), { from: 90, to: 99 });
  assert.deepEqual(rangeOf('bytes=-500', 100), { from: 0, to: 99 });
  assert.equal(rangeOf('bytes=100-', 100), 'outside');
  assert.equal(rangeOf('bytes=-0', 100), 'outside');
  for (const all of [null, '', 'bytes=-', 'bytes=20-10', 'bytes=0-1,5-6', 'pages=1-2']) assert.equal(rangeOf(all, 100), null);
});

test('a meeting keeps its recording and plays it back byte for byte', async () => {
  const { db, env, files, page, add, remove } = await room();
  assert.match(await read(env, page), /<h2 id="h-recording">The recording<\/h2>[\s\S]*Add the recording/);
  const bytes = mp3();
  const res = await send(env, add, bytes);
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), `${page}?recording=added#h-recording`);

  const html = await read(env, `${page}?recording=added`);
  assert.match(html, /role="status" class="callout">The recording is added\./);
  const sound = soundOf(html);
  assert.match(html, new RegExp(`<audio controls preload="none" src="${sound}" aria-label="The recording"></audio>`));
  const whole = await get(env, sound);
  assert.equal(whole.status, 200);
  assert.equal(whole.headers.get('content-type'), 'audio/mpeg');
  assert.equal(whole.headers.get('accept-ranges'), 'bytes');
  assert.equal(whole.headers.get('cache-control'), 'no-store');
  assert.deepEqual(new Uint8Array(await whole.arrayBuffer()), bytes, 'without the form around it');
  const part = await get(env, sound, { range: 'bytes=4990-6000' });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), 'bytes 4990-4999/5000');
  assert.deepEqual(new Uint8Array(await part.arrayBuffer()), bytes.slice(4990), 'nothing past the end of the sound');
  const past = await get(env, sound, { range: 'bytes=5000-' });
  assert.deepEqual([past.status, past.headers.get('content-range')], [416, 'bytes */5000']);

  // Another one takes its place, and deleting it deletes the sound.
  await send(env, add, mp3(900));
  assert.equal(files.items.size, 1);
  assert.equal((await get(env, sound)).status, 404);
  const next = soundOf(await read(env, page));
  assert.equal((await press(env, remove)).headers.get('location'), `${page}?recording=removed#h-recording`);
  assert.equal(files.items.size, 0);
  assert.equal((await get(env, next)).status, 404);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM board_recordings WHERE removed_by = ?').bind(staff).first<{ n: number }>())!.n, 2);
});

test('nothing is kept of a file that is too big, is not sound, or did not arrive whole', async () => {
  const { db, env, files, page, add } = await room();
  const said = async (res: Response) => read(env, res.headers.get('location')!.split('#')[0]);
  await send(env, add, mp3(700));
  const kept = [...files.items.keys()];
  assert.match(await said(await send(env, add, mp3(), { 'content-length': String(RECORDING_MAX + 100_000) })), /over 95 MB[\s\S]*<details open><summary>Replace the recording/);
  assert.match(await said(await send(env, add, new TextEncoder().encode('Just some notes'))), /isn&#39;t a recording|isn't a recording/);
  assert.match(await said(await send(env, add, new Uint8Array(0))), /Choose the recording first/);
  assert.match(await said(await send(env, add, mp3(), { 'content-type': 'multipart/form-data; boundary=other' })), /arrive whole/);
  assert.match(await said(await send(env, add, mp3(), { 'content-type': 'text/plain' })), /arrive whole/);
  files.broken.put = true;
  assert.match(await said(await send(env, add, mp3())), /arrive whole/);
  assert.deepEqual([...files.items.keys()], kept, 'the one it had stays');
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM board_recordings WHERE removed_at IS NULL').first<{ n: number }>())!.n, 1);
  for (const state of ['<b>', 'constructor']) assert.doesNotMatch(await read(env, `${page}?recording=${state}`), /<b>|Please fix|\[native code\]/, 'only its own words are shown');
});

test('of two recordings sent at once, one is kept', async () => {
  const { env, files, page, add } = await room();
  const both = await Promise.all([send(env, add, mp3(700)), send(env, add, mp3(900))]);
  for (const res of both) assert.match(res.headers.get('location')!, /recording=added/);
  assert.equal(files.items.size, 1);
  assert.equal((await get(env, soundOf(await read(env, page)))).status, 200, 'and it is the one the page plays');
});

test('a recording that is deleted while it comes in is not left in the bucket', async () => {
  const { env, files, page, add, remove } = await room();
  // The sound arrives, and its row is finished, at the moment the deletion reaches the bucket.
  let arrive = () => {};
  const arrived = new Promise<void>((done) => { arrive = done; });
  let upload: Promise<Response> | undefined;
  await new Promise<void>((started) => {
    files.during.put = () => { started(); return arrived; };
    upload = send(env, add, mp3());
  });
  files.during.delete = async () => { arrive(); await upload; };
  assert.match((await press(env, remove)).headers.get('location')!, /recording=removed/);
  assert.match((await upload!).headers.get('location')!, /recording=failed/);
  assert.equal(files.items.size, 0);
  const html = await read(env, page);
  assert.equal(soundOf(html), '');
  assert.doesNotMatch(html, /may still be in storage/);
});

test('a recording that cannot be read back is not kept', async () => {
  const { env, files, page, add, clear } = await room();
  files.broken.get = true;
  assert.match((await send(env, add, mp3())).headers.get('location')!, /recording=failed/);
  assert.equal(files.items.size, 0);
  // With the whole bucket in trouble, the page says that something is left and has a button for it.
  files.broken.delete = true;
  assert.match((await send(env, add, mp3())).headers.get('location')!, /recording=failed/);
  assert.equal(files.items.size, 1);
  assert.match(await read(env, page), /may still be in storage[\s\S]*recordings\/clear\?meeting=/);
  files.broken.get = files.broken.delete = false;
  assert.equal((await press(env, clear)).status, 303);
  assert.equal(files.items.size, 0);
  assert.doesNotMatch(await read(env, page), /may still be in storage/);
});

test('when the old recording cannot be deleted, the new one is kept and the page says what is left', async () => {
  const { env, files, page, add, clear, remove } = await room();
  await send(env, add, mp3(700));
  const old = soundOf(await read(env, page));
  files.broken.delete = true;
  assert.equal((await send(env, add, mp3(900))).headers.get('location'), `${page}?recording=added#h-recording`);
  let html = await read(env, `${page}?recording=added`);
  assert.match(html, /The recording is added\./);
  assert.match(html, /may still be in storage/);
  const next = soundOf(html);
  assert.notEqual(next, old);
  assert.equal((await get(env, old)).status, 404, 'nobody can play the old one');
  await press(env, clear);
  assert.match(await read(env, page), /may still be in storage/, 'until it is really gone');
  files.broken.delete = false;
  await press(env, clear);
  assert.deepEqual([...files.items.keys()], [`recordings/${next.split('/').pop()}`], 'the new one stays');

  files.broken.delete = true;
  await press(env, remove);
  html = await read(env, `${page}?recording=removed`);
  assert.doesNotMatch(html, /The recording is deleted\./, 'not yet');
  assert.match(html, /may still be in storage/);
  assert.equal((await get(env, next)).status, 404);
  files.broken.delete = false;
  // Whatever is left goes the next time anyone adds or deletes one, too.
  await send(env, add, mp3(500));
  assert.equal(files.items.size, 1);
  assert.doesNotMatch(await read(env, page), /may still be in storage/);
});

test('only people who can change the board room can add or play a recording', async () => {
  const { env, page, add } = await room();
  await send(env, add, mp3());
  const sound = soundOf(await read(env, page));
  assert.match(sound, /r_/);
  // A read-only viewer: signed in, and can't change anything.
  const http = { files: env.FILES, notFound: () => new Response('no', { status: 404 }), play: () => assert.fail('nothing to play') } as unknown as BoardHttp;
  const viewer = { staff: 'service token (read-only)', canAct: false } as BoardContext;
  const url = new URL(origin + sound);
  assert.equal((await recordingRoutes(new Request(url), url, sound, env.DB!, pack, viewer, http, new Date()))!.status, 404);
  assert.equal((await handle(new Request(url), { ...env, DEV_STAFF_EMAIL: undefined }, pack)).status, 403, 'not signed in');
  assert.equal((await send(env, add, mp3(), { origin: 'https://elsewhere.example' })).status, 403);
  assert.equal((await send(env, '/desk/board/recordings/new?meeting=D-99', mp3())).status, 404);
  const without: Env = { ...env, FILES: undefined };
  assert.doesNotMatch(await read(without, page), /h-recording/, 'no bucket, nothing to add');
  assert.equal((await get(without, sound)).status, 404);
});

test('each note on a draft plays from its own time, and approval deletes the recording', async () => {
  const { db, env, files, item, page, add } = await room();
  const text = '! Motion to adjourn. [10:14 to 10:31] [check: who seconded it]\n- Nothing to check. [0:06 to 3:15]\n- The bid. [check: where this came from]';
  const id = await addMinutes(db, { meetingId: item.id, details: SAMPLE_DETAILS, text, by: 'ai' }, staff);
  const draft = `/desk/board/minutes/${id}`;
  assert.match(await read(env, draft), new RegExp(`To play it from here, <a href="${page}#h-recording">add the recording to the meeting's page</a>`));

  await send(env, add, mp3());
  const listen = await read(env, draft);
  assert.match(listen, /<strong>Listen from 10:14<\/strong><\/p><div><audio controls preload="none" src="\/desk\/board\/recordings\/r_[\w-]{16}#t=612" aria-label="The recording from 10:14"><\/audio>/);
  assert.equal(listen.match(/<audio /g)?.length, 1, 'a note with no time has nowhere to start');
  await fileTranscript(db, item, 'recording', SAMPLE_TRANSCRIPT, staff);
  const both = await read(env, draft);
  assert.match(both, /press play when the words don't settle it/);
  assert.match(both, /<strong>What was said, 10:14 to 10:31<\/strong><\/p><div><audio [^>]*#t=612"[^>]*><\/audio><p><span class="at">10:14/);
  assert.doesNotMatch(await read(env, `${draft}.html`), /<audio|recordings/);
  assert.equal(startOf('A vote. [3:15 to 6:18] [check: the vote, at about 4:20]'), 240, "the note's time, a little early");

  await press(env, draft, { seen: '1', present: SAMPLE_DETAILS.present, text: '! Motion to adjourn.', 'form-action': 'check' });
  assert.match(await read(env, draft), /This also deletes the meeting's recording from the app\./);
  files.broken.delete = true;
  await press(env, draft, { seen: '2', on: now, 'form-action': 'approve' });
  assert.match(await read(env, draft), new RegExp(`Approved by the board[\\s\\S]*The recording is still kept too: <a href="${page}#h-recording">`), 'the approval stands when the bucket is down');
  files.broken.delete = false;
  await press(env, draft, { 'form-action': 'reopen' });
  await press(env, draft, { seen: '4', on: now, 'form-action': 'approve' });
  assert.equal(files.items.size, 0);
  assert.doesNotMatch(await read(env, draft), /recording is still kept/);
});
