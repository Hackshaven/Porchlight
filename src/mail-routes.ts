// The addresses for the board's mail on the staff desk: /desk/mail, a page for each conversation, and one
// to write from. index.ts checks the staff sign-in first. Everyone who holds one of the board's addresses
// gets here, whatever their role, so each page checks what they may open.

import { getItem, listItems, type BoardItem } from './board.ts';
import type { AnswerHttp } from './answer-routes.ts';
import { today } from './clocks.ts';
import {
  answerTo, copiesIn, fileThread, getMessage, getThread, holdersOf, holdsOffice, isMailAdmin, keepTo, listThreads, MAIL_SHOWS, mayManage, mayRead, messagesIn, newMailToken, noteOpened, othersOn, setSpam, setWaits,
  threadEvents, type MailMessage, type MailShow, type MailThread,
} from './mail.ts';
import { sendOn, TO_MAX, writeOut, type MailSite } from './mail-out.ts';
import { addressesIn, oneLine, plainSubject } from './mail-words.ts';
import { unpackFile } from './mime.ts';
import { readPlace } from './intake.ts';
import { MAIL, mailHref, mailListPage, threadPage, WRITE_MAX, writePage, type WriteText } from './pages-mail.ts';
import { timeZoneOf } from './requests.ts';
import { opens, type DeskUser } from './roles.ts';

export interface MailHttp extends Pick<AnswerHttp, 'page' | 'redirect' | 'refused' | 'readForm' | 'notFound'> {
  /** Sends a file to save, never to open in the page. */
  save(body: Uint8Array | ReadableStream, name: string, type: string): Response;
  /** Said in place of a file when this site keeps none, as in the demo. */
  filesOff: string;
}

const ONE = /^\/desk\/mail\/(\d{1,9})(?:\/m\/(\d{1,9})\/(original|f\/(\d{1,3})))?$/;
const KEY = /^[a-z2-7]{20}$/;

const NOTICES: Record<string, string> = {
  sent: 'Sent.',
  'not-sent': "It's kept here, and it was not sent. The reason is beside it.",
  done: 'Marked done.',
  back: 'Back in Waiting.',
  filed: 'Filed.',
  unfiled: 'Taken off.',
  kept: 'Saved.',
  spam: "Marked as spam. It's in the Spam list now.",
  'not-spam': "Not spam any more. It's back in the lists.",
};

const str = (form: FormData, name: string) => String(form.get(name) ?? '');

export async function mailRoutes(request: Request, url: URL, path: string, site: MailSite, user: DeskUser, http: MailHttp, now = new Date()): Promise<Response> {
  const { db, mail, pack } = site;
  const isPost = request.method === 'POST';
  const did = url.searchParams.get('did') || '';
  const ctx = { pack, mail, user, notice: !isPost && Object.hasOwn(NOTICES, did) ? NOTICES[did] : '', today: today(timeZoneOf(pack), now) };

  if (path === MAIL) {
    if (isPost) return http.refused(405, 'Nothing to send here.');
    const asked = url.searchParams.get('show') as MailShow;
    const show = MAIL_SHOWS.includes(asked) ? asked : 'waiting';
    const offices = opens(user, 'mail') ? mail.offices.map((o) => o.id) : (user.offices ?? []);
    const office = offices.find((o) => o === url.searchParams.get('office')) ?? '';
    const q = (url.searchParams.get('q') || '').trim().slice(0, 100);
    const page = Math.min(Math.max(Number(url.searchParams.get('page')) || 1, 1), 500) | 0;
    return http.page(mailListPage(ctx, { ...(await listThreads(db, user, { show, office, q, page })), show, office, q, page, offices }));
  }

  if (path === `${MAIL}/new`) {
    if (!isPost) return http.page(writePage(ctx, { office: url.searchParams.get('office') || '', to: '', cc: '', subject: '', text: '' }, newMailToken(), []));
    const form = await http.readForm(request, 200_000);
    if (!form) return http.refused(400, 'That form could not be read.');
    const t: WriteText = { office: str(form, 'office'), to: str(form, 'to').slice(0, 2000), cc: str(form, 'cc').slice(0, 2000), subject: str(form, 'subject'), text: str(form, 'text').replace(/\r\n?/g, '\n').trim() };
    const name = await nameFor(site, user, t.office);
    if (!name) return http.refused(403, "You don't hold that address now, so nothing was sent.");
    const to = addressesIn(t.to);
    const cc = addressesIn(t.cc);
    const problems = [
      ...problemsWith(t.text, [...to.good, ...cc.good]),
      ...(!to.good.length ? ['Say who it goes to, such as name@example.org.'] : []),
      ...([...to.bad, ...cc.bad].length ? [`This isn't a whole email address: ${[...to.bad, ...cc.bad].join(', ')}.`] : []),
      ...(!oneLine(t.subject, 200) ? ['Give it a subject.'] : []),
    ];
    const key = str(form, 'key');
    if (!KEY.test(key)) return http.refused(400, 'That form could not be read.');
    if (problems.length) return http.page(writePage(ctx, t, key, problems), 422);
    return send(site, http, { office: t.office, thread: null, answers: null, to: to.good, cc: cc.good.filter((a) => !to.good.includes(a)), subject: oneLine(t.subject, 200), text: t.text, by: user.who, name, key: `page:${user.who}:${key}` }, now);
  }

  const m = ONE.exec(path);
  const thread = m && (await getThread(db, Number(m[1])));
  // Someone who may not open it is told the same as when there's no such conversation.
  if (!m || !thread || !mayRead(user, thread)) return http.notFound();
  if (m[2]) {
    const letter = await getMessage(db, Number(m[2]));
    if (isPost || !letter || letter.thread_id !== thread.id || !letter.stored) return http.notFound();
    return file(site, http, letter, m[4] === undefined ? null : Number(m[4]));
  }
  if (!isPost) {
    await noteOpened(db, thread, user, now);
    return show(site, http, ctx, thread, newMailToken());
  }

  const form = await http.readForm(request, 200_000);
  if (!form) return http.refused(400, 'That form could not be read.');
  const action = str(form, 'action');
  const here = mailHref(thread.id);
  if (action === 'answer' || action === 'again') {
    const name = await nameFor(site, user, thread.office);
    if (!name || !holdsOffice(user, thread.office)) return http.refused(403, "You don't hold that address now, so nothing was sent.");
    if (action === 'again') {
      const letter = await getMessage(db, Number(str(form, 'message')) || 0);
      if (!letter || letter.thread_id !== thread.id || letter.direction !== 'out') return http.notFound();
      return http.redirect(`${here}?did=${(await sendOn(site, letter.id, now)).error ? 'not-sent' : 'sent'}#m-${letter.id}`);
    }
    const letter = await getMessage(db, Number(str(form, 'answers')) || 0);
    const key = str(form, 'key');
    if (!letter || letter.thread_id !== thread.id || !KEY.test(key)) return http.refused(400, 'That form could not be read.');
    const text = str(form, 'text').replace(/\r\n?/g, '\n').trim();
    const may = othersOn(mail, thread.office, letter);
    const cc = form.getAll('others').map(String).filter((a) => may.includes(a));
    const to = answerTo(mail, thread.office, letter);
    const problems = [...problemsWith(text, [...to, ...cc]), ...(!to.length ? ['This conversation names nobody to answer. Write a new email instead.'] : [])];
    if (problems.length) return show(site, http, ctx, thread, key, problems, { text, others: cc });
    return send(site, http, { office: thread.office, thread, answers: letter, to, cc, subject: `Re: ${plainSubject(letter.subject)}`, text, by: user.who, name, key: `page:${user.who}:${key}` }, now);
  }
  if (!mayManage(user, thread)) return http.refused(403, 'Your role can read this conversation but not change anything about it.');
  switch (action) {
    case 'done':
    case 'back':
      await setWaits(db, thread.id, action === 'back', user.who, now);
      return http.redirect(`${here}?did=${action}`);
    case 'spam':
    case 'not-spam':
      await setSpam(db, thread.id, action === 'spam', user.who, now);
      return http.redirect(`${here}?did=${action}`);
    case 'keep': {
      const kept = str(form, 'kept');
      if (!['', 'board', 'admins'].includes(kept)) return http.refused(400, 'Unknown choice.');
      // Someone whose role doesn't open the mail would shut themself out, and only administrators seal or unseal.
      if (!opens(user, 'mail') || ((kept === 'admins' || thread.kept_to === 'admins') && !isMailAdmin(user))) return http.refused(403, 'Your role can\'t change who opens this conversation.');
      await keepTo(db, thread.id, (kept || null) as MailThread['kept_to'], user.who, now);
      return http.redirect(`${here}?did=kept`);
    }
    case 'file':
    case 'unfile': {
      if (!opens(user, 'board')) return http.refused(403, "Your role doesn't open the board room.");
      const about = action === 'file' ? await readPlace(db, str(form, 'about')) : null;
      if (action === 'file' && !about) return show(site, http, ctx, thread, newMailToken(), ['Choose a project or a meeting to file it with.']);
      await fileThread(db, thread.id, about, user.who, now);
      return http.redirect(`${here}?did=${action}d`);
    }
  }
  return http.refused(400, 'Unknown action.');
}

/** The name on what someone sends from an address, or null when they don't hold it now. */
async function nameFor(site: MailSite, user: DeskUser, office: string): Promise<string | null> {
  if (!site.mail.offices.some((o) => o.id === office)) return null;
  return (await holdersOf(site.db)).find((h) => h.office === office && h.email === user.who)?.name ?? null;
}

const problemsWith = (text: string, people: string[]): string[] => [
  ...(!text ? ['Write something first.'] : text.length > WRITE_MAX ? [`Keep it to ${WRITE_MAX.toLocaleString('en-US')} letters.`] : []),
  ...(people.length > TO_MAX ? [`One email can go to ${TO_MAX} people at most.`] : []),
];

async function send(site: MailSite, http: MailHttp, o: Parameters<typeof writeOut>[1], now: Date): Promise<Response> {
  const out = await writeOut(site, o, now);
  const { error } = await sendOn(site, out.id, now);
  // A second press of the button finds the first one's email, sent or on its way.
  const went = !error || (error === 'busy' && !(await getMessage(site.db, out.id))?.error);
  return http.redirect(`${mailHref(out.thread)}?did=${went ? 'sent' : 'not-sent'}#m-${out.id}`);
}

async function show(site: MailSite, http: MailHttp, ctx: Parameters<typeof threadPage>[0], thread: MailThread, key: string, problems: string[] = [], typed = { text: '', others: [] as string[] }): Promise<Response> {
  const { db } = site;
  const inBoard = Boolean(site.pack.board) && opens(ctx.user, 'board');
  const [messages, copies, events] = await Promise.all([messagesIn(db, thread.id), copiesIn(db, thread.id), threadEvents(db, thread.id)]);
  const about: BoardItem | null = inBoard && thread.about_kind && thread.about_id ? await getItem(db, thread.about_kind, thread.about_id) : null;
  const places = inBoard && mayManage(ctx.user, thread) ? { projects: await listItems(db, 'project'), dates: await listItems(db, 'date') } : null;
  return http.page(threadPage(ctx, { thread, messages, copies, events, about, places, key, problems, typed }), problems.length ? 422 : 200);
}

/** A file from a stored message, or the whole message when `n` is null. */
async function file(site: MailSite, http: MailHttp, m: MailMessage, n: number | null): Promise<Response> {
  if (!site.files) return http.refused(404, http.filesOff || 'This site keeps no files.');
  if (n === null) {
    const whole = await site.files.get(m.stored!);
    return whole ? http.save(whole.body, `${plainSubject(m.subject)}.eml`, 'message/rfc822') : http.refused(404, 'File not found.');
  }
  const f = m.files[n];
  const part = f && f.at >= 0 ? await site.files.get(m.stored!, { range: { offset: f.at, length: f.length } }) : null;
  if (!part) return http.refused(404, 'File not found.');
  return http.save(unpackFile(new Uint8Array(await new Response(part.body).arrayBuffer()), f.encoding), f.name, f.type);
}
