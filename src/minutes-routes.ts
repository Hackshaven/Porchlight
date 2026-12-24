// The addresses for the minutes, under /desk/board/minutes. board-routes.ts has read the form and
// checked who's asking before this runs.

import type { Database } from './db.ts';
import type { Pack } from './types.ts';
import type { BoardHttp } from './board-routes.ts';
import { draftFacts, USUAL_WROTE, whoReads } from './drafting.ts';
import { showDate } from './clocks.ts';
import { getItem, isMeeting, listDecisions, listItems, meetingHref, meetingOn, readDate, readTime, type BoardItem } from './board.ts';
import { changeFiled, filedFor, fileTranscript, getFiled, projectIn, transcriptOf, type FiledRow } from './intake.ts';
import { boardNames, readTextFile } from './intake-routes.ts';
import { sameItem } from './management-checks.ts';
import {
  addMinutes, approveMinutes, cleanParts, DETAIL_KEYS, draftMinutes, followUps, getMinutes, listMinutes, meetingFor, minutesOutline, minutesTopics, MINUTES_MAX, namesIn, nameSpeakers, removeMinutes, reopenMinutes, saveMinutes, unnamedSpeakers, withoutPlaces,
  type FollowUp, type MinutesDetails, type MinutesRow,
} from './minutes.ts';
import { CHECK_STEPS, clearCheck, openChecks, type CheckStep } from './minutes-checks.ts';
import { CHECK, PACKET_MAX } from './packets.ts';
import type { BoardContext } from './pages-board.ts';
import {
  canDraftAgain, choosePartsPage, MINUTES, minutesFile, minutesHome, minutesHref, minutesPage, newMinutesPage, writeMinutesPage, type FollowUpLink, type MinutesView, type PartChoice,
} from './pages-minutes.ts';
import { cleanTexts, mayName } from './private-text.ts';
import { field, type PacketAi } from './report-routes.ts';
import { recordingLeft, recordingOf, removeRecording } from './recordings.ts';
import { partsOf, readTranscript, withoutTimes } from './transcript.ts';

const readDetails = (form: FormData): MinutesDetails =>
  Object.fromEntries(DETAIL_KEYS.map((k) => [k, field(form, k).trim().slice(0, k === 'present' || k === 'absent' ? 2000 : 200)])) as unknown as MinutesDetails;

/** "6 to 7:30 PM" as "6 PM". */
const startOf = (time: string) => {
  const t = readTime(time);
  return t ? `${Math.floor(t.start / 60) % 12 || 12}${t.start % 60 ? `:${String(t.start % 60).padStart(2, '0')}` : ''} ${t.start < 720 ? 'AM' : 'PM'}` : time;
};

const filedParts = (f: FiledRow) => partsOf(f.text, true, f.kind === 'recording');

const hasLines = (text: string) => minutesTopics(text).some((t) => t.lines.length);

/** What a new draft starts from: the meeting's own time, the next meeting, and who was at the last one. */
async function startingDetails(db: Database, pack: Pack, meeting: BoardItem): Promise<MinutesDetails> {
  const ahead = (await listItems(db, 'date')).find((d) => d.on_date! > meeting.on_date! && isMeeting(pack, d));
  const last = (await listMinutes(db))[0];
  return {
    time: startOf(meeting.fields.time || ''), place: meeting.fields.place || '', present: last?.details.present || '', absent: '', ended: '',
    next: ahead ? `${showDate(ahead.on_date!)}${ahead.fields.time ? `, ${ahead.fields.time}` : ''}` : '',
  };
}

async function newMinutes(form: FormData | null, url: URL, db: Database, pack: Pack, ctx: BoardContext, http: BoardHttp, ai: PacketAi, now: Date): Promise<Response> {
  const meeting = await getItem(db, 'date', (url.searchParams.get('meeting') || '').slice(0, 60));
  if (!meeting || !meeting.on_date || !isMeeting(pack, meeting)) return http.notFound();
  const projects = await listItems(db, 'project');
  if (url.searchParams.get('by') === 'hand') {
    if (!form) {
      const m = meetingOn(pack, projects, await listItems(db, 'date'), meeting.on_date, true, meeting.id);
      return http.page(writeMinutesPage(pack, ctx, meeting, await startingDetails(db, pack, meeting), minutesOutline(m?.projects || [], await listDecisions(db, { on: meeting.on_date }))));
    }
    const details = readDetails(form);
    const text = field(form, 'text').trim().slice(0, MINUTES_MAX);
    if (!hasLines(text)) return http.page(writeMinutesPage(pack, ctx, meeting, details, text, ['Write at least one line.']), 422);
    return http.redirect(`${minutesHref(await addMinutes(db, { meetingId: meeting.id, details, text, by: 'person' }, ctx.staff, now))}?saved=1`);
  }

  // Emails filed with a meeting aren't a record of what was said at it.
  const filed = (await filedFor(db, 'date', meeting.id)).filter((f) => f.kind !== 'email');
  const last = (await listMinutes(db, meeting.id))[0]?.filed_id;
  const from = Number(url.searchParams.get('from')) || (filed.length === 1 ? filed[0].id : filed.find((f) => f.id === last)?.id || 0);
  if (!form) return http.page(newMinutesPage(pack, ctx, meeting, Boolean(ai.ai), { details: await startingDetails(db, pack, meeting), filed, from }));
  if (!ai.ai) return http.refused(503, "The AI isn't turned on for this site.");
  const details = readDetails(form);
  const names = namesIn(details.present);
  const known = [...(await boardNames(db, pack)), ...names];

  if (field(form, 'step') === 'draft') {
    const speakers: Array<{ name: string; said: string }> = [];
    const who: string[] = [];
    for (let i = 0; form.has(`speaker-${i}`) && i < 12; i++) {
      speakers.push({ name: field(form, `speaker-${i}`), said: '' });
      who.push(field(form, `who-${i}`).replace(/[:\n]/g, ' ').trim().slice(0, 60));
    }
    const parts: PartChoice[] = [];
    for (let i = 0; form.has(`text-${i}`) && i < 500; i++) {
      const at = /^(\d+)-(\d*)$/.exec(field(form, `at-${i}`));
      parts.push({
        page: i + 1, text: field(form, `text-${i}`), ...(at ? { from: Number(at[1]), to: Number(at[2] || at[1]) } : {}),
        removed: 0, closed: Boolean(field(form, `closed-${i}`)), unsure: Boolean(field(form, `unsure-${i}`)), use: form.has(`use-${i}`),
      });
    }
    const fromId = Number(field(form, 'from'));
    const source = filed.some((f) => f.id === fromId) ? await getFiled(db, fromId) : null;
    const called = new Map(speakers.map((s, i) => [s.name, who[i]]));
    const chosen = parts.filter((p) => p.use && p.text.trim());
    // The AI gets the time of each part, not of each line.
    const read = chosen.map((p) => ({ ...p, text: withoutTimes(nameSpeakers(p.text, called)) }));
    const size = read.reduce((n, p) => n + p.text.length, 0);
    const back = (text: string, status = 422) => {
      const said = new Map(unnamedSpeakers(parts).map((s) => [s.name, s.said]));
      return http.page(choosePartsPage(pack, ctx, meeting, details, parts, speakers.map((s) => ({ ...s, said: said.get(s.name) || '' })), names, known, whoReads(ai.ai), source?.id, [text], who), status);
    };
    if (!chosen.length) return back('Tick at least one part.');
    if (size > PACKET_MAX) return back(`That's more than the AI can read at once, by about ${Math.ceil(((size - PACKET_MAX) / size) * chosen.length)} parts. Untick the ones that matter least.`);
    const started = Date.now();
    const { text, ...by } = await draftMinutes(ai.ai, meeting, details, projects, read, { unread: parts.filter((p) => !p.use).map((p) => ({ ...p, text: withoutTimes(p.text) })), named: pack.board?.minutes?.namedVotes });
    ai.log({ event: 'minutes', step: text ? 'drafted' : 'failed', parts: chosen.length, characters: size, ...draftFacts(by), ms: Date.now() - started });
    if (!text) return back("The AI didn't answer this time. Try again in a minute, or write the minutes yourself from the meeting's page.", 502);
    // Whoever checks the draft reads the same words, with the names the voices were given. What may be private isn't passed on.
    const said = (list: Array<{ text: string }>) => list.map((p) => nameSpeakers(p.text.trim(), called)).filter(Boolean).join('\n');
    if (source) {
      const shown = cleanParts(filedParts(source), known);
      const edited = shown.length === parts.length && shown.some((p, i) => p.text.trim() !== parts[i].text.trim());
      await changeFiled(db, source.id, (edited && said(parts)) || nameSpeakers(source.text, called));
    }
    const open = chosen.filter((p) => !p.closed);
    const kind = open.some((p) => p.from !== undefined) || readTranscript(said(open)) ? 'recording' : 'notes';
    const filedId = source?.id ?? (await fileTranscript(db, meeting, kind, said(open), ctx.staff, now));
    return http.redirect(`${minutesHref(await addMinutes(db, { meetingId: meeting.id, details, text, by: 'ai', model: by.model, filed: filedId }, ctx.staff, now))}${by.turnedAway ? '?usual=1' : ''}`);
  }

  const pasted = field(form, 'paste');
  const chosenId = Number(field(form, 'from')) || 0;
  const again = (problems: string[]) => http.page(newMinutesPage(pack, ctx, meeting, true, { details, filed, from: chosenId, pasted }, problems), 422);
  const file = await readTextFile(form, 'file');
  const added = file.text || pasted.trim();
  const source = added || !chosenId ? null : await getFiled(db, chosenId);
  const all = source ? filedParts(source) : partsOf(added, true);
  const problems = [
    names.length ? '' : 'List who was there, so their names stay in the draft.',
    file.problem || (added || source?.text ? '' : 'Choose a transcript or notes to draft from, or paste them.'),
  ].filter(Boolean);
  if (problems.length) return again(problems);
  const parts = cleanParts(all, known).map((p) => ({ ...p, use: !p.closed }));
  return http.page(choosePartsPage(pack, ctx, meeting, details, parts, unnamedSpeakers(parts), names, known, whoReads(ai.ai), !added && filed.some((f) => f.id === chosenId) ? chosenId : 0));
}

async function followUpLinks(db: Database, m: MinutesRow, meeting: BoardItem | null): Promise<FollowUpLink[]> {
  const projects = await listItems(db, 'project');
  const day = meetingFor(m, meeting)?.on_date;
  const decisions = day ? await listDecisions(db, { on: day }) : [];
  const plain = (text: string) => text.toLowerCase().replace(/\s+/g, ' ').replace(/[.\s]+$/, '').trim();
  return followUps(m.text).map((l, n) => {
    const motion = l.kind === 'motion';
    // Two motions can differ only by an amount or a building, so close isn't the same.
    const decision = motion ? decisions.find((d) => plain(d.text) === plain(l.text)) : undefined;
    return {
      ...l, n, project: projectIn(l.text, projects) || projectIn(l.topic, projects), decision,
      similar: motion && !decision ? decisions.find((d) => sameItem(d.text, l.text)) : undefined,
    };
  });
}

async function oneMinutes(form: FormData | null, url: URL, id: number, db: Database, pack: Pack, ctx: BoardContext, http: BoardHttp, now: Date, tries = 3): Promise<Response> {
  const m = await getMinutes(db, id);
  if (!m) return http.notFound();
  const item = await getItem(db, 'date', m.meeting_id);
  const meeting = item?.on_date ? item : null;
  const known = [...(await boardNames(db, pack)), ...namesIn(m.details.present)];
  const filed = await transcriptOf(db, m);
  const turns = filed?.kind === 'recording' ? readTranscript(filed.text, true) : null;
  const words = filed && { id: filed.id, turns: turns?.some((t) => t.at !== null) ? turns : null };
  const takesRecording = Boolean(http.files && ctx.canAct);
  const recording = takesRecording ? await recordingOf(db, m.meeting_id) : null;
  const left = takesRecording && (await recordingLeft(db, m.meeting_id));
  const show = async (v: Partial<MinutesView> = {}, status = 200) => {
    const names = cleanTexts([withoutPlaces(m.text)], { known })[0].removed > 0 || mayName(m.text, known);
    return http.page(minutesPage(pack, ctx, m, { meeting, links: await followUpLinks(db, m, meeting), again: canDraftAgain(ctx, await listMinutes(db, m.meeting_id)), names, words, recording, left, takesRecording, ...v }), status);
  };
  const problem = (text: string, status: number, typed?: MinutesView['typed']) => show({ problems: [text], typed }, status);
  if (!form) {
    const has = (k: string) => url.searchParams.has(k);
    return show({ fresh: has('checked') || has('approved'), done: CHECK_STEPS.find((s) => s === url.searchParams.get('done')), notice: has('saved') ? 'Saved as a draft.' : has('open') ? 'Open for a correction.' : has('usual') ? USUAL_WROTE : '' });
  }
  const seen = Number(field(form, 'seen'));
  const action = field(form, 'form-action');
  if (action === 'remove') {
    await removeMinutes(db, id, ctx.staff, now);
    return http.redirect(meeting ? meetingHref(meeting) : MINUTES);
  }
  if (action === 'reopen') {
    await reopenMinutes(db, id, ctx.staff, now);
    return http.redirect(`${minutesHref(id)}?open=1`);
  }
  const stale = 'Someone else changed these minutes while you had them open, so nothing was saved.';
  if (action === 'approve') {
    const on = readDate(field(form, 'on'));
    if (!on || on > ctx.today || (meeting && on < meeting.on_date!)) return problem('Choose the day the board approved them. It has to be between the meeting itself and today.', 422);
    if (!(await approveMinutes(db, id, on, seen, ctx.staff, now))) return problem(`${stale} Read them again before you record the approval.`, 409);
    // If this fails the approval still stands, and the page says the recording may still be kept.
    if (http.files) await removeRecording(db, http.files, m.meeting_id, ctx.staff, now).catch(() => {});
    return http.redirect(`${minutesHref(id)}?approved=1`);
  }
  if (CHECK_STEPS.includes(action as CheckStep)) {
    const step = action as CheckStep;
    const typed = { words: field(form, 'words').slice(0, 4000), who: field(form, 'who'), kind: field(form, 'kind') };
    // What someone typed comes back with every answer that didn't save it, in its card or beside the draft.
    const not = (text: string, status: number, at: number | null) => show({ problems: [text], typedCheck: { ...typed, at, step } }, status);
    if (m.status !== 'draft') return not('Someone already marked these minutes checked, so nothing was changed.', 409, null);
    const line = { at: Number(field(form, 'at')), raw: field(form, 'was'), topic: field(form, 'under'), twin: field(form, 'twin') === '1' };
    const next = clearCheck(m.text, line, seen === m.revision, step, typed);
    if ('problem' in next) return not(next.problem, next.at === null ? 409 : 422, next.at);
    if (!hasLines(next.text)) return not('That would leave the minutes with no lines. Delete them instead, or add a line first.', 422, line.at);
    if (next.text !== m.text && !(await saveMinutes(db, id, { details: m.details, text: next.text }, false, m.revision, ctx.staff, now))) {
      // Someone saved in the moment between. The choice is about one line, so try it on their version.
      return tries > 1 ? oneMinutes(form, url, id, db, pack, ctx, http, now, tries - 1) : not(`${stale} Try again.`, 409, null);
    }
    return http.redirect(`${minutesHref(id)}?done=${step}#h-checks`);
  }
  if (action !== 'save' && action !== 'check') return http.refused(400, 'That form could not be read.');
  // The last step sends no text: it's about the minutes as they are.
  const typed = form.has('text') ? { details: readDetails(form), text: field(form, 'text').trim().slice(0, MINUTES_MAX) } : { details: m.details, text: m.text };
  if (!hasLines(typed.text)) return problem('Write at least one line.', 422, typed);
  const notes = typed.text.match(CHECK)?.length || 0;
  if (action === 'check' && notes) {
    const lines = openChecks(typed.text).length;
    return problem(`${lines} line${lines === 1 ? ' still has' : 's still have'} something to check. Go through ${lines === 1 ? 'it' : 'them'} first.`, 422, form.has('text') ? typed : undefined);
  }
  if (!(await saveMinutes(db, id, typed, action === 'check', seen, ctx.staff, now))) return problem(`${stale} Your wording is still in the box below: compare it with theirs above, then save again.`, 409, typed);
  return http.redirect(`${minutesHref(id)}?${action === 'check' ? 'checked' : 'saved'}=1`);
}

/** Answers a minutes address. Null when the path isn't one. */
export async function minutesRoutes(form: FormData | null, url: URL, path: string, db: Database, pack: Pack, ctx: BoardContext, http: BoardHttp, ai: PacketAi, now: Date): Promise<Response | null> {
  if (path === MINUTES) {
    if (form) return http.refused(405, 'Nothing to send here.');
    const [all, dates, off] = [await listMinutes(db), await listItems(db, 'date'), await listItems(db, 'date', true)];
    const byId = new Map([...off, ...dates].map((d) => [d.id, d]));
    const recent = new Date(now.getTime() - 200 * 86_400_000).toISOString().slice(0, 10);
    const missing = dates.filter((d) => isMeeting(pack, d) && d.on_date! <= ctx.today && d.on_date! >= recent && !all.some((m) => m.meeting_id === d.id)).reverse().slice(0, 4);
    const named = all.map((minutes) => ({ minutes, meeting: meetingFor(minutes, byId.get(minutes.meeting_id) || null) }));
    const day = (m: (typeof named)[number]) => m.meeting?.on_date || '';
    return http.page(minutesHome(pack, ctx, named.sort((a, b) => day(b).localeCompare(day(a)) || b.minutes.id - a.minutes.id), missing));
  }
  if (path === `${MINUTES}/new`) return newMinutes(form, url, db, pack, ctx, http, ai, now);
  const file = /^\/desk\/board\/minutes\/(\d{1,9})\.html$/.exec(path);
  if (file) {
    const m = form ? null : await getMinutes(db, Number(file[1]));
    if (!m) return http.notFound();
    const meeting = await getItem(db, 'date', m.meeting_id);
    return http.download(minutesFile(pack, meeting, m), `minutes-${meetingFor(m, meeting)?.on_date || m.id}${m.status === 'approved' ? '' : '-draft'}.html`, 'text/html; charset=utf-8');
  }
  const one = /^\/desk\/board\/minutes\/(\d{1,9})$/.exec(path);
  return one ? oneMinutes(form, url, Number(one[1]), db, pack, ctx, http, now) : null;
}

/** The motion or action item that "4.2" names in checked minutes, to fill in a decision or a project from. */
export async function fromMinutes(db: Database, ref: string | null): Promise<{ line: FollowUp; minutes: MinutesRow; day: string; projectId: string } | null> {
  const at = /^(\d{1,9})\.(\d{1,3})$/.exec(ref || '');
  const minutes = at ? await getMinutes(db, Number(at[1])) : null;
  const line = minutes && minutes.status !== 'draft' ? followUps(minutes.text)[Number(at![2])] : undefined;
  if (!minutes || !line) return null;
  const projects = await listItems(db, 'project');
  const day = meetingFor(minutes, await getItem(db, 'date', minutes.meeting_id))?.on_date || '';
  return { line, minutes, day, projectId: (projectIn(line.text, projects) || projectIn(line.topic, projects))?.id || '' };
}
