// The recording of a meeting, so that whoever checks the minutes can hear a part of it without the
// recorder's own app (docs/minutes.md).
//
// A recording is far bigger than a photo, and a Worker has little memory and time to handle it. So the
// form it comes in goes to the bucket as it is, without being read here. Then a look at both ends of
// the stored form finds where the sound starts and stops, and only that stretch is ever played.

import type { Database } from './db.ts';
import type { FileStore } from './files.ts';
import { base64url } from './requests.ts';
import { stamp } from './signin.ts';

/** Cloudflare turns away a form over 100 MB on its free plan, with a page of its own. */
export const RECORDING_MAX = 95_000_000;
/** The form around the sound: its boundary and the file's name. */
const AROUND = 8_192;
export const AUDIO_ACCEPT = 'audio/*,.mp3,.m4a,.wav,.ogg,.oga,.opus';

export interface RecordingRow {
  id: string;
  meeting_id: string;
  content_type: string;
  start: number;
  bytes: number;
  created_at: string;
  created_by: string;
}

const COLUMNS = 'id, meeting_id, content_type, start, bytes, created_at, created_by';
export const recordingKey = (id: string) => `recordings/${id}`;

/** What kind of sound a file is, from its first bytes. Null when browsers can't play it, or it isn't sound. */
export function audioType(b: Uint8Array): string | null {
  const word = (at: number, n = 4) => String.fromCharCode(...b.subarray(at, at + n));
  if (word(0, 3) === 'ID3') return 'audio/mpeg';
  if (word(4) === 'ftyp') return 'audio/mp4';
  if (word(0) === 'OggS') return 'audio/ogg';
  if (word(0) === 'RIFF' && word(8) === 'WAVE') return 'audio/wav';
  if (b[0] === 0xff && (b[1] & 0xf6) === 0xf0) return 'audio/aac';
  // An MP3 with no title in front starts with its first frame: a version, layer 3, and a bit rate.
  if (b[0] === 0xff && (b[1] & 0xe6) === 0xe2 && (b[1] & 0x18) !== 0x08 && (b[2] & 0xf0) !== 0xf0) return 'audio/mpeg';
  return null;
}

export type SaveProblem = 'big' | 'none' | 'kind' | 'failed';
export const SAVE_PROBLEMS: Record<SaveProblem, string> = {
  big: `That recording is over ${RECORDING_MAX / 1_000_000} MB. Export it as an MP3, which is much smaller, and add that.`,
  none: 'Choose the recording first.',
  kind: "That file isn't a recording this can play. Export it as an MP3, and add that.",
  failed: "The recording didn't arrive whole, so nothing was kept. Try again.",
};

async function bytesAt(store: FileStore, key: string, offset: number, length: number): Promise<Uint8Array> {
  const part = await store.get(key, { range: { offset, length } });
  return part ? new Uint8Array(await new Response(part.body).arrayBuffer()) : new Uint8Array(0);
}

/** Finds the sound inside a stored form that holds one file and nothing else. */
async function soundIn(store: FileStore, key: string, size: number, boundary: string): Promise<{ start: number; bytes: number; type: string } | SaveProblem> {
  // One character for each byte, so a place in the text is a place in the file.
  const plain = (b: Uint8Array) => new TextDecoder('latin1').decode(b);
  const front = await bytesAt(store, key, 0, Math.min(size, AROUND));
  const headers = plain(front);
  const gap = headers.indexOf('\r\n\r\n');
  if (gap < 0 || !headers.startsWith(`--${boundary}\r\n`)) return 'failed';
  const start = gap + 4;
  const from = Math.max(0, size - AROUND);
  const last = plain(await bytesAt(store, key, from, size - from)).lastIndexOf(`\r\n--${boundary}--`);
  if (last < 0) return 'failed';
  const bytes = from + last - start;
  if (bytes <= 0) return 'none';
  const type = audioType(front.subarray(start, start + 16));
  return type ? { start, bytes, type } : 'kind';
}

/** The recording a meeting has now. */
export async function recordingOf(db: Database, meetingId: string): Promise<RecordingRow | null> {
  return db.prepare(`SELECT ${COLUMNS} FROM board_recordings WHERE meeting_id = ? AND ready_at IS NOT NULL AND removed_at IS NULL ORDER BY ready_at DESC, id LIMIT 1`).bind(meetingId).first<RecordingRow>();
}

export async function findRecording(db: Database, id: string): Promise<RecordingRow | null> {
  return db.prepare(`SELECT ${COLUMNS} FROM board_recordings WHERE id = ? AND ready_at IS NOT NULL AND removed_at IS NULL`).bind(id).first<RecordingRow>();
}

const DAY = 86_400_000;

/** Whether the sound of a deleted recording may still be in the bucket. */
export async function recordingLeft(db: Database, meetingId: string): Promise<boolean> {
  return Boolean(await db.prepare('SELECT id FROM board_recordings WHERE meeting_id = ? AND removed_at IS NOT NULL AND gone_at IS NULL LIMIT 1').bind(meetingId).first());
}

/**
 * Takes what was deleted out of the bucket, whichever meeting it's from. What fails stays on the list
 * for the next time. So does one that may still be on its way in, because its sound could arrive after
 * this. `saveRecording` takes that one out when it ends.
 */
export async function clearRecordings(db: Database, store: FileStore, now = new Date()): Promise<void> {
  const rows = await db
    .prepare('SELECT id, (ready_at IS NOT NULL OR failed_at IS NOT NULL OR created_at < ?) AS arrived FROM board_recordings WHERE removed_at IS NOT NULL AND gone_at IS NULL LIMIT 20')
    .bind(stamp(new Date(now.getTime() - DAY)))
    .all<{ id: string; arrived: number }>();
  for (const { id, arrived } of rows.results) {
    const gone = await store.delete(recordingKey(id)).then(() => true, () => false);
    if (gone && arrived) await db.prepare('UPDATE board_recordings SET gone_at = ? WHERE id = ?').bind(stamp(now), id).run();
  }
}

/** Deletes everything kept of a meeting's recording, one that's still on its way in included. Nobody can play it from here on, even if the bucket fails. */
export async function removeRecording(db: Database, store: FileStore, meetingId: string, actor: string, now = new Date()): Promise<void> {
  await db.prepare('UPDATE board_recordings SET removed_at = ?, removed_by = ? WHERE meeting_id = ? AND removed_at IS NULL').bind(stamp(now), actor, meetingId).run();
  await clearRecordings(db, store, now);
}

/** Gives up on a recording once nothing more of it can arrive. */
async function giveUp(db: Database, store: FileStore, id: string, actor: string, now: Date): Promise<void> {
  const at = stamp(now);
  await db.prepare('UPDATE board_recordings SET failed_at = ?, removed_at = COALESCE(removed_at, ?), removed_by = COALESCE(removed_by, ?) WHERE id = ?').bind(at, at, actor, id).run();
  await clearRecordings(db, store, now);
}

/** Keeps the recording a form brings, in place of the one the meeting had. */
export async function saveRecording(db: Database, store: FileStore, meetingId: string, request: Request, actor: string, now = new Date()): Promise<SaveProblem | null> {
  const size = Number(request.headers.get('content-length'));
  const boundary = /^multipart\/form-data;.*\bboundary="?([^";,\s]{1,100})"?/i.exec(request.headers.get('content-type') || '')?.[1];
  if (!size || !boundary || !request.body) return 'failed';
  if (size > RECORDING_MAX + AROUND) return 'big';

  // The row goes in first, so a recording that stops halfway is known about and can be deleted.
  const id = `r_${base64url(crypto.getRandomValues(new Uint8Array(12)))}`;
  const key = recordingKey(id);
  await db.prepare('INSERT INTO board_recordings (id, meeting_id, created_at, created_by) VALUES (?, ?, ?, ?)').bind(id, meetingId, stamp(now), actor).run();
  const found = await store
    .put(key, request.body, { httpMetadata: { contentType: 'application/octet-stream' } })
    .then(() => soundIn(store, key, size, boundary))
    .catch(() => 'failed' as const);
  if (typeof found === 'string') {
    await giveUp(db, store, id, actor, now);
    return found;
  }
  // In one step it becomes the meeting's recording and the one before it stops being that, so two that
  // come in at once can't each delete the other. One that stopped halfway a day ago or more goes too.
  const at = stamp(now);
  const [kept] = await db.batch<{ id: string }>([
    db.prepare('UPDATE board_recordings SET content_type = ?, start = ?, bytes = ?, ready_at = ? WHERE id = ? AND removed_at IS NULL RETURNING id').bind(found.type, found.start, found.bytes, at, id),
    db
      .prepare('UPDATE board_recordings SET removed_at = ?, removed_by = ? WHERE meeting_id = ? AND id <> ? AND ready_at IS NOT NULL AND removed_at IS NULL AND EXISTS (SELECT 1 FROM board_recordings WHERE id = ? AND removed_at IS NULL)')
      .bind(at, actor, meetingId, id, id),
    db.prepare('UPDATE board_recordings SET removed_at = ?, removed_by = ? WHERE ready_at IS NULL AND removed_at IS NULL AND created_at < ?').bind(at, actor, stamp(new Date(now.getTime() - DAY))),
  ]);
  if (!kept.results.length) {
    // Someone deleted the meeting's recording, or the board's approval was recorded, while this one came in.
    await giveUp(db, store, id, actor, now);
    return 'failed';
  }
  await clearRecordings(db, store, now);
  return null;
}

/** The stretch a player asks for with "bytes=100-199", "bytes=100-" or "bytes=-100". Null for all of it. */
export function rangeOf(header: string | null, size: number): { from: number; to: number } | 'outside' | null {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() || '');
  if (!m || (!m[1] && !m[2])) return null;
  const from = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const to = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (from >= size) return 'outside';
  return to < from ? null : { from, to };
}

/** Sends the sound, or the stretch of it a player asks for: moving to a time in a recording takes only that part. */
export async function playRecording(store: FileStore, r: RecordingRow, range: string | null, headers: Record<string, string>): Promise<Response | null> {
  const part = rangeOf(range, r.bytes);
  if (part === 'outside') return new Response(null, { status: 416, headers: { ...headers, 'content-range': `bytes */${r.bytes}` } });
  const { from, to } = part ?? { from: 0, to: r.bytes - 1 };
  const length = to - from + 1;
  const object = await store.get(recordingKey(r.id), { range: { offset: r.start + from, length } });
  if (!object) return null;
  return new Response(object.body, {
    status: part ? 206 : 200,
    headers: {
      ...headers,
      'content-type': r.content_type,
      'content-length': String(length),
      'content-disposition': 'inline',
      'accept-ranges': 'bytes',
      ...(part ? { 'content-range': `bytes ${from}-${to}/${r.bytes}` } : {}),
    },
  });
}
