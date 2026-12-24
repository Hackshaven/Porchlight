// The board room's addresses for a meeting's recording (docs/minutes.md). They come before the rest
// because a recording is too big to read as a form.

import type { BoardHttp } from './board-routes.ts';
import { getItem, isMeeting, meetingHref } from './board.ts';
import type { Database } from './db.ts';
import type { BoardContext } from './pages-board.ts';
import { RECORDINGS } from './pages-recordings.ts';
import { clearRecordings, findRecording, removeRecording, saveRecording } from './recordings.ts';
import type { Pack } from './types.ts';

/** Answers a recording's address. Null when the path isn't one. */
export async function recordingRoutes(request: Request, url: URL, path: string, db: Database, pack: Pack, ctx: BoardContext, http: BoardHttp, now: Date): Promise<Response | null> {
  if (!path.startsWith(`${RECORDINGS}/`)) return null;
  // Nothing private can be taken out of a recording, so a read-only viewer doesn't get it.
  if (!http.files || !ctx.canAct) return http.notFound();
  const what = path.slice(RECORDINGS.length + 1);
  if (request.method !== 'POST') {
    const recording = /^r_[A-Za-z0-9_-]{16}$/.test(what) ? await findRecording(db, what) : null;
    return recording ? http.play(recording, request.headers.get('range')) : http.notFound();
  }
  const meeting = await getItem(db, 'date', (url.searchParams.get('meeting') || '').slice(0, 60));
  if (!meeting?.on_date || !isMeeting(pack, meeting)) return http.notFound();
  const back = (state: string) => http.redirect(`${meetingHref(meeting)}?recording=${state}#h-recording`);
  if (what === 'new') return back((await saveRecording(db, http.files, meeting.id, request, ctx.staff, now)) || 'added');
  if (what === 'remove') {
    await removeRecording(db, http.files, meeting.id, ctx.staff, now);
    return back('removed');
  }
  if (what === 'clear') {
    await clearRecordings(db, http.files, now);
    return back('cleared');
  }
  return http.notFound();
}
