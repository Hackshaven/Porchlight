// The staff pages for the board's mail (docs/mail.md): the list of conversations, one conversation, and a
// page to write from. A message shows with the formatting the site keeps (src/mail-format.ts), or as plain
// words. Its own HTML and its pictures aren't used, since those can tell a sender that someone looked.

import type { BoardItem } from './board.ts';
import { meetingHref } from './board.ts';
import {
  addressOf, answerTo, holdsOffice, isMailAdmin, mayManage, officeOf, othersOn, type MailCopy, type MailEvent, type MailMessage, type MailShow, type MailThread, type ThreadRow,
} from './mail.ts';
import { pageHtml } from './mail-format.ts';
import { TO_MAX, TRYING, whyNot } from './mail-out.ts';
import { ownWords } from './mail-words.ts';
import { escapeHtml as e } from './markdown.ts';
import type { MailFile } from './mime.ts';
import { clip, projectHref } from './pages-board.ts';
import { deskHead } from './pages-forms.ts';
import { placeSelect } from './pages-intake.ts';
import { problemsBox } from './pages-requests.ts';
import { layout } from './render.ts';
import { timeZoneOf } from './requests.ts';
import { opens, type DeskUser } from './roles.ts';
import type { BoardMail, Pack } from './types.ts';

export const MAIL = '/desk/mail';
export const mailHref = (id: number): string => `${MAIL}/${id}`;
export const fileHref = (t: number, m: number, n: number): string => `${MAIL}/${t}/m/${m}/f/${n}`;
export const originalHref = (t: number, m: number): string => `${MAIL}/${t}/m/${m}/original`;
/** The most words someone may write on the page. */
export const WRITE_MAX = 20_000;

const STYLE = `
.maillist{list-style:none;margin:16px 0;padding:0}
.maillist li{display:flex;flex-wrap:wrap;gap:4px 16px;align-items:flex-start;justify-content:space-between;padding:10px 0;border-bottom:1px solid var(--line)}
.maillist li>div{flex:1 1 320px;min-width:0;overflow-wrap:anywhere}.maillist a{display:inline-flex;align-items:center;min-height:44px;font-weight:700}
.maillist small{display:block;color:var(--muted)}.maillist p{margin:0}.tags{display:flex;flex-wrap:wrap;gap:8px}
.find{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end;margin:16px 0}.find label{display:block;font-weight:700;margin-bottom:6px}.find>div{flex:0 1 240px}.find input[type=search]{width:100%;min-height:48px;box-sizing:border-box;padding:10px 12px;border:1px solid var(--muted);border-radius:6px;background:var(--raised);color:var(--ink);font:17px/1.4 var(--body)}
.letter h2{font-size:19px;margin:0}.letter .message{white-space:pre-wrap;overflow-wrap:anywhere;margin:12px 0}.letter .meta{overflow-wrap:anywhere;margin:0}
.letter .rich{white-space:normal}.rich p,.rich ul,.rich ol,.rich pre{margin:0 0 12px}.rich li{margin:4px 0}.rich>:last-child{margin-bottom:0}.rich pre{white-space:pre-wrap;font-size:15px}.rich .big{font-size:1.25em}
.rich h3,.rich h4,.rich h5,.rich h6{margin:20px 0 6px;font-size:19px;line-height:1.3}.rich h4{font-size:17px}.rich h5,.rich h6{font-size:16px}.rich>:first-child{margin-top:0}
.rich blockquote{margin:12px 0;padding:0 0 0 14px;border-left:4px solid var(--line)}.rich hr{border:0;border-top:1px solid var(--line);margin:16px 0}
.rich table{width:auto;border-collapse:collapse}.rich th,.rich td{padding:8px 12px;border:1px solid var(--line);overflow-wrap:normal}
.letter.out{border-left:6px solid var(--brand)}
.enclosed{list-style:none;margin:8px 0 0;padding:0}.enclosed a{display:inline-flex;align-items:center;min-height:44px;overflow-wrap:anywhere}
.beside form{margin:0 0 12px}.beside .stack{margin-top:12px}.beside select{max-width:100%}
.done-by{list-style:none;margin:0;padding:0;font-size:15px}.done-by li{padding:6px 0;border-bottom:1px solid var(--line);overflow-wrap:anywhere}`;

export interface MailContext {
  pack: Pack;
  mail: BoardMail;
  user: DeskUser;
  notice: string;
  today: string;
}

const page = (ctx: MailContext, title: string, inner: string, up: Array<[string, string]> = [[MAIL, 'Mail']], heading = title) =>
  layout(ctx.pack, `${title} · Staff desk`, '/desk', `<main id="content"><div class="wrap">${deskHead(heading, up)}
${ctx.notice ? `<p role="status" class="callout">${e(ctx.notice)}</p>` : ''}${inner}</div></main>`, undefined, STYLE);

/** A day and a time, on the community's clock. */
const whenText = (ctx: MailContext, at: string): string =>
  new Intl.DateTimeFormat('en-US', { timeZone: timeZoneOf(ctx.pack), month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(at));

const button = (href: string, action: string, label: string, look = ' outline', more = '') =>
  `<form method="post" action="${href}">${more}<button class="btn${look}" type="submit" name="action" value="${action}">${label}</button></form>`;

const KEPT: Record<'board' | 'admins', string> = { board: 'Only the board', admins: 'Only administrators' };

export interface ListView {
  rows: ThreadRow[];
  more: boolean;
  show: MailShow;
  office: string;
  q: string;
  page: number;
  /** The addresses whose mail this person can open. */
  offices: string[];
}

export function mailListPage(ctx: MailContext, v: ListView): string {
  const { user, mail } = ctx;
  const own = (user.offices ?? []).filter((o) => mail.offices.some((x) => x.id === o));
  const link = (o: Partial<Pick<ListView, 'show' | 'office' | 'q' | 'page'>>) => {
    const all = { show: v.show, office: v.office, q: v.q, page: 1, ...o };
    const q = new URLSearchParams();
    if (all.show !== 'waiting') q.set('show', all.show);
    if (all.office) q.set('office', all.office);
    if (all.q) q.set('q', all.q);
    if (all.page > 1) q.set('page', String(all.page));
    return e(`${MAIL}${q.size ? `?${q}` : ''}`);
  };
  const tab = (show: MailShow, name: string) => `<li><a href="${link({ show })}"${v.show === show ? ' aria-current="true"' : ''}>${name}</a></li>`;
  const row = (r: ThreadRow) => {
    const said = ownWords(r.text).replace(/\s+/g, ' ');
    const tags = [
      r.failed ? '<span class="badge owner">Not sent</span>' : '',
      r.spam_at ? '<span class="badge owner">Spam</span>' : r.waits ? '<span class="badge">Waiting</span>' : '',
      r.kept_to ? `<span class="badge owner">${KEPT[r.kept_to]}</span>` : '',
    ].join('');
    return `<li><div><a href="${mailHref(r.id)}">${e(r.subject)}</a><p>${r.direction === 'out' ? `${r.sent_by === user.who ? 'You' : 'The board'} wrote: ` : ''}${e(clip(said, 160))}</p><small>${e(r.who)} · ${e(officeOf(mail, r.office).name)} · ${e(whenText(ctx, r.last_at))}${r.messages > 1 ? ` · ${r.messages} emails` : ''}</small></div><span class="tags">${tags}</span></li>`;
  };
  const none = v.q ? 'No email matches that.' : v.show === 'waiting' ? 'No email is waiting for an answer.' : v.show === 'spam' ? 'No email is marked as spam.' : 'No email yet.';
  const about = own.length
    ? `<p>You hold ${own.map((o) => `<strong>${e(addressOf(mail, o))}</strong>`).join(' and ')}. A copy of each email comes to ${e(user.who)}. Answer it there, or here.</p>`
    : "<p>You don't hold one of the board's addresses, so you can read this mail and not answer it.</p>";
  const find = `<form class="find" method="get" action="${MAIL}">${v.show !== 'waiting' ? `<input type="hidden" name="show" value="${v.show}">` : ''}
${v.offices.length > 1 ? `<div><label for="office">Address</label><select id="office" name="office"><option value="">All of them</option>${v.offices.map((o) => `<option value="${e(o)}"${o === v.office ? ' selected' : ''}>${e(officeOf(mail, o).name)}</option>`).join('')}</select></div>` : ''}
<div><label for="q">Find</label><input id="q" name="q" type="search" maxlength="100" value="${e(v.q)}"></div><button class="btn outline" type="submit">Find</button></form>`;
  const pages = v.page > 1 || v.more ? `<p>${v.page > 1 ? `<a class="btn outline" href="${link({ page: v.page - 1 })}">Newer</a> ` : ''}${v.more ? `<a class="btn outline" href="${link({ page: v.page + 1 })}">Older</a>` : ''}</p>` : '';
  const write = own.length && user.canAct ? `<p><a class="btn" href="${MAIL}/new">Write an email</a></p>` : '';
  return page(ctx, 'Mail', `<div class="titlebar"><div>${about}</div>${write}</div>
<ul class="seg">${tab('waiting', 'Waiting')}${tab('all', 'All')}${tab('spam', 'Spam')}</ul>${find}
${v.show === 'spam' ? '<p>Email that someone marked as spam. It stays here, and its copies have stopped.</p>' : ''}
${v.rows.length ? `<ul class="maillist">${v.rows.map(row).join('')}</ul>` : `<p>${none}</p>`}${pages}`, []);
}

const size = (f: MailFile): string => {
  const bytes = f.encoding === 'base64' ? (f.length * 3) / 4 : f.length;
  return bytes < 100_000 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1_000_000).toFixed(1)} MB`;
};

export interface ThreadView {
  thread: MailThread;
  messages: MailMessage[];
  copies: MailCopy[];
  events: MailEvent[];
  about: BoardItem | null;
  /** What it can be filed with, or null for someone who doesn't open the board room. */
  places: { projects: BoardItem[]; dates: BoardItem[] } | null;
  /** Keeps one press of Send from sending twice. */
  key: string;
  problems: string[];
  typed: { text: string; others: string[] };
}

function letterCard(ctx: MailContext, t: MailThread, m: MailMessage, copies: MailCopy[], may: boolean): string {
  const own = ownWords(m.text);
  const rest = m.text.length > own.length + 3;
  const out = m.direction === 'out';
  const files = m.files.map((f, i) => ({ f, i })).filter(({ f }) => f.at >= 0 && !(f.inline && f.type.startsWith('image/')));
  const pictures = m.files.map((f, i) => ({ f, i })).filter(({ f }) => f.at >= 0 && f.inline && f.type.startsWith('image/'));
  const link = ({ f, i }: { f: MailFile; i: number }) => `<li><a href="${fileHref(t.id, m.id, i)}">${e(f.name)}</a> <small>${size(f)}</small></li>`;
  const state = !out || m.sent_at ? '' : m.error || (m.tried_at && Date.now() - Date.parse(m.tried_at) > TRYING * 60_000)
    ? `<p class="callout"><strong>${m.error ? 'This was not sent.' : 'This may not have been sent.'}</strong> ${e(whyNot(m.error || 'stopped'))}</p>${may ? button(mailHref(t.id), 'again', 'Send it again', ' outline', `<input type="hidden" name="message" value="${m.id}">`) : ''}`
    : '<p class="callout">This is being sent now. Open this page again in a minute to see that it went.</p>';
  const careful = m.trusted === 0 ? `<p class="callout"><strong>This may not really be from ${e(m.sender_email)}.</strong> Check with them another way before you pay, send or open anything.</p>` : '';
  const got = copies.filter((c) => c.message_id === m.id).map((c) => `${e(c.email)}${c.ok ? '' : c.error ? ` (it didn't go out: ${e(c.error)})` : ' (on its way)'}`);
  const people = [
    `To: ${m.to.map(e).join(', ') || 'nobody named'}`,
    ...(m.cc.length ? [`Cc: ${m.cc.map(e).join(', ')}`] : []),
    ...(m.reply_to ? [`Answers go to: ${e(m.reply_to)}`] : []),
  ].join('<br>');
  return `<article class="card letter${out ? ' out' : ''}" id="m-${m.id}" aria-labelledby="h-m-${m.id}"><h2 id="h-m-${m.id}">${e(m.sender)}</h2>
<p class="meta">${out ? `Wrote as ${e(m.sender_email)}, signed in as ${e(m.sent_by || '')}` : e(m.sender_email)} · ${e(whenText(ctx, m.at))}<br>${people}</p>
${careful}${state}${m.html ? `<div class="message rich">${pageHtml(m.html, m.trusted !== 0 && !t.spam_at)}</div>` : `<p class="message">${e(own) || '<em>No words.</em>'}</p>`}
${m.html === '' ? `<p class="meta">${out ? "This went out as plain words. The site couldn't match its formatting to them, so it left the formatting out." : "This email's formatting isn't shown here. The original has it."}</p>` : ''}
${rest ? `<details><summary>The whole email</summary><p class="message">${e(m.text)}</p></details>` : ''}
${m.cut ? '<p class="meta">This is not all of it. The original has the rest.</p>' : ''}
${files.length ? `<ul class="enclosed" aria-label="Files">${files.map(link).join('')}</ul>` : ''}
${pictures.length ? `<details><summary>${pictures.length === 1 ? '1 picture' : `${pictures.length} pictures`} from inside the email</summary><ul class="enclosed">${pictures.map(link).join('')}</ul></details>` : ''}
${m.stored || got.length ? `<details><summary>About this email</summary>${got.length ? `<p class="meta">Copies: ${got.join(', ')}</p>` : ''}${m.stored ? `<ul class="enclosed"><li><a href="${originalHref(t.id, m.id)}">The email as it came</a> <small>Opens in a mail app</small></li></ul>` : ''}</details>` : ''}</article>`;
}

const EVENTS: Record<string, (detail: string) => string> = {
  'mail:open': () => 'opened it',
  'mail:done': () => 'marked it done',
  'mail:back': () => 'put it back in Waiting',
  'mail:spam': () => 'marked it as spam',
  'mail:not-spam': () => "said it isn't spam",
  'mail:keep': (d) => (d === 'everyone' ? 'opened it to everyone who holds the address' : d === 'admins' ? 'kept it to administrators' : 'kept it to the board'),
  'mail:file': (d) => (d === 'nothing' ? "took it off what it was filed with" : `filed it with ${d}`),
};

export function threadPage(ctx: MailContext, v: ThreadView): string {
  const { user, mail, pack } = ctx;
  const t = v.thread;
  const here = mailHref(t.id);
  const own = addressOf(mail, t.office);
  const manage = mayManage(user, t);
  const holds = holdsOffice(user, t.office);
  const last = [...v.messages].reverse().find((m) => m.direction === 'in') ?? v.messages[v.messages.length - 1];
  const to = answerTo(mail, t.office, last);
  const others = othersOn(mail, t.office, last);
  const answer = !holds
    ? `<p class="card">Only someone who holds ${e(own)} can answer.</p>`
    : !user.canAct || t.spam_at
      ? ''
      : `<section aria-labelledby="h-answer"><h2 id="h-answer">Answer</h2>
<form class="stack" method="post" action="${here}"><input type="hidden" name="key" value="${e(v.key)}"><input type="hidden" name="answers" value="${last.id}">
<p style="margin:0">To <strong>${e(to.join(', ') || 'nobody')}</strong>, from ${e(own)}</p>
${others.length ? `<fieldset><legend>Also send it to</legend>${others.map((a) => `<label class="radio"><input type="checkbox" name="others" value="${e(a)}"${v.typed.others.includes(a) ? ' checked' : ''}> ${e(a)}</label>`).join('')}</fieldset>` : ''}
<div><label for="text">Your answer <span class="hint">Your name and the address go with it. Your own email address doesn't.</span></label><textarea id="text" name="text" maxlength="${WRITE_MAX}" required style="min-height:180px">\n${e(v.typed.text)}</textarea></div>
<div><button class="btn" type="submit" name="action" value="answer">Send</button></div></form></section>`;
  const admin = isMailAdmin(user);
  const board = opens(user, 'mail');
  const kept = t.kept_to === 'admins' ? 'Only administrators can open this.' : t.kept_to === 'board' ? 'Whoever opens Board mail can open this. Someone who only holds the address can\'t.' : `Whoever holds ${own} can open this, and so can everyone whose role opens Board mail.`;
  const choice = (value: string, label: string) => `<option value="${value}"${(t.kept_to ?? '') === value ? ' selected' : ''}>${label}</option>`;
  const keep = manage && board && (admin || t.kept_to !== 'admins')
    ? `<form method="post" action="${here}" class="stack"><div><label for="kept">Who can open it</label><select id="kept" name="kept">${choice('', 'Whoever holds the address, and the board')}${choice('board', 'The board only')}${admin ? choice('admins', 'Administrators only') : ''}</select></div><div><button class="btn outline" type="submit" name="action" value="keep">Save</button></div></form>`
    : '';
  const filed = v.about ? `<p>Filed with <a href="${v.about.kind === 'project' ? projectHref(v.about.id) : e(meetingHref(v.about))}">${e(v.about.title)}</a>.</p>` : '';
  const file = manage && v.places
    ? `<form method="post" action="${here}" class="stack"><div><label for="about">${t.about_id ? 'File it somewhere else' : 'File it with a project or meeting'}</label>${placeSelect(pack, ctx, 'about', v.places.projects, v.places.dates, t.about_id ? `${t.about_kind}:${t.about_id}` : '')}</div><div><button class="btn outline" type="submit" name="action" value="file">File it</button></div></form>${t.about_id ? button(here, 'unfile', 'Take it off') : ''}`
    : '';
  const side = [
    manage && !t.spam_at ? `<section class="card" aria-labelledby="h-state"><h2 id="h-state" style="font-size:21px">${t.waits ? 'Waiting for an answer' : 'Done'}</h2>${t.waits ? `<p>Sending an answer marks it done too.</p>${button(here, 'done', 'Mark it done')}` : button(here, 'back', 'Put it back in Waiting')}</section>` : '',
    filed || file ? `<section class="card" aria-labelledby="h-filed"><h2 id="h-filed" style="font-size:21px">Filed with</h2>${filed}${file}</section>` : '',
    `<section class="card" aria-labelledby="h-who"><h2 id="h-who" style="font-size:21px">Who can open this</h2><p>${e(kept)}</p>${keep}</section>`,
    manage ? `<section class="card" aria-labelledby="h-spam"><h2 id="h-spam" style="font-size:21px">Spam</h2>${t.spam_at ? `<p>Marked as spam. Nothing more from this conversation is sent on.</p>${button(here, 'not-spam', "It isn't spam")}` : `<p>It leaves the lists, and its copies stop. It's never deleted.</p>${button(here, 'spam', 'Mark it as spam')}`}</section>` : '',
  ].join('');
  const history = v.events.length
    ? `<details><summary>What people did here</summary><ul class="done-by">${v.events.map((x) => `<li>${e(x.actor)} ${e((EVENTS[x.action] ?? (() => x.action))(x.target.split(': ').slice(1).join(': ')))}, ${e(whenText(ctx, x.at))}</li>`).join('')}</ul></details>`
    : '';
  const badges = `<p>${t.spam_at ? '<span class="badge owner">Spam</span> ' : ''}${t.kept_to ? `<span class="badge owner">${KEPT[t.kept_to]}</span> ` : ''}${e(own)} and ${e(t.who)}</p>`;
  return page(ctx, t.subject, `${badges}${problemsBox(v.problems)}<div class="cols" style="margin-top:16px"><div>${v.messages.map((m) => letterCard(ctx, t, m, v.copies, holds && user.canAct)).join('')}${answer}</div><aside class="beside">${side}${history}</aside></div>`);
}

export interface WriteText {
  office: string;
  to: string;
  cc: string;
  subject: string;
  text: string;
}

export function writePage(ctx: MailContext, t: WriteText, key: string, problems: string[]): string {
  const { mail, user } = ctx;
  const own = (user.offices ?? []).filter((o) => mail.offices.some((x) => x.id === o));
  if (!own.length || !user.canAct) return page(ctx, 'Write an email', "<p>Only someone who holds one of the board's addresses can write from it. An administrator gives them out on the Accounts page.</p>");
  const from = own.length === 1
    ? `<input type="hidden" name="office" value="${e(own[0])}"><p style="margin:0">From <strong>${e(addressOf(mail, own[0]))}</strong></p>`
    : `<div><label for="office">From</label><select id="office" name="office">${own.map((o) => `<option value="${e(o)}"${o === t.office ? ' selected' : ''}>${e(addressOf(mail, o))}</option>`).join('')}</select></div>`;
  return page(ctx, 'Write an email', `<p>You can do this in your own mail app too. Write to ${e(addressOf(mail, own[0]))}, and put who it's for on the first line, such as "To: name@example.org".</p>${problemsBox(problems)}
<form class="stack" method="post" action="${MAIL}/new"><input type="hidden" name="key" value="${e(key)}">${from}
<div><label for="to">To <span class="hint">One address, or a few with commas between them. Up to ${TO_MAX} with the Cc line.</span></label><input id="to" name="to" type="text" inputmode="email" autocomplete="off" maxlength="2000" required value="${e(t.to)}"></div>
<div><label for="cc">Cc <span class="hint">Optional.</span></label><input id="cc" name="cc" type="text" inputmode="email" autocomplete="off" maxlength="2000" value="${e(t.cc)}"></div>
<div><label for="subject">Subject</label><input id="subject" name="subject" type="text" maxlength="200" required value="${e(t.subject)}"></div>
<div><label for="text">Your email <span class="hint">Your name and the address go with it. Your own email address doesn't.</span></label><textarea id="text" name="text" maxlength="${WRITE_MAX}" required style="min-height:240px">\n${e(t.text)}</textarea></div>
<div><button class="btn" type="submit">Send</button></div></form>`);
}

/** The board's mail filed with a project or meeting, for its page. */
export function mailSection(threads: MailThread[], showDay: (at: string) => string): string {
  if (!threads.length) return '';
  return `<section aria-labelledby="h-mail"><h2 id="h-mail">Board mail</h2><ul class="dates">${threads.map((t) => `<li><time datetime="${e(t.last_at)}">${e(showDay(t.last_at))}</time><div><a href="${mailHref(t.id)}">${e(t.subject)}</a><small>With ${e(t.who)}</small></div></li>`).join('')}</ul></section>`;
}
