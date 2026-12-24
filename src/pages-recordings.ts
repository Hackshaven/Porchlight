// The recording of a meeting on the board room's pages: adding it, playing it, deleting it.
// See docs/minutes.md.

import type { Pack } from './types.ts';
import { meetingHref, type BoardItem } from './board.ts';
import { escapeHtml as e } from './markdown.ts';
import { problemsBox, type BoardContext } from './pages-board.ts';
import { stampText } from './pages-requests.ts';
import { AUDIO_ACCEPT, RECORDING_MAX, SAVE_PROBLEMS, type RecordingRow, type SaveProblem } from './recordings.ts';
import { clock } from './transcript.ts';

export const RECORDINGS = '/desk/board/recordings';
export const RECORDING_STYLE = '\naudio{display:block;width:100%;max-width:460px;min-height:48px;margin:8px 0 12px}\n';
export const recordingSpot = (m: BoardItem) => `${meetingHref(m)}#h-recording`;

/** A player that starts at a time in the recording, in seconds. Nothing loads until someone presses play. */
export function player(r: RecordingRow, at = 0): string {
  // A second or two early, so the first word isn't cut off.
  const from = Math.max(0, at - 2);
  return `<audio controls preload="none" src="${RECORDINGS}/${r.id}${from ? `#t=${from}` : ''}" aria-label="The recording${at ? ` from ${clock(at)}` : ''}"></audio>`;
}

const size = (bytes: number) => (bytes < 1_000_000 ? 'Under 1 MB' : `${Math.round(bytes / 1_000_000)} MB`);

/** The meeting page's part about its recording. `left` says that the sound of a deleted one may still be in storage. Only people who can change the board room get it. */
export function recordingSection(pack: Pack, ctx: BoardContext, m: BoardItem, r: RecordingRow | null, left: boolean, state = ''): string {
  if (!ctx.canAct || m.on_date! > ctx.today) return '';
  const to = (what: string) => `${RECORDINGS}/${what}?meeting=${encodeURIComponent(m.id)}`;
  const problem = Object.hasOwn(SAVE_PROBLEMS, state) ? SAVE_PROBLEMS[state as SaveProblem] : '';
  const form = `<form method="post" action="${e(to('new'))}" enctype="multipart/form-data" class="stack">
<div><label for="r-file">${r ? 'The new recording' : 'The recording'}<span class="hint">MP3, M4A, WAV or Ogg, up to ${RECORDING_MAX / 1_000_000} MB. MP3 is the safest choice for every phone and computer.</span></label><input id="r-file" name="recording" type="file" accept="${AUDIO_ACCEPT}" required></div>
<p>It plays just as it was recorded: names and private talk can't be taken out here. If the meeting had a closed session, silence that part first. Cutting it out would put the times after it off.</p>
<div><button class="btn" type="submit">${r ? 'Replace it' : 'Add the recording'}</button></div><p class="meta">An hour can take a minute or two to send. Keep this page open until it comes back.</p></form>`;
  const kept = r
    ? `${player(r)}<p class="meta">${size(r.bytes)}. Added by ${e(r.created_by)} ${e(stampText(pack, r.created_at))}. Anyone who can make changes in the board room can play it. It's deleted when the board's approval of the minutes is recorded.</p>
<details${problem ? ' open' : ''}><summary>Replace the recording</summary>${form}</details>
<details><summary>Delete the recording</summary><form method="post" action="${e(to('remove'))}"><p>It's deleted for good. The transcript and the minutes stay.</p><button class="btn outline" type="submit">Delete the recording</button></form></details>`
    : `<p>Add it, and whoever checks the minutes can play the part behind each note. Anyone who can make changes in the board room can play it, and it's deleted when the board's approval of the minutes is recorded.</p><details${problem ? ' open' : ''}><summary>Add the recording</summary>${form}</details>`;
  const notice = state === 'added' ? '<p role="status" class="callout">The recording is added.</p>' : (state === 'removed' || state === 'cleared') && !left ? '<p role="status" class="callout">The recording is deleted.</p>' : '';
  const still = left
    ? `<div role="status" class="callout"><p>A recording that was deleted or replaced may still be in storage. Nobody can play it here.</p><form method="post" action="${e(to('clear'))}"><button class="btn outline" type="submit">Try to delete it again</button></form></div>`
    : '';
  return `<section aria-labelledby="h-recording"><h2 id="h-recording">The recording</h2>${notice}${problemsBox(problem ? [problem] : [])}${still}${kept}</section>`;
}
