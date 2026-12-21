// Porchlight: the Worker that serves a neighborhood association's site.
// The public "porch" (home page, house explorer, questions, paint colors and the
// community's own pages) comes from the community pack. Requests and the staff desk
// use the records database (D1) and Cloudflare Access.

import packJson from './generated/pack.json' with { type: 'json' };
import type { Pack } from './types.ts';
import type { Database } from './db.ts';
import { customPage, explorer, faq, notFound, paint, porch } from './render.ts';
import { deskUser } from './access.ts';
import {
  addRequesterMessage,
  applyStaffAction,
  clocksFor,
  eventsFor,
  findById,
  findByToken,
  listForDesk,
  parseRequestForm,
  createRequest,
  type StaffAction,
  type Status,
} from './requests.ts';
import { desk, deskRequest, notSetUp, requestForm, staffOnly, trackingMissing, trackingPage } from './pages-requests.ts';
import { getDocument, listDocuments, readPage, searchLibrary } from './library.ts';
import { documentPage, libraryEmpty, libraryHome, pageView } from './pages-library.ts';
import { askLibrary, QUESTION_MAX, type AiBinding } from './ask.ts';
import { askPage } from './pages-ask.ts';
import {
  CODE_MINUTES,
  SESSION_COOKIE,
  SESSION_DAYS,
  SIGNIN_COOKIE,
  cancelSignin,
  checkCode,
  cookie,
  createSession,
  currentPerson,
  endSession,
  linkEmail,
  normalizeEmail,
  pendingEmail,
  readCookie,
  signinEmail,
  startSignin,
  useLink,
  type Mailer,
} from './signin.ts';
import {
  claimRequest,
  getPerson,
  homeLabels,
  homesFor,
  linkHome,
  listPeople,
  ownRequest,
  parseLinkForm,
  requesterSummary,
  requestsFor,
  unlinkHome,
  updateDetails,
} from './homes.ts';
import { SIGNIN_NOTICES, SIGNIN_PROBLEMS, codePage, homePage, linkPage, signinOff, signinPage } from './pages-signin.ts';
import { peopleList, personPage } from './pages-people.ts';

const builtPack = packJson as unknown as Pack;

export interface Env {
  /** The records database. Without it the porch still works; requests show "not turned on". */
  DB?: Database;
  /** Cloudflare Access team address, such as https://example.cloudflareaccess.com */
  ACCESS_TEAM_DOMAIN?: string;
  /** Application Audience (AUD) tag of the Access application in front of the staff desk. */
  ACCESS_AUD?: string;
  /** Comma-separated emails allowed to use the staff desk. */
  STAFF_EMAILS?: string;
  /** Access service token client IDs that may view the desk read-only (debugging during tests). */
  DESK_VIEWER_TOKENS?: string;
  /** Local development only (.dev.vars): act as this staff email on localhost. */
  DEV_STAFF_EMAIL?: string;
  /** Workers AI, for the Ask page. Without it the page says the helper isn't turned on. */
  AI?: AiBinding;
  /** The Workers AI model for the Ask page. Defaults to DEFAULT_MODEL in ask.ts. */
  AI_MODEL?: string;
  /** Optional Workers rate limiter for the Ask page, keyed by visitor address. */
  ASK_LIMIT?: { limit(options: { key: string }): Promise<{ success: boolean }> };
  /** Cloudflare Email Service (a send_email binding), for sign-in codes. Without it sign-in is off. */
  EMAIL?: Mailer;
  /** The address sign-in emails come from, on a domain set up for Email Sending. */
  EMAIL_FROM?: string;
  /** Most sign-in emails the site sends in an hour. Defaults to DEFAULT_HOURLY in signin.ts. */
  SIGNIN_HOURLY_LIMIT?: string;
}

const SECURITY_HEADERS: Record<string, string> = {
  'content-security-policy': [
    "default-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    'font-src https://fonts.gstatic.com',
    "img-src 'self' data:",
    "script-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join('; '),
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
};

// Pages about one request or for staff: never cached, never indexed, never leak the URL.
// 'same-origin' keeps the address from other sites. ('no-referrer' would also make
// browsers send "Origin: null" with this site's own forms.)
const PRIVATE_HEADERS: Record<string, string> = {
  'cache-control': 'no-store',
  'x-robots-tag': 'noindex, nofollow',
  'referrer-policy': 'same-origin',
};

function html(body: string, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(body, {
    status,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300', ...SECURITY_HEADERS, ...extra },
  });
}

function privateHtml(body: string, status = 200): Response {
  return html(body, status, PRIVATE_HEADERS);
}

function redirect(location: string, cookies: string[] = []): Response {
  const headers = new Headers({ location, ...SECURITY_HEADERS, ...PRIVATE_HEADERS });
  for (const c of cookies) headers.append('set-cookie', c);
  return new Response(null, { status: 303, headers });
}

/** One line of JSON in the Worker's logs. Counts and reasons only, never a person's details. */
function log(data: Record<string, unknown>): void {
  console.log(JSON.stringify(data));
}

/** A short reason from an Email Service error, such as E_RECIPIENT_PLAN_RESTRICTED. */
function errorCode(err: unknown): string {
  const code = typeof err === 'object' && err && 'code' in err ? String((err as { code: unknown }).code) : '';
  if (/^[A-Za-z0-9_.-]{1,60}$/.test(code)) return code;
  const named = /\bE_[A-Z_]{3,60}\b/.exec(err instanceof Error ? err.message : '');
  return named ? named[0] : err instanceof Error ? err.name : 'unknown';
}

function svg(body: string): Response {
  return new Response(body, {
    headers: { 'content-type': 'image/svg+xml; charset=utf-8', 'cache-control': 'public, max-age=3600', ...SECURITY_HEADERS },
  });
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=300', ...SECURITY_HEADERS },
  });
}

/** The parts of the pack that are safe to hand to anyone, for apps and AI helpers. */
function publicPack(p: Pack) {
  return {
    community: { name: p.community.name, place: p.community.place, homeTypes: p.community.homeTypes },
    maintenance: p.maintenance,
    paint: p.paint,
    timeline: p.timeline,
  };
}

/**
 * A form post must come from this site's own pages. Browsers can send "Origin: null"
 * (strict referrer settings, privacy features); then Sec-Fetch-Site, which a page
 * can't set, decides.
 */
function sameOrigin(request: Request, url: URL): boolean {
  const origin = request.headers.get('origin');
  if (origin && origin !== 'null') return origin === url.origin;
  return request.headers.get('sec-fetch-site') === 'same-origin';
}

async function readForm(request: Request): Promise<FormData | null> {
  const type = request.headers.get('content-type') || '';
  if (!type.startsWith('application/x-www-form-urlencoded') && !type.startsWith('multipart/form-data')) return null;
  if (Number(request.headers.get('content-length') || 0) > 64_000) return null;
  try {
    return await request.formData();
  } catch {
    return null;
  }
}

function refused(status: number, text: string): Response {
  return new Response(text, { status, headers: { 'content-type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS, ...PRIVATE_HEADERS } });
}

const ACCOUNT_PATH = /^\/(signin(\/(code|link))?|signout|me(\/r\/[A-Z]-\d{4,})?)$/;

/** Sign the person in: start a session and go to their home page. */
async function signedIn(db: Database, email: string, now: Date): Promise<Response> {
  const token = await createSession(db, email, now);
  log({ event: 'signin', step: 'signed-in' });
  return redirect('/me', [cookie(SESSION_COOKIE, token, SESSION_DAYS * 86_400), cookie(SIGNIN_COOKIE, '', 0)]);
}

/** Sign-in, sign-out and the "Your home" pages. All private, never cached. */
async function accountRoutes(request: Request, url: URL, path: string, db: Database, env: Env, pack: Pack): Promise<Response> {
  const isPost = request.method === 'POST';
  const now = new Date();

  if (path === '/signin') {
    if (!isPost) {
      if (await currentPerson(db, request, now)) return redirect('/me');
      const key = url.searchParams.get('notice') || '';
      const notice = key in SIGNIN_NOTICES ? SIGNIN_NOTICES[key as keyof typeof SIGNIN_NOTICES] : '';
      return privateHtml(signinPage(pack, { notice }));
    }
    const form = await readForm(request);
    if (!form || String(form.get('website') || '')) return refused(400, 'That form could not be read.');
    const typed = String(form.get('email') || '').slice(0, 200);
    const email = normalizeEmail(typed);
    if (!email) return privateHtml(signinPage(pack, { email: typed, problem: SIGNIN_PROBLEMS.email }), 422);
    const hourly = Number(env.SIGNIN_HOURLY_LIMIT) > 0 ? Number(env.SIGNIN_HOURLY_LIMIT) : undefined;
    const started = await startSignin(db, email, { hourly, now });
    if (started.status !== 'ok') {
      log({ event: 'signin', step: started.status });
      return privateHtml(signinPage(pack, { email, problem: SIGNIN_PROBLEMS[started.status] }), 429);
    }
    const message = signinEmail(pack, started.code, `${url.origin}/signin/link?t=${started.linkToken}`);
    try {
      await env.EMAIL!.send({ from: { email: env.EMAIL_FROM!, name: pack.community.shortName }, to: email, ...message });
    } catch (err) {
      await cancelSignin(db, started.browserToken, now);
      log({ event: 'signin', step: 'send-failed', reason: errorCode(err) });
      return privateHtml(signinPage(pack, { email, problem: SIGNIN_PROBLEMS.failed }), 502);
    }
    log({ event: 'signin', step: 'sent' });
    return redirect('/signin/code', [cookie(SIGNIN_COOKIE, started.browserToken, CODE_MINUTES * 60)]);
  }

  if (path === '/signin/code') {
    const browser = readCookie(request, SIGNIN_COOKIE);
    const expired = () => redirect('/signin?notice=expired', [cookie(SIGNIN_COOKIE, '', 0)]);
    if (!browser) return expired();
    if (!isPost) {
      const email = await pendingEmail(db, browser, now);
      return email ? privateHtml(codePage(pack, email)) : expired();
    }
    const form = await readForm(request);
    const result = await checkCode(db, browser, String(form?.get('code') || '').replace(/\D/g, ''), now);
    if (result.status === 'expired') return expired();
    if (result.status === 'wrong') {
      const email = (await pendingEmail(db, browser, now)) || '';
      const left = `${result.left} ${result.left === 1 ? 'try' : 'tries'} left`;
      return privateHtml(codePage(pack, email, `That code doesn't match. Check the newest email and try again (${left}).`), 422);
    }
    return signedIn(db, result.email, now);
  }

  if (path === '/signin/link') {
    if (!isPost) {
      const token = url.searchParams.get('t') || '';
      const email = await linkEmail(db, token, now);
      return privateHtml(linkPage(pack, token, email), email ? 200 : 410);
    }
    const form = await readForm(request);
    const email = await useLink(db, String(form?.get('t') || ''), now);
    return email ? signedIn(db, email, now) : redirect('/signin?notice=expired');
  }

  if (path === '/signout') {
    // Only the button signs out, so a link on another site can't.
    if (!isPost) return redirect('/me');
    await endSession(db, request);
    return redirect('/signin?notice=out', [cookie(SESSION_COOKIE, '', 0)]);
  }

  const person = await currentPerson(db, request, now);
  if (!person) return redirect('/signin?notice=needed');

  if (path === '/me') {
    if (isPost) {
      const form = await readForm(request);
      if (!form) return refused(400, 'That form could not be read.');
      if (String(form.get('action') || '') === 'details') {
        const clean = (k: string, max: number) => String(form.get(k) || '').replace(/\s+/g, ' ').trim().slice(0, max);
        await updateDetails(db, person.id, clean('name', 120), clean('phone', 40));
        return redirect('/me?saved=1');
      }
      return redirect('/me');
    }
    const notice = url.searchParams.has('saved') ? 'Your details are saved.' : '';
    return privateHtml(homePage(pack, person, await homesFor(db, person.id), await requestsFor(db, person.id), notice));
  }

  const id = path.slice('/me/r/'.length);
  const req = await ownRequest(db, person.id, id);
  if (!req) return privateHtml(notFound(pack), 404);
  const action = `/me/r/${req.id}`;
  if (isPost) {
    const form = await readForm(request);
    const text = String(form?.get('message') || '').trim();
    if (!text || text.length > 5000 || req.status === 'closed') return redirect(action);
    await addRequesterMessage(db, req.id, text);
    return redirect(`${action}?added=1`);
  }
  const notice = url.searchParams.has('added') ? 'Your message was added.' : '';
  return privateHtml(trackingPage(pack, action, req, await eventsFor(db, req.id, true), await clocksFor(db, req.id), notice, '<p><a href="/me">Back to your home page</a></p>'));
}

export async function handle(request: Request, env: Env = {}, pack: Pack = builtPack): Promise<Response> {
  const url = new URL(request.url);
  const method = request.method;
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const isPost = method === 'POST';
  if (method !== 'GET' && method !== 'HEAD' && !isPost) {
    return new Response('Method not allowed', { status: 405, headers: { allow: 'GET, HEAD, POST', ...SECURITY_HEADERS } });
  }
  if (isPost && !sameOrigin(request, url)) return refused(403, 'This form must be sent from this site.');

  // Resident sign-in. Staff use Cloudflare Access for the desk instead.
  const signinOn = Boolean(pack.community.signIn && env.DB && env.EMAIL && env.EMAIL_FROM);
  if (ACCOUNT_PATH.test(path)) {
    if (!pack.community.signIn) return html(notFound(pack), 404);
    if (!signinOn) return privateHtml(signinOff(pack), 503);
    return accountRoutes(request, url, path, env.DB!, env, pack);
  }

  // Requests from owners and residents.
  if (path === '/request') {
    if (!env.DB) return privateHtml(notSetUp(pack));
    const person = signinOn ? await currentPerson(env.DB, request) : null;
    if (!isPost) {
      // Links can fill in the form, such as the Ask page's "send your question".
      const values: Record<string, string> = {};
      for (const [k, max] of [['kind', 40], ['part', 64], ['title', 140], ['body', 2000]] as const) {
        const v = url.searchParams.get(k);
        if (v) values[k] = v.slice(0, max);
      }
      if (person) Object.assign(values, { name: person.display_name || '', email: person.email, phone: person.phone || '' });
      return privateHtml(requestForm(pack, values, [], person?.email));
    }
    const form = await readForm(request);
    if (!form) return refused(400, 'That form could not be read.');
    if (String(form.get('website') || '')) return refused(400, 'That form could not be read.');
    const { request: parsed, problems } = parseRequestForm(form, pack);
    if (!parsed) {
      const values = Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v)]));
      return privateHtml(requestForm(pack, values, problems, person?.email), 422);
    }
    if (person) {
      parsed.openedBy = person.id;
      const homeIds = new Set((await homesFor(env.DB, person.id)).map((h) => h.id));
      if (homeIds.size === 1) parsed.homeId = [...homeIds][0];
    }
    const { token } = await createRequest(env.DB, pack, parsed);
    return redirect(`/r/${token}?new=1`);
  }

  const track = /^\/r\/([A-Za-z0-9_-]{20,64})$/.exec(path);
  if (track) {
    if (!env.DB) return privateHtml(notSetUp(pack));
    const token = track[1];
    const req = await findByToken(env.DB, token);
    if (!req) return privateHtml(trackingMissing(pack), 404);
    const person = signinOn ? await currentPerson(env.DB, request) : null;
    if (isPost) {
      const form = await readForm(request);
      if (String(form?.get('action') || '') === 'claim') {
        if (person) await claimRequest(env.DB, req.id, person.id);
        return redirect(`/r/${token}?claimed=1`);
      }
      const text = String(form?.get('message') || '').trim();
      if (!text || text.length > 5000 || req.status === 'closed') return redirect(`/r/${token}`);
      await addRequesterMessage(env.DB, req.id, text);
      return redirect(`/r/${token}?added=1`);
    }
    const notice = url.searchParams.has('new')
      ? `Request ${req.id} is in. Bookmark or save this page's address: it's your private link to this request.`
      : url.searchParams.has('added')
        ? 'Your message was added.'
        : url.searchParams.has('claimed') && person && req.opened_by === person.id
          ? 'This request is now on your home page.'
          : '';
    // Signed in: offer to keep the request on the person's home page, if nobody has yet.
    const extra = !signinOn
      ? ''
      : person
        ? req.opened_by === person.id
          ? '<p class="card">This request is on <a href="/me">your home page</a>.</p>'
          : req.opened_by
            ? ''
            : `<form class="card" method="post" action="/r/${token}"><input type="hidden" name="action" value="claim"><p style="margin-top:0">You're signed in. Add this request to your home page to find it there without this link.</p><button class="btn outline" type="submit">Add to my home page</button></form>`
        : '<p><small><a href="/signin">Sign in</a> to keep your requests together on one page.</small></p>';
    return privateHtml(trackingPage(pack, `/r/${token}`, req, await eventsFor(env.DB, req.id, true), await clocksFor(env.DB, req.id), notice, extra));
  }

  // The staff desk, behind Cloudflare Access.
  if (path === '/desk' || path.startsWith('/desk/')) {
    const user = await deskUser(request, {
      teamDomain: env.ACCESS_TEAM_DOMAIN,
      audience: env.ACCESS_AUD,
      staffEmails: env.STAFF_EMAILS,
      viewerTokens: env.DESK_VIEWER_TOKENS,
      devStaffEmail: env.DEV_STAFF_EMAIL,
    });
    if (!user) return privateHtml(staffOnly(pack), 403);
    if (isPost && !user.canAct) return refused(403, 'This sign-in can look at the desk but not change anything.');
    const staff = user.who;
    if (!env.DB) return privateHtml(notSetUp(pack));
    if (path === '/desk' && !isPost) {
      const show = url.searchParams.get('show') === 'closed' ? 'closed' : 'open';
      return privateHtml(desk(pack, staff, await listForDesk(env.DB, show), show, Boolean(pack.community.signIn)));
    }
    if (pack.community.signIn && path === '/desk/people' && !isPost) {
      const q = (url.searchParams.get('q') || '').trim().slice(0, 100);
      return privateHtml(peopleList(pack, staff, await listPeople(env.DB, q), q));
    }
    const who = pack.community.signIn ? /^\/desk\/people\/(p_[A-Za-z0-9_-]{6,40})$/.exec(path) : null;
    if (who) {
      const person = await getPerson(env.DB, who[1]);
      if (!person) return privateHtml(notFound(pack), 404);
      let problems: string[] = [];
      let values: Record<string, string> = {};
      if (isPost) {
        const form = await readForm(request);
        if (!form) return refused(400, 'That form could not be read.');
        const action = String(form.get('action') || '');
        if (action === 'link') {
          const parsed = parseLinkForm(form, pack);
          if (parsed.link) {
            await linkHome(env.DB, staff, person.id, parsed.link);
            return redirect(`/desk/people/${person.id}?linked=${parsed.noPaintMatch ? 'no-paint' : '1'}`);
          }
          problems = parsed.problems;
          values = Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v)]));
        } else if (action === 'unlink') {
          await unlinkHome(env.DB, staff, person.id, String(form.get('home') || ''), String(form.get('role') || ''));
          return redirect(`/desk/people/${person.id}`);
        } else problems = ['Unknown action.'];
      }
      const linked = url.searchParams.get('linked');
      const notice = isPost ? '' : linked === 'no-paint' ? 'no-paint' : linked ? 'linked' : '';
      const page = personPage(pack, staff, person, await homesFor(env.DB, person.id), await requestsFor(env.DB, person.id), await homeLabels(env.DB), user.canAct, problems, values, notice);
      return privateHtml(page, problems.length ? 422 : 200);
    }
    const one = /^\/desk\/r\/([A-Z]-\d{4,})$/.exec(path);
    if (one) {
      const id = one[1];
      let problem = '';
      if (isPost) {
        const form = await readForm(request);
        if (!form) return refused(400, 'That form could not be read.');
        const action = String(form.get('action') || '');
        let a: StaffAction | null = null;
        if (action === 'reply' || action === 'note') a = { action, text: String(form.get('text') || '') };
        else if (action === 'status') a = { action, status: String(form.get('status') || '') as Status };
        else if (action === 'start-clock') a = { action };
        else if (action === 'stop-clock') a = { action, clockId: Number(form.get('clock')) };
        problem = a ? (await applyStaffAction(env.DB, pack, id, staff, a)) || '' : 'Unknown action.';
        if (!problem) return redirect(`/desk/r/${id}`);
      }
      const req = await findById(env.DB, id);
      if (!req) return privateHtml(notFound(pack), 404);
      const requester = req.opened_by ? await requesterSummary(env.DB, req.opened_by) : null;
      return privateHtml(deskRequest(pack, staff, req, await eventsFor(env.DB, id, false), await clocksFor(env.DB, id), problem, user.canAct, requester), problem ? 422 : 200);
    }
    return privateHtml(notFound(pack), 404);
  }

  // Ask: the AI helper answers from the document library. Questions are sent by POST, so
  // links and crawlers can't spend the AI allowance, and they're never stored or cached.
  if (path === '/ask') {
    const assistant = pack.community.assistant;
    if (!assistant || !pack.library) return html(notFound(pack), 404);
    if (!env.DB || !env.AI) return privateHtml(askPage(pack, '', null, 'off'), 503);
    if (!isPost) return html(askPage(pack, '', null));
    const form = await readForm(request);
    if (!form) return refused(400, 'That form could not be read.');
    const question = String(form.get('q') || '').replace(/\s+/g, ' ').trim();
    if (question.length > QUESTION_MAX) return privateHtml(askPage(pack, question.slice(0, QUESTION_MAX), null, 'long'), 422);
    if (question.length < 3 || !/\p{L}/u.test(question)) return privateHtml(askPage(pack, question, null, 'short'), 422);
    if (env.ASK_LIMIT) {
      const { success } = await env.ASK_LIMIT.limit({ key: request.headers.get('cf-connecting-ip') || 'unknown' });
      if (!success) return privateHtml(askPage(pack, question, null, 'busy'), 429);
    }
    const result = await askLibrary({ db: env.DB, ai: env.AI, model: env.AI_MODEL, assistantName: assistant.name, communityName: pack.community.name, homeTypes: pack.community.homeTypes.map((h) => h.label) }, question);
    // Counts only, for watching the free allowance. Never the question.
    console.log(JSON.stringify({ event: 'ask', status: result.status, sources: result.sources.length, cited: result.cited.length, neurons: Math.round(result.neurons * 10) / 10 }));
    return privateHtml(askPage(pack, question, result));
  }

  if (isPost) return new Response('Method not allowed', { status: 405, headers: { allow: 'GET, HEAD', ...SECURITY_HEADERS } });

  // The document library: public documents with cited search, from the records database.
  if (path === '/library' || path.startsWith('/library/')) {
    if (!env.DB || !pack.library) return html(libraryEmpty(pack), 404);
    const q = (url.searchParams.get('q') || '').trim().slice(0, 200);
    if (path === '/library') {
      const docs = await listDocuments(env.DB);
      if (!docs.length) return html(libraryEmpty(pack));
      const docId = docs.some((d) => d.id === url.searchParams.get('doc')) ? url.searchParams.get('doc') : null;
      const results = q || url.searchParams.has('q') ? await searchLibrary(env.DB, q, { documentId: docId }) : null;
      return html(libraryHome(pack, docs, q, results, docId));
    }
    const m = /^\/library\/([a-z0-9][a-z0-9-]{0,63})(?:\/(\d{1,4}))?$/.exec(path);
    const doc = m ? await getDocument(env.DB, m[1]) : null;
    if (!m || !doc) return html(notFound(pack), 404);
    if (m[2] === undefined) return html(documentPage(pack, doc, q, doc.pages === null ? await readPage(env.DB, doc.id, null, q) : null));
    const page = Number(m[2]);
    if (doc.pages === null || page < 1 || page > doc.pages) return html(notFound(pack), 404);
    return html(pageView(pack, doc, page, await readPage(env.DB, doc.id, page, q), q));
  }

  switch (path) {
    case '/':
      return html(porch(pack));
    case '/explorer':
      return html(explorer(pack, url));
    case '/faq':
      return html(faq(pack, url));
    case '/paint': {
      const page = paint(pack);
      return page ? html(page) : html(notFound(pack), 404);
    }
    case '/logo.svg':
    case '/hero.svg': {
      const art = pack.assets?.[path === '/logo.svg' ? 'logo' : 'hero'];
      return art ? svg(art) : html(notFound(pack), 404);
    }
    case '/api/pack':
      return json(publicPack(pack));
    case '/healthz':
      return new Response('ok', { headers: { 'cache-control': 'no-store' } });
  }
  const custom = /^\/p\/([a-z0-9-]{1,64})$/.exec(path);
  if (custom) {
    const page = customPage(pack, custom[1]);
    if (page) return html(page);
  }
  return html(notFound(pack), 404);
}

export default {
  async fetch(request: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
    return handle(request, env);
  },
} satisfies ExportedHandler<Env>;
