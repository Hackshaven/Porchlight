// Porchlight: the Worker that serves a neighborhood association's site.
// The public "porch" (home page, house explorer, questions, paint colors and the
// community's own pages) comes from the community pack. Requests and the staff desk
// use the records database (D1) and Cloudflare Access.

import packJson from './generated/pack.json' with { type: 'json' };
import type { Pack, QuickLink } from './types.ts';
import type { Database } from './db.ts';
import { playRecording } from './recordings.ts';
import { customPage, explorer, hasForms, notFound, paint, porch, withStaffMenu } from './render.ts';
import { isAccountsPath, staffAccountRoutes } from './account-routes.ts';
import { accountFor, accountsToTell, everyone, inboxOwners, keptFromManager, reportCheckers, roleOf } from './accounts.ts';
import { ACCESS_HEADER, canKeepToBoard, deskUser, listedUser, type AccessSettings } from './access.ts';
import { areaOf, atPath, deskPart, mayOpenDesk, openLinks, opens, seesAll, sharedOnly, type DeskUser } from './roles.ts';
import { signInList } from './signin-list.ts';
import { FEED_PATH, feedFor } from './feeds.ts';
import { deskFormRoutes, FORM_PATH, formRoutes, type FormHttp, type Sending } from './form-routes.ts';
import { fieldOf, formForKind, generalSpot, hasAnswerForms, SPOT_PROBLEM, waitingFor } from './forms.ts';
import { receiveEmail, type InboundMessage } from './intake-email.ts';
import { receiveMail } from './mail-in.ts';
import { mailRoutes, type MailHttp } from './mail-routes.ts';
import { retryCopies, type MailSite } from './mail-out.ts';
import { officeIn, officesOf } from './mail.ts';
import { MAIL } from './pages-mail.ts';
import { boardCalendarFile, boardRoutes, ICS_TYPE, type BoardHttp } from './board-routes.ts';
import { isReviewPath, reviewRoutes } from './review-routes.ts';
import { reviewHref } from './pages-reviews.ts';
import { BEFORE_LETTER, letterSent, readyForClock } from './reviews.ts';
import {
  CANT_KEEP,
  addRequesterMessage,
  applyStaffAction,
  clocksFor,
  eventsFor,
  findById,
  findByToken,
  listForDesk,
  maySpam,
  parseRequestForm,
  createRequest,
  openedEventId,
  timeZoneOf,
  type Kind,
  type RequestRow,
  type StaffAction,
  type Status,
  type Urgency,
} from './requests.ts';
import { clearSuggestion, forReplyBox, mayRead, saveSuggestion, suggest, suggestionFor } from './request-ai.ts';
import { menuFacts, staffMenu } from './desk-menu.ts';
import { deskHomeFor } from './desk-home.ts';
import { connectHidden, deskHome, HIDE_CONNECT, hideConnect } from './pages-desk-home.ts';
import { closedPage, desk, deskLanding, deskRequest, notSetUp, reviewedElsewhere, requestForm, staffOnly, trackingMissing, trackingPage } from './pages-requests.ts';
import { getDocument, lastChecked, listDocuments, readPage, searchLibrary } from './library.ts';
import { documentPage, libraryEmpty, libraryHome, pageView } from './pages-library.ts';
import { askable, askLibrary, DEFAULT_MODEL, findMatches, isQuestion, QUESTION_MAX, type AiBinding } from './ask.ts';
import { boardAi } from './drafting.ts';
import { skillText, skillZip } from './skill.ts';
import { askPage, type AskView } from './pages-ask.ts';
import { publishedAnswers } from './answers.ts';
import { today } from './clocks.ts';
import { answerRoutes, answersAsFile, deskAnswerRoutes, FAQ_PATH, type AnswerHttp } from './answer-routes.ts';
import { weatherAlerts, type Fetcher } from './alerts.ts';
import { linksNow } from './home-links.ts';
import { CALENDAR_PATH, calendarRoutes, deskNewsRoutes, newsNow, type NewsHttp } from './news-routes.ts';
import { dayHere, liveBanner, type LiveBanner } from './banner.ts';
import { previewScene, sceneAt, weatherNow } from './weather-now.ts';
import { homeNews, NEWS_STYLE, type HomeNews, type Outside } from './pages-news.ts';
import { emergencyPage } from './pages-safety.ts';
import { officialPosts } from './safety.ts';
import { deskNeighborRoutes, isNeighborsPath, neighborRoutes, type NeighborHttp } from './neighbor-routes.ts';
import { neighborMail, type NeighborMail } from './neighbor-mail.ts';
import { unreadFor } from './neighbors.ts';
import { homeBox } from './pages-neighbors.ts';
import { neighborsFor, testers, trialPack } from './neighbor-trial.ts';
import { QUILT_PATH, quiltPicture } from './quilts.ts';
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
  endAllSessions,
  endSession,
  linkEmail,
  normalizeEmail,
  pendingEmail,
  readCookie,
  signinEmail,
  sessionCount,
  startSignin,
  useLink,
  type Attempt,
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
import { waitingForms } from './pages-forms.ts';
import { eventHost, moved } from './address.ts';
import { agentAddress, agentDoor, isAgentHost } from './agents.ts';
import { LOOK_PATH, lookCookie, lookSwitch, packFor, pageBefore } from './look.ts';
import { guided, onTour, seenCookie, WELCOME_PATH } from './help.ts';
import { deskTour, homeTour, siteTour, type DeskFacts } from './help-words.ts';
import { ACCOUNTS } from './pages-accounts.ts';
import { VISITS } from './pages-visits.ts';
import { asPreview, isMarked, lookingAs, mayPreview, notSavedPage, PREVIEW, roleToSee, startLooking, stopLooking } from './preview.ts';
import { visitRoutes } from './visit-routes.ts';
import { countVisit, seen } from './visits.ts';
import { deskHelpPage, helpPage } from './pages-help.ts';
import { peopleList, personPage } from './pages-people.ts';
import { PRIVACY_PATH, privacyPage, type PrivacyFacts } from './privacy.ts';
import { manifestFor, mayFetch, mayOpen, sameForAll, type BuiltMap, type MapAudience } from './map.ts';
import { newsLayer, newsOnMap, type NewsSpot } from './news-map.ts';
import { addressPlace, hasPhotos, mapNotes, notesForViewer, placeOf, placeRequest, saveNote, unplaceRequest, type MapRequests, type SaveResult } from './map-notes.ts';
import { mapForResidents, mapList, mapOff, mapPage, type MapBase, type StaffMap } from './pages-map.ts';
import { FORM_LIMIT_PROBLEM, TURNSTILE_ORIGIN, TURNSTILE_PROBLEM, passesTurnstile, turnstileField, turnstileKey, underFormLimit, underLimit, visitorKey, type RateLimiter } from './guard.ts';
import { emailsFor, errorCode, noticeNewRequest, noticeRequesterMessage, noticeUpdate, noticesFrom, requesterAddress, type Change, type Notices } from './notices.ts';
import {
  DEFAULT_DAILY_FILES,
  FILE_LIMITS,
  chosenFiles,
  extensionFor,
  fileKey,
  filesFor,
  findFile,
  prepareFiles,
  removeFile,
  roomFor,
  saveFiles,
  type FileKind,
  type FileStore,
  type PreparedFile,
} from './files.ts';

const builtPack = packJson as unknown as Pack;

export interface Env {
  /** The static files (wrangler.jsonc "assets" with this binding), for the 3D map. Without it the map page says it's off. */
  ASSETS?: { fetch(request: Request): Promise<Response> };
  /** The records database. Without it the porch still works; requests show "not turned on". */
  DB?: Database;
  /** Cloudflare Access team address, such as https://example.cloudflareaccess.com */
  ACCESS_TEAM_DOMAIN?: string;
  /** Application Audience (AUD) tag of the Access application in front of the staff desk. */
  ACCESS_AUD?: string;
  /**
   * Comma-separated emails that open the whole staff desk. These people are the way back in: the
   * Accounts page (docs/accounts.md) adds everyone else, and can't change or remove anyone here.
   */
  STAFF_EMAILS?: string;
  /** Comma-separated emails that open the requests desk and nothing else on the staff desk. See docs/requests.md. */
  REQUEST_STAFF_EMAILS?: string;
  /**
   * With all three, the Accounts page keeps Cloudflare's sign-in list in step (docs/accounts.md): the
   * account's id, the id of the one Access policy that lists people, and a key for that policy alone.
   */
  ACCESS_ACCOUNT_ID?: string;
  ACCESS_POLICY_ID?: string;
  /** A Worker secret, never in git. */
  ACCESS_POLICY_TOKEN?: string;
  /** Access service token client IDs that may view the desk read-only (debugging during tests). */
  DESK_VIEWER_TOKENS?: string;
  /** Local development only (.dev.vars): act as this staff email on localhost. */
  DEV_STAFF_EMAIL?: string;
  /** Workers AI, for the Ask page. Without it the page says the helper isn't turned on. */
  AI?: AiBinding;
  /**
   * "on" turns on live calendar links (docs/board.md). Calendar apps can't sign in, so the links'
   * address, /feed/board/, must skip Cloudflare Access: turn this on only once it does.
   */
  CALENDAR_FEEDS?: string;
  /**
   * The address staff forward email to, such as boardroom@example.org (docs/minutes.md). Email Routing
   * must send it to this Worker, with subaddressing on, before this is set.
   */
  INTAKE_ADDRESS?: string;
  /** The Workers AI model for the Ask page. Defaults to DEFAULT_MODEL in ask.ts. */
  AI_MODEL?: string;
  /**
   * The board's drafts (minutes and packet summaries) can use another model than AI_MODEL: one on
   * Workers AI, or with BOARD_AI_GATEWAY a paid one such as anthropic/claude-sonnet-5.6 (docs/paid-ai.md).
   */
  BOARD_AI_MODEL?: string;
  /** The AI Gateway a paid model goes through. Without it the paid model stays off. */
  BOARD_AI_GATEWAY?: string;
  /** Optional Workers rate limiter for the Ask page, keyed by visitor address. */
  ASK_LIMIT?: { limit(options: { key: string }): Promise<{ success: boolean }> };
  /** Cloudflare Email Service (a send_email binding), for sign-in codes. Without it sign-in is off. */
  EMAIL?: Mailer;
  /** The address sign-in emails come from, on a domain set up for Email Sending. */
  EMAIL_FROM?: string;
  /** Most sign-in emails the site sends in an hour. Defaults to DEFAULT_HOURLY in signin.ts. */
  SIGNIN_HOURLY_LIMIT?: string;
  /** Request emails to send: "staff", "requester" or both, comma-separated. Off when empty. See docs/requests.md. */
  NOTICES?: string;
  /** Who gets staff emails, comma-separated. Defaults to STAFF_EMAILS and REQUEST_STAFF_EMAILS. People added on the Accounts page choose there. */
  NOTICE_EMAILS?: string;
  /** The address request emails come from. Defaults to EMAIL_FROM. */
  NOTICE_FROM?: string;
  /** Most request emails the site sends in an hour. Defaults to DEFAULT_NOTICE_HOURLY in notices.ts. */
  NOTICE_HOURLY_LIMIT?: string;
  /** Optional Workers rate limiter for the request form, requester messages and sign-in, keyed by visitor address. */
  FORM_LIMIT?: RateLimiter;
  /** Cloudflare Turnstile site key. With TURNSTILE_SECRET, anonymous forms ask for a quick check that the visitor is a person. */
  TURNSTILE_SITE_KEY?: string;
  /** Cloudflare Turnstile secret key (a Worker secret, never in git). */
  TURNSTILE_SECRET?: string;
  /** A private R2 bucket for photos and PDFs sent with requests. Without it the forms take no files. */
  FILES?: FileStore;
  /**
   * Without FILES, shows the box for files on those forms anyway, switched off, with this note under it.
   * The public demo sets it. Leave it out on a real site: a box nobody can use only gets in the way.
   */
  FILES_OFF_NOTE?: string;
  /** Most files the site takes in a day. Defaults to DEFAULT_DAILY_FILES in files.ts. */
  UPLOAD_DAILY_LIMIT?: string;
  /**
   * The hostname where people's own AI agents read the board room, such as agents.example.org
   * (docs/agents.md). It needs an Access application of its own before this is set.
   */
  AGENT_HOST?: string;
  /** Audience (AUD) tag of the agents' Access application. Must differ from ACCESS_AUD. */
  AGENT_ACCESS_AUD?: string;
  /** Optional Workers rate limiter for agents, keyed by the person who signed the agent in. */
  AGENT_LIMIT?: RateLimiter;
  /** The site's own address, such as https://hoa.example.org, for links in what agents read, calendars and the helper's download. */
  SITE_URL?: string;
  /** Comma-separated hostnames the site had before, such as app.example.org. They forward to SITE_URL (docs/running.md). */
  OLD_HOSTS?: string;
  /** Answers in place of api.weather.gov and the pack's emergency feed: the demo's made-up ones, or a test's. No setting turns it on. */
  WEATHER_SERVICE?: Fetcher;
}

const SECURITY_HEADERS: Record<string, string> = {
  'content-security-policy': [
    "default-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    "img-src 'self' data:",
    "script-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join('; '),
  'x-content-type-options': 'nosniff',
  // Browsers ignore this on http://localhost.
  'strict-transport-security': 'max-age=31536000',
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

// Most pages run no script. One that shows the Turnstile check may load that script and its frame.
// A form that asks for a spot may run the site's own (viewer/spot.js) and ask where the phone is.
interface PageNeeds {
  check?: boolean;
  spot?: boolean;
  own?: boolean;
}
function scriptHeaders({ check, spot, own }: PageNeeds): Record<string, string> {
  if (!check && !spot && !own) return {};
  const from = [spot || own ? "'self'" : '', check ? TURNSTILE_ORIGIN : ''].filter(Boolean).join(' ');
  return {
    'content-security-policy': SECURITY_HEADERS['content-security-policy'].replace("script-src 'none'", `script-src ${from}${check ? `; frame-src ${TURNSTILE_ORIGIN}` : ''}`),
    ...(spot ? { 'permissions-policy': SECURITY_HEADERS['permissions-policy'].replace('geolocation=()', 'geolocation=(self)') } : {}),
  };
}

// The map page runs the site's own script, and it may fetch only from this site.
const MAP_HEADERS: Record<string, string> = {
  'content-security-policy': SECURITY_HEADERS['content-security-policy'].replace("script-src 'none'", "script-src 'self'; connect-src 'self'"),
};

// A page with the editor or a Copy button runs the site's own script, which fetches nothing.
const OWN_SCRIPT: Record<string, string> = {
  'content-security-policy': SECURITY_HEADERS['content-security-policy'].replace("script-src 'none'", "script-src 'self'"),
};

// The pages that take a report or a packet run the site's own script (reader/), which reads a PDF
// in the browser with a worker from this site.
const READER_HEADERS: Record<string, string> = {
  'content-security-policy': SECURITY_HEADERS['content-security-policy'].replace("script-src 'none'", "script-src 'self'; worker-src 'self'; connect-src 'self'"),
};

// A box for formatted text says so with data-editor, and the site's own script (editor/) turns it into
// an editor. A Copy button has data-copy, and copy/ makes it work. A question for the helper has
// data-answer, and answer/ shows the answer in its place. Text is always escaped, so nothing someone
// typed can look like any of them.
const OWN_SCRIPTS = ['editor', 'copy', 'answer'] as const;

/** A page with the site's own scripts that it has something for, and leave to run them. */
function scriptedHtml(pack: Pack, body: string, status: number, headers: Record<string, string>, extra: Record<string, string> = {}): Response {
  const scripts = OWN_SCRIPTS.filter((name) => pack[name] && body.includes(` data-${name}="`)).map((name) => `<script type="module" src="/${name}/${pack[name]!.js}"></script>\n`);
  if (!scripts.length) return html(body, status, { ...headers, ...extra });
  return html(body.replace('</body>', () => `${scripts.join('')}</body>`), status, { ...headers, ...OWN_SCRIPT, ...extra });
}

const staffHtml = (pack: Pack, body: string, status = 200, extra: Record<string, string> = {}): Response => scriptedHtml(pack, body, status, PRIVATE_HEADERS, extra);

function privateHtml(body: string, status = 200, needs: PageNeeds = {}): Response {
  return html(body, status, { ...PRIVATE_HEADERS, ...scriptHeaders(needs) });
}

/** The Ask page. With a question on it, it may run the site's own script and the check that someone is a person. */
const askHtml = (pack: Pack, body: string, status: number): Response =>
  scriptedHtml(pack, body, status, PRIVATE_HEADERS, body.includes('class="cf-turnstile"') ? scriptHeaders({ check: true, own: true }) : {});

function redirect(location: string, cookies: string[] = []): Response {
  const headers = new Headers({ location, ...SECURITY_HEADERS, ...PRIVATE_HEADERS });
  for (const c of cookies) headers.append('set-cookie', c);
  return new Response(null, { status: 303, headers });
}

/** One line of JSON in the Worker's logs. Counts and reasons only, never a person's details. */
function log(data: Record<string, unknown>): void {
  console.log(JSON.stringify(data));
}

function svg(body: string, extra: Record<string, string> = {}): Response {
  return new Response(body, {
    headers: { 'content-type': 'image/svg+xml; charset=utf-8', 'cache-control': 'public, max-age=3600', ...SECURITY_HEADERS, ...extra },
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
export function sameOrigin(request: Request, url: URL): boolean {
  const origin = request.headers.get('origin');
  if (origin && origin !== 'null') return origin === url.origin;
  return request.headers.get('sec-fetch-site') === 'same-origin';
}

async function readForm(request: Request, limit = 64_000): Promise<FormData | null> {
  const type = request.headers.get('content-type') || '';
  if (!type.startsWith('application/x-www-form-urlencoded') && !type.startsWith('multipart/form-data')) return null;
  const length = request.headers.get('content-length');
  if (Number(length || 0) > limit) return null;
  try {
    if (length !== null) return await request.formData();
    // No length given (a chunked upload): read no more than the limit before parsing.
    const body = await readCapped(request.body, limit);
    return body ? await new Response(body, { headers: { 'content-type': type } }).formData() : null;
  } catch {
    return null;
  }
}

/** A request body's bytes, or null once it passes `limit` (it stops reading there). */
async function readCapped(stream: ReadableStream<Uint8Array> | null, limit: number): Promise<Uint8Array<ArrayBuffer> | null> {
  if (!stream) return new Uint8Array(0);
  const reader = stream.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.byteLength;
  }
  return out;
}

// A form that carries files may be this big: the files plus room for the text fields.
const UPLOAD_MAX = FILE_LIMITS.totalBytes + 1_000_000;
const TOO_BIG_PROBLEM = `The files add up to more than ${FILE_LIMITS.totalBytes / 1_000_000} MB. Send fewer or smaller ones.`;
const CHOOSE_AGAIN = 'Please choose your files again. Browsers let go of them when a form comes back with a problem.';
const SAVE_FAILED = "The files couldn't be saved just now. Please try adding them again.";

/** Whether this address may send another form now. It's asked at most once for each post. */
function formLimit(request: Request, env: Env, form: string): () => Promise<boolean> {
  let answer: Promise<boolean> | undefined;
  return () => (answer ??= underFormLimit(env, request, form));
}

/**
 * Reads a form that may carry files. `tooBig` says it was over the limit, so the page can explain. One that
 * brings files is read only if `allowed` says so, and `tooMany` means it didn't.
 */
async function readUploadForm(request: Request, allowed?: () => Promise<boolean>): Promise<{ form: FormData | null; tooBig: boolean; tooMany?: boolean }> {
  const type = request.headers.get('content-type') || '';
  if (!type.startsWith('multipart/form-data')) return { form: await readForm(request), tooBig: false };
  const length = Number(request.headers.get('content-length'));
  if (!length) return { form: null, tooBig: false };
  if (length > UPLOAD_MAX) return { form: null, tooBig: true };
  // Words alone are small. They're read either way, so the page can give them back.
  if (length > 64_000 && allowed && !(await allowed())) return { form: null, tooBig: false, tooMany: true };
  try {
    return { form: await request.formData(), tooBig: false };
  } catch {
    return { form: null, tooBig: false };
  }
}

/** The note beside a box for files that is switched off, or '' where the box works or isn't shown. */
function filesOff(env: Env): string {
  return env.FILES ? '' : env.FILES_OFF_NOTE || '';
}

function dailyFiles(env: Env): number {
  return Number(env.UPLOAD_DAILY_LIMIT) > 0 ? Number(env.UPLOAD_DAILY_LIMIT) : DEFAULT_DAILY_FILES;
}

// A stored file is sent as exactly the type its bytes were checked to be, in a sandbox,
// never cached. Photos show in the page; PDFs only download.
const FILE_HEADERS: Record<string, string> = {
  'x-content-type-options': 'nosniff',
  'content-security-policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
  'cross-origin-resource-policy': 'same-origin',
  ...PRIVATE_HEADERS,
};

async function serveFile(env: Env, db: Database, req: RequestRow, fileId: string, forStaff: boolean, shared = false): Promise<Response> {
  // What came with spam opens for staff only, so nobody can use the private link to pass a file around.
  const row = env.FILES && (forStaff || !req.spam_at) ? await findFile(db, req.id, fileId, shared) : null;
  if (!row || (!forStaff && row.public !== 1)) return refused(404, 'File not found.');
  const object = await env.FILES!.get(fileKey(req.id, row.id));
  // While the file was fetched, the board may have kept the request to itself, or someone may have marked it as spam.
  if (!object || (shared && !(await findFile(db, req.id, fileId, true)))) return refused(404, 'File not found.');
  if (!forStaff && (await findById(db, req.id))?.spam_at !== null) return refused(404, 'File not found.');
  const name = `${req.id}-${row.kind}-${row.id.slice(2, 8)}.${extensionFor(row.content_type)}`;
  return fileResponse(object, row, name);
}

function fileResponse(object: { body: ReadableStream; size: number }, file: { kind: FileKind; content_type: string }, name: string): Response {
  return new Response(object.body, {
    headers: {
      ...FILE_HEADERS,
      'content-type': file.content_type,
      'content-length': String(object.size),
      'content-disposition': `${file.kind === 'pdf' ? 'attachment' : 'inline'}; filename="${name}"`,
    },
  });
}

/**
 * The sender's "add details" form: a message, files, or both. Returns what happened, or
 * the problems to show beside the form.
 */
async function addFromSender(env: Env, db: Database, req: RequestRow, { form, tooBig, tooMany }: Awaited<ReturnType<typeof readUploadForm>>, allowed: () => Promise<boolean>, notices: Notices | null, later: Later): Promise<'added' | 'slow' | 'empty' | string[]> {
  if (tooBig) return [TOO_BIG_PROBLEM];
  if (tooMany) return 'slow';
  if (!form || req.status === 'closed') return 'empty';
  const text = String(form.get('message') || '').trim();
  const chosen = env.FILES ? chosenFiles(form) : [];
  if ((!text && !chosen.length) || text.length > 5000) return 'empty';
  if (!(await allowed())) return 'slow';
  let prepared: PreparedFile[] = [];
  if (chosen.length) {
    const checked = await prepareFiles(chosen);
    const room = checked.problems.length ? null : await roomFor(db, req.id, checked.files.length, dailyFiles(env));
    if (checked.problems.length || room) {
      log({ event: 'files', step: 'refused', count: chosen.length });
      return [...checked.problems, ...(room ? [room] : []), CHOOSE_AGAIN];
    }
    prepared = checked.files;
  }
  const eventId = await addRequesterMessage(db, req.id, text || null);
  if (eventId === null) return 'empty';
  let problems: string[] = [];
  if (prepared.length) {
    try {
      await saveFiles(db, env.FILES!, req.id, eventId, 'requester', prepared);
      log({ event: 'files', step: 'saved', count: prepared.length });
    } catch (err) {
      log({ event: 'files', step: 'save-failed', reason: errorCode(err) });
      problems = [text ? `Your message was added. ${SAVE_FAILED}` : SAVE_FAILED];
    }
  }
  if (notices) await later(noticeRequesterMessage(db, notices, req));
  return problems.length ? problems : 'added';
}

function refused(status: number, text: string): Response {
  return new Response(text, { status, headers: { 'content-type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS, ...PRIVATE_HEADERS } });
}

function accessSettings(env: Env, pack: Pack = builtPack): AccessSettings {
  const db = env.DB;
  return {
    teamDomain: env.ACCESS_TEAM_DOMAIN,
    audience: env.ACCESS_AUD,
    staffEmails: env.STAFF_EMAILS,
    requestStaffEmails: env.REQUEST_STAFF_EMAILS,
    viewerTokens: env.DESK_VIEWER_TOKENS,
    devStaffEmail: env.DEV_STAFF_EMAIL,
    roleOf: db && ((email) => roleOf(db, email, today(timeZoneOf(pack)))),
  };
}

/** What the board room's pages need from this file to answer. */
function boardHttp(pack: Pack, env: Env): BoardHttp {
  return {
    page: (body, status = 200, reader = false) => staffHtml(pack, body, status, reader && pack.reader ? READER_HEADERS : {}),
    redirect,
    refused,
    readForm,
    readUpload: readUploadForm,
    files: env.FILES,
    filesOff: filesOff(env),
    log,
    eventHost: eventHost(env),
    // A plus sign starts the part that says whose inbox it is, so the address itself can't have one.
    intake: /^[^\s@+]+@[^\s@+]+$/.test(env.INTAKE_ADDRESS || '') ? env.INTAKE_ADDRESS : undefined,
    async sendFile(key, file, name) {
      const object = await env.FILES?.get(key);
      // A header takes plain letters only; the page shows the whole name.
      const plain = name.normalize('NFKD').replace(/[^A-Za-z0-9 ._()-]/g, '').trim() || file.kind;
      return object ? fileResponse(object, file, `${plain}.${extensionFor(file.content_type)}`) : refused(404, 'File not found.');
    },
    async play(recording, range) {
      return (await playRecording(env.FILES!, recording, range, FILE_HEADERS)) || refused(404, 'The recording was not found.');
    },
    notFound: () => privateHtml(notFound(pack), 404),
    download: (body, filename, type, inline = false) =>
      new Response(body, { headers: { 'content-type': type, 'content-disposition': `${inline ? 'inline' : 'attachment'}; filename="${filename.replace(/[^A-Za-z0-9._-]/g, '')}"`, ...SECURITY_HEADERS, ...PRIVATE_HEADERS } }),
  };
}

/** What the board's shared addresses need, or null when this site has none (docs/mail.md). */
function mailSite(env: Env, pack: Pack, origin: string | undefined): MailSite | null {
  const { DB: db, FILES: files, EMAIL: mailer } = env;
  const mail = pack.community.mail;
  if (!mail || !db) return null;
  return { pack, mail, db, files, mailer, noticeFrom: env.NOTICE_FROM || env.EMAIL_FROM, origin: origin?.replace(/\/+$/, ''), everyone: () => everyone(accessSettings(env, pack), db), log };
}

function mailHttp(pack: Pack, env: Env): MailHttp {
  return {
    page: (body, status) => privateHtml(body, status),
    redirect: (location) => redirect(location),
    refused,
    readForm,
    notFound: () => privateHtml(notFound(pack), 404),
    filesOff: env.FILES ? '' : filesOff(env) || 'This site keeps no files.',
    // A stranger chose the name and the type, so a file is only ever saved, and never opened in the page.
    save(body, name, type) {
      const plain = name.normalize('NFKD').replace(/[^A-Za-z0-9 ._()-]/g, '').trim() || 'file';
      const whole = encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
      return new Response(body as BodyInit, { headers: { ...FILE_HEADERS, 'content-type': type === 'message/rfc822' ? type : 'application/octet-stream', 'content-disposition': `attachment; filename="${plain}"; filename*=UTF-8''${whole}` } });
    },
  };
}

const ACCOUNT_PATH = /^\/(signin(\/(code|link))?|signout|me(\/r\/[A-Z]-\d{4,}(\/f\/f_[A-Za-z0-9_-]{16})?)?)$/;

/** Sign the person in: start a session and go to their home page. */
async function signedIn(request: Request, db: Database, { email, attempt }: { email: string; attempt: number }, now: Date): Promise<Response> {
  // This browser's cookie is about to be replaced, so the session it opens now ends too.
  await endSession(db, request);
  const token = await createSession(db, email, now, attempt);
  if (!token) return redirect('/signin?notice=expired', [cookie(SIGNIN_COOKIE, '', 0)]);
  log({ event: 'signin', step: 'signed-in' });
  return redirect('/me', [cookie(SESSION_COOKIE, token, SESSION_DAYS * 86_400), cookie(SIGNIN_COOKIE, '', 0)]);
}

/** Sign-in, sign-out and the "Your home" pages. All private, never cached. */
type Later = (work: Promise<unknown>) => Promise<void>;

async function accountRoutes(request: Request, url: URL, path: string, db: Database, env: Env, pack: Pack, notices: Notices | null, later: Later): Promise<Response> {
  const isPost = request.method === 'POST';
  const now = new Date();

  if (path === '/signin') {
    const siteKey = turnstileKey(env);
    const check = siteKey ? turnstileField(siteKey) : '';
    const page = (options: { email?: string; problem?: string; notice?: string }, status = 200) => privateHtml(signinPage(pack, { ...options, check }), status, { check: Boolean(check) });
    if (!isPost) {
      if (await currentPerson(db, request, now)) return redirect('/me');
      const key = url.searchParams.get('notice') || '';
      const notice = key in SIGNIN_NOTICES ? SIGNIN_NOTICES[key as keyof typeof SIGNIN_NOTICES] : '';
      return page({ notice });
    }
    const form = await readForm(request);
    if (!form || String(form.get('website') || '')) return refused(400, 'That form could not be read.');
    const typed = String(form.get('email') || '').slice(0, 200);
    if (!(await underFormLimit(env, request, 'signin'))) return page({ email: typed, problem: FORM_LIMIT_PROBLEM }, 429);
    const email = normalizeEmail(typed);
    if (!email) return page({ email: typed, problem: SIGNIN_PROBLEMS.email }, 422);
    if (!(await passesTurnstile(env, request, form))) return page({ email, problem: TURNSTILE_PROBLEM }, 422);
    const hourly = Number(env.SIGNIN_HOURLY_LIMIT) > 0 ? Number(env.SIGNIN_HOURLY_LIMIT) : undefined;
    const started = await startSignin(db, email, { hourly, now });
    /** Sends the email. False when it couldn't be sent, and then its code and link never work. */
    const send = async (attempt: Attempt): Promise<boolean> => {
      const message = signinEmail(pack, attempt.code, `${url.origin}/signin/link?t=${attempt.linkToken}`, attempt.linkMinutes);
      try {
        await env.EMAIL!.send({ from: { email: env.EMAIL_FROM!, name: pack.community.shortName }, to: email, ...message });
      } catch (err) {
        await cancelSignin(db, attempt.browserToken, now);
        log({ event: 'signin', step: 'send-failed', reason: errorCode(err) });
        return false;
      }
      log({ event: 'signin', step: 'sent' });
      return true;
    };
    if (started.status !== 'ok') {
      log({ event: 'signin', step: started.status });
      // The page is the same, and as quick, whether or not there was someone to email.
      if (started.status === 'known-only' && started.attempt) await later(send(started.attempt));
      return page({ email, problem: SIGNIN_PROBLEMS[started.status] }, 429);
    }
    if (!(await send(started))) return page({ email, problem: SIGNIN_PROBLEMS.failed }, 502);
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
    if (result.status === 'link-only') return privateHtml(codePage(pack, (await pendingEmail(db, browser, now)) || '', SIGNIN_PROBLEMS.linkOnly), 429);
    if (result.status === 'wrong') {
      const email = (await pendingEmail(db, browser, now)) || '';
      const left = `${result.left} ${result.left === 1 ? 'try' : 'tries'} left`;
      return privateHtml(codePage(pack, email, `That code doesn't match. Check the newest email and try again (${left}).`), 422);
    }
    return signedIn(request, db, result, now);
  }

  if (path === '/signin/link') {
    if (!isPost) {
      const token = url.searchParams.get('t') || '';
      const email = await linkEmail(db, token, now);
      return privateHtml(linkPage(pack, token, email), email ? 200 : 410);
    }
    const form = await readForm(request);
    const used = await useLink(db, String(form?.get('t') || ''), now);
    return used ? signedIn(request, db, used, now) : redirect('/signin?notice=expired');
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
      if (String(form.get('action') || '') === 'signout-everywhere') {
        await endAllSessions(db, person.id);
        log({ event: 'signin', step: 'signed-out-everywhere' });
        return redirect('/signin?notice=everywhere', [cookie(SESSION_COOKIE, '', 0)]);
      }
      return redirect('/me');
    }
    const notice = url.searchParams.has('saved') ? 'Your details are saved.' : '';
    const homes = await homesFor(db, person.id);
    // Someone on the board or the manager may start here. The desk still checks its own sign-in.
    const staff = Boolean(listedUser(accessSettings(env, pack), person.email) || (await accountFor(db, person.email)));
    const cards = homes.length ? await neighborsFor(pack, accessSettings(env, pack), db, person.email) : null;
    const neighbors = cards ? homeBox(cards, await unreadFor(db, person.id)) : '';
    return privateHtml(homePage(pack, person, homes, await requestsFor(db, person.id), notice, waitingForms(await waitingFor(db, pack, person.id, homes, now)), staff, await sessionCount(db, person.id, now), neighbors));
  }

  const [, id, fileId] = /^\/me\/r\/([A-Z]-\d{4,})(?:\/f\/(.+))?$/.exec(path) || [];
  const req = id ? await ownRequest(db, person.id, id) : null;
  if (!req) return privateHtml(notFound(pack), 404);
  if (fileId) return isPost ? refused(405, 'Method not allowed') : serveFile(env, db, req, fileId, false);
  const action = `/me/r/${req.id}`;
  let problems: string[] = [];
  if (isPost) {
    const allowed = formLimit(request, env, 'message');
    const posted = env.FILES ? await readUploadForm(request, allowed) : { form: await readForm(request), tooBig: false };
    const result = await addFromSender(env, db, req, posted, allowed, notices, later);
    if (result === 'added') return redirect(`${action}?added=1`);
    if (result === 'slow') return redirect(`${action}?slow=1`);
    if (result === 'empty') return redirect(action);
    problems = result;
  }
  const notice = url.searchParams.has('added')
    ? 'Your message was added.'
    : url.searchParams.has('slow')
      ? "You've sent several messages in the last minute. Please wait a minute, then send yours again."
      : '';
  const attach = { files: await filesFor(db, req.id), base: `${action}/f/`, uploads: Boolean(env.FILES), filesOff: filesOff(env), problems };
  const page = trackingPage(pack, action, req, await eventsFor(db, req.id, true), await clocksFor(db, req.id), notice, '<p><a href="/me">Back to your home page</a></p>', attach);
  return privateHtml(page, problems.length ? 422 : 200);
}

/** The pieces every form that sends a request or an answer shares: who is sending, the checks, files and emails. */
async function sending(request: Request, env: Env, db: Database, pack: Pack, signinOn: boolean, notices: Notices | null, later: Later): Promise<Sending> {
  const person = signinOn ? await currentPerson(db, request) : null;
  // Signed-in people have already proved their email, so only anonymous senders get the check.
  const siteKey = turnstileKey(env);
  const check = siteKey && !person ? turnstileField(siteKey) : '';
  const uploads = Boolean(env.FILES);
  const allowed = formLimit(request, env, 'request');
  const chosen = (form: FormData) => (uploads ? chosenFiles(form) : []);
  return {
    person,
    check,
    uploads,
    filesOff: filesOff(env),
    emailsSender: Boolean(notices?.requester),
    aiHelps: Boolean(env.AI),
    chooseAgain: (form) => (chosen(form).length ? [CHOOSE_AGAIN] : []),
    async read() {
      const { form, tooBig, tooMany = false } = uploads ? await readUploadForm(request, allowed) : { form: await readForm(request), tooBig: false };
      if (tooBig) return { form: null, problems: [TOO_BIG_PROBLEM, 'Please fill in the form again.'], status: 413 };
      if (tooMany) return { form: null, problems: [FORM_LIMIT_PROBLEM, "Your browser's Back button brings back what you typed."], status: 429 };
      if (!form || String(form.get('website') || '')) return refused(400, 'That form could not be read.');
      return { form };
    },
    tooMany: async () => ((await allowed()) ? [] : [FORM_LIMIT_PROBLEM]),
    noPerson: async (form) => (!check || (await passesTurnstile(env, request, form)) ? [] : [TURNSTILE_PROBLEM]),
    async files(form) {
      const files = chosen(form);
      if (!files.length) return { files: [], problems: [] };
      const checked = await prepareFiles(files);
      const room = checked.problems.length ? null : await roomFor(db, null, checked.files.length, dailyFiles(env));
      const problems = [...checked.problems, ...(room ? [room] : [])];
      if (problems.length) log({ event: 'files', step: 'refused', count: files.length });
      return { files: checked.files, problems };
    },
    async send(parsed, files, kept) {
      if (person) {
        parsed.openedBy = person.id;
        const homeIds = new Set((await homesFor(db, person.id)).map((h) => h.id));
        if (homeIds.size === 1) parsed.homeId = [...homeIds][0];
      }
      const made = await createRequest(db, pack, parsed, kept);
      if (!made) return kept!.instead();
      const { id, token } = made;
      let filesFailed = false;
      if (files.length) {
        try {
          await saveFiles(db, env.FILES!, id, await openedEventId(db, id), 'requester', files);
          log({ event: 'files', step: 'saved', count: files.length });
        } catch (err) {
          filesFailed = true;
          log({ event: 'files', step: 'save-failed', reason: errorCode(err) });
        }
      }
      if (notices) {
        const saved = await findById(db, id);
        if (saved) await later(noticeNewRequest(db, notices, saved, token));
      }
      return redirect(`/r/${token}?new=1${filesFailed ? '&files=failed' : ''}`);
    },
  };
}

function formHttp(pack: Pack, env: Env): FormHttp {
  return { ...boardHttp(pack, env), page: privateHtml };
}

function answerHttp(pack: Pack): AnswerHttp {
  return {
    // Browsers ask again each time, so an answer staff just changed is never an old copy.
    open: (body, status = 200) => scriptedHtml(pack, body, status, { 'cache-control': 'public, no-cache' }),
    page: (body, status, check) => (check ? privateHtml(body, status, { check }) : staffHtml(pack, body, status)),
    text: (body) => new Response(body, { headers: { 'content-type': 'text/markdown; charset=utf-8', 'cache-control': 'public, no-cache', 'x-robots-tag': 'noindex', ...SECURITY_HEADERS } }),
    redirect: (location) => redirect(location),
    refused,
    readForm,
    notFound: () => html(notFound(pack), 404),
  };
}

function newsHttp(pack: Pack, env: Env): NewsHttp {
  return {
    ...answerHttp(pack),
    eventHost: eventHost(env),
    calendar: (body, filename) => new Response(body, { headers: { 'content-type': ICS_TYPE, 'content-disposition': `inline; filename="${filename}"`, 'cache-control': 'public, no-cache', 'x-robots-tag': 'noindex', ...SECURITY_HEADERS } }),
  };
}

function neighborHttp(pack: Pack): NeighborHttp {
  return { page: privateHtml, redirect: (location) => redirect(location), refused, readForm, notFound: () => privateHtml(notFound(pack), 404) };
}

/** Emails about neighbor cards. The people who check reports get theirs when the site emails its staff. */
function mailToNeighbors(env: Env, db: Database, pack: Pack, origin: string): NeighborMail | null {
  const staff = (env.NOTICES || '').split(',').some((s) => s.trim().toLowerCase() === 'staff');
  return neighborMail(env, pack, origin, async () => (staff ? reportCheckers(accessSettings(env, pack), db) : []), () => testers(pack, accessSettings(env, pack), db));
}

/** What the Weather Service and the emergency office say now. Neither holds up the other. */
async function outsideNow(env: Env, pack: Pack, now: Date): Promise<Outside> {
  const [alerts, official] = await Promise.all([weatherAlerts(pack, now, env.WEATHER_SERVICE, log), officialPosts(pack, now, env.WEATHER_SERVICE, log)]);
  return { alerts, official };
}

/**
 * The home page, with what is new and the weather. It still opens when the database can't be read, and without
 * a reading its banner is the pack's picture as it is.
 */
async function home(env: Env, pack: Pack, url: URL, waitUntil?: (work: Promise<unknown>) => void): Promise<Response> {
  const now = new Date();
  const day = dayHere(pack, now);
  const preview = pack.theme.art?.homeBanner?.weather ? previewScene(url.searchParams, day.slice(0, 4)) : null;
  const [outside, reading] = await Promise.all([
    outsideNow(env, pack, now),
    preview ? null : weatherNow(pack, { now, fetcher: env.WEATHER_SERVICE, log, later: waitUntil }),
  ]);
  const scene = preview ?? (reading && sceneAt(pack.weather!.at, reading.sky, day, now));
  // A warning that's on now counts in a preview too.
  const live: LiveBanner | undefined = scene ? liveBanner(pack, { scene, reading, alerts: outside.alerts }) : undefined;
  let news: HomeNews = { ...outside, announcements: [], dates: [], now };
  let links: QuickLink[] | undefined;
  if (env.DB) {
    const [told, suggested] = await Promise.allSettled([newsNow(env.DB, pack, outside, now), linksNow(env.DB, pack, Number(day.slice(5, 7)))]);
    if (told.status === 'fulfilled') news = told.value;
    else log({ event: 'news', step: 'failed', reason: errorCode(told.reason) });
    if (suggested.status === 'fulfilled') links = suggested.value;
    else log({ event: 'suggested', step: 'failed', reason: errorCode(suggested.reason) });
  }
  // Asked for again each time, so an announcement shows as soon as it's published. Each browser keeps its own,
  // because the welcome shows only to someone new.
  return html(porch(pack, homeNews(pack, news), NEWS_STYLE, live, { helper: Boolean(env.DB && env.AI), links }), 200, { 'cache-control': 'private, no-cache' });
}

/** Who is asking for the public map: a signed-in person with a home here is a resident. */
async function mapLevel(request: Request, env: Env, signinOn: boolean): Promise<{ level: MapAudience; signedIn: boolean }> {
  const person = signinOn ? await currentPerson(env.DB!, request) : null;
  if (!person) return { level: 'everyone', signedIn: false };
  const homes = await homesFor(env.DB!, person.id);
  return { level: homes.length ? 'residents' : 'everyone', signedIn: true };
}

const MAP_FILE_TYPES: Record<string, string> = { json: 'application/json; charset=utf-8', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };

/** The news that is on the map now. The map still opens when it can't be read. */
async function newsNear(env: Env, pack: Pack, map: BuiltMap, level: MapAudience): Promise<NewsSpot[]> {
  try {
    return await newsOnMap(env.DB, map, level, today(timeZoneOf(pack), new Date()), Boolean(pack.community.calendar));
  } catch (err) {
    log({ event: 'news', step: 'map-failed', reason: errorCode(err) });
    return [];
  }
}

/**
 * The 3D map: its page, the plain list, the layers this person may see and the files behind
 * them. Everything is checked against `level` here, so the browser never gets what it shouldn't show.
 */
async function mapRoutes(request: Request, path: string, base: MapBase, level: MapAudience, env: Env, pack: Pack, map: BuiltMap, staff?: StaffMap): Promise<Response> {
  const open = base === '/map' && sameForAll(map);
  const page = (body: string, extra: Record<string, string> = {}) => html(body, 200, open ? extra : { ...PRIVATE_HEADERS, ...extra });
  const rest = path.slice(base.length);
  // What is going on where. Asked for again each time, so a notice is on the map as soon as it's published.
  const news = () => newsNear(env, pack, map, level);
  const fresh: Record<string, string> = open ? { 'cache-control': 'public, no-cache' } : {};
  if (rest === '/list') return page(mapList(pack, map, level, base, staff, await news()), fresh);
  if (rest === '/news.json') {
    const spots = await news();
    const res = json({ layers: spots.length ? [newsLayer(spots)] : [] });
    for (const [k, v] of Object.entries(open ? fresh : PRIVATE_HEADERS)) res.headers.set(k, v);
    return res;
  }
  if (!env.ASSETS) return privateHtml(mapOff(pack), 503);
  if (rest === '') return page(mapPage(pack, map, level, base, staff), MAP_HEADERS);
  if (rest === '/map.json') {
    const res = json(manifestFor(pack, map, level));
    if (!open) for (const [k, v] of Object.entries(PRIVATE_HEADERS)) res.headers.set(k, v);
    return res;
  }
  const name = /^\/files\/([0-9a-f]{32}\.(json|png|jpg|webp))$/.exec(rest);
  if (!name || !mayFetch(map, name[1], level)) return html(notFound(pack), 404, PRIVATE_HEADERS);
  // The name is a hash of the content. A file anyone may see can be kept for good; the rest
  // may be kept too, but the browser must ask each time, so losing access takes effect at once.
  const headers = new Headers({
    ...SECURITY_HEADERS,
    'content-type': MAP_FILE_TYPES[name[2]],
    'cache-control': map.files[name[1]] === 'everyone' ? 'public, max-age=31536000, immutable' : 'private, no-cache',
    etag: `"${name[1]}"`,
  });
  if (request.headers.get('if-none-match')?.includes(name[1])) return new Response(null, { status: 304, headers });
  const file = await env.ASSETS.fetch(new Request(new URL(`/map/files/${name[1]}`, request.url)));
  if (!file.ok) return html(notFound(pack), 404, PRIVATE_HEADERS);
  return new Response(file.body, { headers });
}

/** Asks the AI how to sort a request and for a draft of a reply, and keeps both for staff to use or not. Returns a problem to show and its status, or null. */
async function askForSuggestion(env: Env, db: Database, pack: Pack, id: string, user: DeskUser): Promise<[problem: string, status: number] | null> {
  if (!env.AI) return ["The AI isn't turned on for this site.", 503];
  const req = await findById(db, id, sharedOnly(user));
  if (!req || !mayRead(req)) return ["The AI doesn't read a request that is closed or that only the board sees.", 422];
  if (reviewedElsewhere(pack, req, { user })) return ['Open the review for this request. It has an AI first read of its own.', 422];
  const events = await eventsFor(db, id, true);
  const answers = await publishedAnswers(db, pack);
  const homeType = req.home_id ? (await db.prepare('SELECT home_type FROM homes WHERE id = ?').bind(req.home_id).first<{ home_type: string }>())?.home_type : undefined;
  const { sorting, ...rest } = await suggest({ db, ai: env.AI, model: env.AI_MODEL, pack, answers, homeType, uploads: Boolean(env.FILES) }, req, events);
  // Counts only: never the request or what came back.
  log({ event: 'request-suggest', status: rest.stopped ? 'stopped' : !sorting ? 'unavailable' : rest.reply ? 'done' : 'no-reply', sources: rest.sources.length, neurons: Math.round(rest.neurons * 10) / 10 });
  const dropped: [string, number] = ['Someone replied, closed the request or kept it to the board while the AI was reading, so nothing was kept.', 422];
  if (rest.stopped) return dropped;
  if (!sorting) return ["The AI didn't answer. Try again in a minute, or go on without it.", 503];
  const saved = await saveSuggestion(db, id, { sorting, ...rest }, Math.max(0, ...events.map((ev) => ev.id)), user.who);
  return saved ? null : dropped;
}

/**
 * What staff added to the map, for the staff map's own script. A POST saves one change first.
 * Either way the answer holds everything as it now is, so the map shows what others added too.
 */
async function mapAdded(request: Request, db: Database | undefined, map: BuiltMap, user: DeskUser, show: MapRequests): Promise<Response> {
  let result: SaveResult | Record<string, never> = {};
  if (request.method === 'POST') {
    if (!db) return refused(503, 'The records database is not connected.');
    const form = await readForm(request);
    if (!form) return refused(400, 'That form could not be read.');
    result = await saveNote(db, map, user.who, form, new Date(), show);
  }
  const added = notesForViewer(map, db ? await mapNotes(db, show) : { pins: [], flags: [], requests: [] });
  const res = json({ ...added, ...result }, 'status' in result ? result.status : 200);
  for (const [k, v] of Object.entries(PRIVATE_HEADERS)) res.headers.set(k, v);
  return res;
}

/**
 * The staff desk, for someone signed in to it. Every address belongs to an area of the desk
 * (src/roles.ts), and from here on `user.canAct` says what they may do in the area at hand.
 */
/** A desk page as this person gets it: with the staff menu, and without links to what they can't open. Files and downloads go as they are. */
async function asStaff(request: Request, res: Response, pack: Pack, user: DeskUser, path: string, env: Env): Promise<Response> {
  if (res.headers.has('content-disposition') || !res.headers.get('content-type')?.startsWith('text/html')) return res;
  const page = await res.text();
  const under = /<main id="content" data-under="([^"]*)"/.exec(page)?.[1];
  const facts = deskFacts(env, pack);
  const area = areaOf(path);
  const html = withStaffMenu(page, staffMenu(pack, user, path, under, await menuFacts(env.DB, pack, user, Boolean(facts.agents))), user.who, lookSwitch(pack, page), `/desk/help${area ? `#${area}` : ''}`);
  const landing = deskLanding(pack, user);
  const theirs = seesAll(user) ? html : openLinks(html, user);
  return guided(request, new Response(user.preview ? asPreview(theirs, user.preview) : theirs, res), pack, 'desk', () => deskTour(pack, user, landing, facts), landing);
}

/** What "Your privacy" says depends on it too. These are the same questions the forms ask before they promise anything. */
async function privacyFacts(env: Env, pack: Pack, signIn: boolean, notices: Notices | null): Promise<PrivacyFacts> {
  const { DB: db, AI: ai } = env;
  return {
    requests: Boolean(db),
    answers: Boolean(db) && (await hasAnswerForms(db!, pack)),
    boardOnly: Boolean(db) && canKeepToBoard(await everyone(accessSettings(env, pack), db!), pack.community.contacts.manager?.email),
    emailsStaff: Boolean(notices && (notices.staff.length || notices.board.length || notices.accounts)),
    emailsSender: Boolean(notices?.requester),
    files: Boolean(env.FILES),
    signIn,
    ask: Boolean(db && ai && pack.library && pack.community.assistant),
    aiOnRequests: Boolean(db && ai),
    cloudflareAi: (env.AI_MODEL || DEFAULT_MODEL).startsWith('@cf/'),
    check: Boolean(turnstileKey(env)),
    mail: Boolean(db && env.FILES && pack.community.mail),
  };
}

/** What Help says depends on what this site has turned on. */
const deskFacts = (env: Env, pack: Pack): DeskFacts => ({ agents: Boolean(agentAddress(env, pack)), ai: Boolean(env.AI) });

/** The staff desk. Everything here is closed until a role opens it. */
async function deskRoutes(request: Request, url: URL, path: string, env: Env, pack: Pack, signedIn: DeskUser, notices: Notices | null, later: Later): Promise<Response> {
  const isPost = request.method === 'POST';
  // A link to an application, such as the one in an email, leads to its review for someone who opens those and not requests.
  const applied = pack.reviews && env.DB && !isPost && !opens(signedIn, 'requests') && opens(signedIn, 'reviews') ? /^\/desk\/r\/([A-Z]-\d{4,})$/.exec(path) : null;
  if (applied && (await findById(env.DB!, applied[1], sharedOnly(signedIn)))?.kind === 'architectural') return redirect(reviewHref(applied[1]));
  if (!mayOpenDesk(signedIn, path)) {
    log({ event: 'desk', step: 'refused', reason: 'role', part: deskPart(path) });
    return privateHtml(closedPage(pack, signedIn), 403);
  }
  if (path === '/desk/help' && !isPost) {
    const facts = deskFacts(env, pack);
    return privateHtml(deskHelpPage(pack, signedIn, deskTour(pack, signedIn, deskLanding(pack, signedIn), facts), facts));
  }
  // This changes the person's own browser and no record, so it's open to a role that only looks.
  if (isPost && path === HIDE_CONNECT) return redirect('/desk', [hideConnect()]);
  const user = atPath(signedIn, path);
  if (isPost && !user.canAct) log({ event: 'desk', step: 'refused', reason: 'read-only', part: deskPart(path) });
  if (isPost && !user.canAct) return refused(403, user.canAct === signedIn.canAct ? 'This sign-in can look at the desk but not change anything.' : 'Your role can look at this part of the desk but not change anything in it.');
  const staff = user.who;
  // To someone whose role leaves out what only the board sees, those requests aren't there: not in a list, not as a page, not as a file.
  const shared = sharedOnly(user);
  const requestsOnMap: MapRequests = !opens(user, 'requests') ? 'none' : shared ? 'shared' : 'all';
  if ((path === '/desk/map' || path.startsWith('/desk/map/')) && mayOpen(pack.map, 'board')) {
    if (path === (isPost ? '/desk/map/save' : '/desk/map/added.json')) return mapAdded(request, env.DB, pack.map, user, requestsOnMap);
    const notes = path === '/desk/map/list' && env.DB ? await mapNotes(env.DB, requestsOnMap) : undefined;
    if (!isPost) return mapRoutes(request, path, '/desk/map', 'board', env, pack, pack.map, { canAct: user.canAct && Boolean(env.DB) && !user.preview, notes });
  }
  if (!env.DB) return privateHtml(notSetUp(pack));
  if (pack.board && (path === '/desk/board' || path.startsWith('/desk/board/'))) {
    const address = agentAddress(env, pack);
    const agents = address ? { address, staff: () => everyone(accessSettings(env, pack), env.DB!) } : null;
    return boardRoutes(request, url, path, env.DB, pack, user, boardHttp(pack, env), new Date(), env.CALENDAR_FEEDS === 'on', { ai: boardAi(env), log }, agents);
  }
  if (pack.forms && (path === '/desk/forms' || path.startsWith('/desk/forms/'))) return deskFormRoutes(request, url, path, env.DB, pack, user, formHttp(pack, env));
  if (path === '/desk/answers' || path.startsWith('/desk/answers/')) return deskAnswerRoutes(request, url, path, env.DB, pack, user, answerHttp(pack), { ai: env.AI, model: env.AI_MODEL, log });
  const cards = path === '/desk/neighbors' && (pack.community.neighbors ? pack : trialPack(pack));
  if (cards) return deskNeighborRoutes(request, url, path, env.DB, cards, user, neighborHttp(cards), { mail: mailToNeighbors(env, env.DB, cards, url.origin), later, testers: () => testers(pack, accessSettings(env, pack), env.DB!) });
  if (path === '/desk/news' || path.startsWith('/desk/news/')) return deskNewsRoutes(request, url, path, env.DB, pack, user, newsHttp(pack, env), () => outsideNow(env, pack, new Date()));
  if (pack.reviews && isReviewPath(path)) return reviewRoutes(request, url, path, env.DB, pack, user, boardHttp(pack, env), { ai: env.AI, model: env.AI_MODEL, notices, later, log });
  if (pack.community.visits && path === VISITS && !isPost) return visitRoutes(url, env.DB, pack, user, () => everyone(accessSettings(env, pack), env.DB!), (body) => privateHtml(body));
  const mail = path === MAIL || path.startsWith(`${MAIL}/`) ? mailSite(env, pack, url.origin) : null;
  if (mail) {
    if (path === MAIL && !isPost) await later(retryCopies(mail));
    return mailRoutes(request, url, path, mail, user, mailHttp(pack, env));
  }
  if (isAccountsPath(path)) return staffAccountRoutes(request, url, path, env.DB, pack, user, answerHttp(pack), accessSettings(env, pack), signInList(env, log));
  if (path === '/desk' && !isPost) {
    // The list of requests was here once, and people have links to its closed ones.
    if (url.searchParams.get('show') === 'closed') return redirect('/desk/requests?show=closed');
    // Someone with one part of the desk goes straight to it. The board room's front page is this one.
    const landing = deskLanding(pack, user);
    if (landing !== path) return redirect(landing);
    const day = today(timeZoneOf(pack));
    // What they can do on this page is what their role lets them do, not what they can do at this address.
    const ctx = { staff, user: signedIn, canAct: signedIn.canAct, path, thanks: url.searchParams.has('thanks'), today: day };
    const offer = Boolean(agentAddress(env, pack)) && !connectHidden(request);
    return privateHtml(deskHome(pack, ctx, await deskHomeFor(env.DB, pack, day, signedIn, offer)));
  }
  if (path === '/desk/requests' && !isPost) {
    const asked = url.searchParams.get('show');
    const show = asked === 'closed' || asked === 'spam' ? asked : 'open';
    // Someone who just marked one gets the list back, with a button in case it was a slip.
    const marked = /^[A-Z]-\d{4,}$/.test(url.searchParams.get('marked') || '') ? await findById(env.DB, url.searchParams.get('marked')!, shared) : null;
    return privateHtml(desk(pack, await listForDesk(env.DB, show, shared), show, marked?.spam_at && user.canAct ? marked.id : ''));
  }
  if (pack.community.signIn && path === '/desk/people' && !isPost) {
    const q = (url.searchParams.get('q') || '').trim().slice(0, 100);
    return privateHtml(peopleList(pack, await listPeople(env.DB, q, shared), q, opens(user, 'requests')));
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
      } else if (action === 'signout-everywhere') {
        await endAllSessions(env.DB, person.id, staff);
        return redirect(`/desk/people/${person.id}?signedout=1`);
      } else problems = ['Unknown action.'];
    }
    const linked = url.searchParams.get('linked');
    const notice = isPost ? '' : url.searchParams.has('signedout') ? 'signed-out' : linked === 'no-paint' ? 'no-paint' : linked ? 'linked' : '';
    const page = personPage(pack, staff, person, await homesFor(env.DB, person.id), opens(user, 'requests') ? await requestsFor(env.DB, person.id, shared) : null, await homeLabels(env.DB), user.canAct, await sessionCount(env.DB, person.id), problems, values, notice);
    return privateHtml(page, problems.length ? 422 : 200);
  }
  const about = /^\/desk\/r\/([A-Z]-\d{4,})(?:\/|$)/.exec(path);
  if (about && shared && !(await findById(env.DB, about[1], true))) return privateHtml(notFound(pack), 404);
  const file = /^\/desk\/r\/([A-Z]-\d{4,})\/f\/([^/]+)$/.exec(path);
  if (file) {
    const req = isPost ? null : await findById(env.DB, file[1], shared);
    // Someone who works on reviews and not requests gets an application's files, and no others.
    const theirs = req && (opens(user, 'requests') || (pack.reviews && req.kind === 'architectural'));
    return theirs ? serveFile(env, env.DB, req, file[2], true, shared) : refused(404, 'File not found.');
  }
  const one = /^\/desk\/r\/([A-Z]-\d{4,})$/.exec(path);
  if (one) {
    const id = one[1];
    const map = mayOpen(pack.map, 'board') ? pack.map : null;
    // Putting a request on the board's map takes a role that changes the map. Anyone else reads where it is.
    const onMap = opens(user, 'map', 'change') ? map : null;
    let problem = '';
    let typed = '';
    let status = 422;
    if (isPost) {
      const form = await readForm(request);
      if (!form) return refused(400, 'That form could not be read.');
      // A form can take a while to arrive, and the board may have kept the request to itself since.
      if (shared && !(await findById(env.DB, id, true))) return privateHtml(notFound(pack), 404);
      const action = String(form.get('action') || '');
      if (action === 'remove-file') {
        // Removing a file that's already gone changes nothing, so a second click is harmless.
        if (env.FILES) await removeFile(env.DB, env.FILES, id, String(form.get('file') || ''), staff, new Date(), shared);
        return redirect(`/desk/r/${id}`);
      }
      if (onMap && action.startsWith('map-')) {
        let done: SaveResult = { problem: 'Unknown action.', status: 422 };
        if (action === 'map-remove') done = await unplaceRequest(env.DB, staff, id, new Date(), requestsOnMap);
        else if (action === 'map-address') {
          const at = addressPlace(onMap, String(form.get('address') || ''));
          done = at ? await placeRequest(env.DB, onMap, staff, id, at[0], at[1], 'address', new Date(), requestsOnMap) : { problem: 'Choose an address from the list.', status: 422 };
        } else if (action === 'map-photo') {
          const photo = (await filesFor(env.DB, id)).find((f) => f.id === form.get('file') && !f.removed_at);
          done = await placeRequest(env.DB, onMap, staff, id, photo?.lon ?? NaN, photo?.lat ?? NaN, 'photo', new Date(), requestsOnMap);
        }
        if ('saved' in done) return redirect(`/desk/r/${id}#h-map`);
        problem = done.problem;
      }
      if (action === 'clear-suggestion') {
        await clearSuggestion(env.DB, id);
        return redirect(`/desk/r/${id}`);
      }
      if (action === 'suggest') {
        const done = await askForSuggestion(env, env.DB, pack, id, user);
        if (!done) return redirect(`/desk/r/${id}#h-ai`);
        [problem, status] = done;
      }
      let a: StaffAction | null = null;
      if (action === 'reply' || action === 'note') a = { action, text: String(form.get('text') || '') };
      else if (action === 'status') a = { action, status: String(form.get('status') || '') as Status };
      else if (action === 'sort') a = { action, kind: String(form.get('kind') || '') as Kind, urgency: String(form.get('urgency') || '') as Urgency, partId: String(form.get('part') || '') };
      else if (action === 'start-clock' || action === 'spam' || action === 'not-spam') a = { action };
      else if ((action === 'board-only' || action === 'share') && !shared) a = { action };
      else if (action === 'stop-clock') a = { action, clockId: Number(form.get('clock')) };
      // What someone wrote comes back with the page when it can't be saved.
      if (a?.action === 'reply' || a?.action === 'note') typed = a.text;
      const before = a?.action === 'status' ? (await findById(env.DB, id, shared))?.status : undefined;
      // The clock runs from a complete application, so what reviewers marked missing holds it here too.
      const starting = !problem && a?.action === 'start-clock' ? await findById(env.DB, id, shared) : null;
      const ready = starting && (await readyForClock(env.DB, pack, starting));
      if (ready && (await letterSent(env.DB, id))) problem = BEFORE_LETTER.otherwise;
      else if (ready?.missing.length) problem = "A reviewer marked something missing from this application, so the decision clock can't start yet.";
      if (!problem) problem = a ? (await applyStaffAction(env.DB, pack, id, staff, a, new Date(), shared, ready?.only)) || '' : 'Unknown action.';
      if (!problem && a && notices?.requester) {
        // Tell the sender about what they can see: replies, status changes and a started clock.
        const change: Change | null =
          a.action === 'reply' ? { kind: 'reply', text: a.text.trim() }
          : a.action === 'status' && before !== a.status ? { kind: 'status', status: a.status }
          : a.action === 'start-clock' ? { kind: 'clock' }
          : null;
        if (change) await later(noticeUpdate(env.DB, notices, id, change));
      }
      // Marking spam is one of many on a bad day, so it leads back to the list.
      if (!problem) return redirect(a?.action === 'spam' ? `/desk/requests?marked=${id}` : `/desk/r/${id}`);
    }
    const events = await eventsFor(env.DB, id, false);
    const clocks = await clocksFor(env.DB, id);
    const emails = await emailsFor(env.DB, id);
    const files = await filesFor(env.DB, id);
    const place = map && { map, place: await placeOf(env.DB, id) };
    const suggestion = await suggestionFor(env.DB, id);
    // Read last: if the board has kept the request to itself by now, someone who can't open those gets none of the above.
    const req = await findById(env.DB, id, shared);
    if (!req) return privateHtml(notFound(pack), 404);
    const requester = req.opened_by ? await requesterSummary(env.DB, req.opened_by) : null;
    const drafted = !isPost && url.searchParams.has('draft') && Boolean(suggestion?.reply) && mayRead(req);
    const help = { ai: Boolean(env.AI), suggestion, text: drafted ? forReplyBox(suggestion!.reply!) : typed, drafted };
    return staffHtml(pack, deskRequest(pack, staff, req, events, clocks, problem, user.canAct, requester, emails, files, place, { user, sharedNotes: (await everyone(accessSettings(env, pack), env.DB)).some((u) => opens(u, 'requests') && sharedOnly(u)), told: await letterSent(env.DB, id), maySpam: await maySpam(env.DB, id) }, help), problem ? status : 200);
  }
  return privateHtml(notFound(pack), 404);
}

/** Local development runs without https, at localhost or a number such as 127.0.0.1. A site always has a name. */
const onThisComputer = (hostname: string) => /^(?:localhost|[\d.]+|\[.+\])$/.test(hostname);

/**
 * Answers one request. `waitUntil` lets emails finish after the response is sent; without
 * it (in tests) they are sent before the response returns. `demoStaff` skips the desk's
 * sign-in. Only the demo in demo/ passes it, over made-up records; no setting turns it on.
 */
export async function handle(request: Request, env: Env = {}, pack: Pack = builtPack, waitUntil?: (work: Promise<unknown>) => void, demoStaff?: DeskUser): Promise<Response> {
  const looked = packFor(request, pack);
  const door: Door = {};
  const res = await withPublicHelp(request, await respond(request, env, looked, door, waitUntil, demoStaff), looked, env);
  const visit = pack.community.visits && env.DB ? seen(pack, request, res) : null;
  if (visit) {
    // A page never waits for this, and never fails because of it.
    const count = async () => countVisit(env.DB!, pack, visit, door.staff ?? (await staffElsewhere(request, env, pack)));
    const counted = count().catch((err) => log({ event: 'visits', step: 'failed', reason: err instanceof Error ? err.name : 'unknown' }));
    if (waitUntil) waitUntil(counted);
    else await counted;
  }
  const page = res.headers.get('content-type')?.startsWith('text/html');
  // A page kept from before someone chose light or dark is no longer the right one, and the Back button
  // shows a kept page without asking, whatever `vary` says.
  if (page && pack.theme.dark) res.headers.set('cache-control', 'no-store');
  // Only a pack that still gets its fonts from Google gives a page a reason to reach it.
  const policy = res.headers.get('content-security-policy');
  if (page && policy && !pack.fonts && pack.theme.fonts.googleFontsCss) {
    res.headers.set('content-security-policy', policy.replace("style-src 'self' 'unsafe-inline'", '$& https://fonts.googleapis.com').replace("font-src 'self'", '$& https://fonts.gstatic.com'));
  }
  return res;
}

/** Who came in by the staff door, for counting visits. */
interface Door {
  staff?: DeskUser;
}

/**
 * Someone signed in to the desk who is on another page of the site, or null. Cloudflare passes on who they
 * are only where it checks, and their browser sends the same signed note everywhere. This decides who a
 * visit is counted under and nothing else: the desk goes by what Cloudflare itself passes on.
 */
async function staffElsewhere(request: Request, env: Env, pack: Pack): Promise<DeskUser | null> {
  const note = request.headers.get(ACCESS_HEADER) || /(?:^|;)\s*CF_Authorization=([\w.-]+)/.exec(request.headers.get('cookie') || '')?.[1];
  if (!note) return null;
  const settings = accessSettings(env, pack);
  // Looked up without noting that they were on the desk, because they weren't.
  const roleOf = async (email: string) => (await everyone(settings, env.DB!)).find((u) => u.who === email)?.access ?? null;
  return deskUser(new Request(request.url, { headers: { [ACCESS_HEADER]: note } }), { ...settings, roleOf });
}

/** The tours outside the staff desk: one for anyone, and one for someone on their own page. */
function withPublicHelp(request: Request, res: Response, pack: Pack, env: Env): Promise<Response> | Response {
  const { pathname } = new URL(request.url);
  if (/^\/desk(\/|$)/.test(pathname)) return res;
  const tours = { site: () => siteTour(pack, { ai: Boolean(env.AI) }), home: () => homeTour(pack) };
  // Someone on one of the two tours keeps it on the other's pages. With no tour going, their own page offers its own.
  const tour = onTour(request, tours) ?? (/^\/me\/?$/.test(pathname) ? 'home' : 'site');
  return guided(request, res, pack, tour, tours[tour], tour === 'home' ? '/me' : '/');
}

async function respond(request: Request, env: Env, pack: Pack, door: Door, waitUntil?: (work: Promise<unknown>) => void, demoStaff?: DeskUser): Promise<Response> {
  const asked = new URL(request.url);
  // The agents' own hostname never moves with the site, even if it's on the list of old ones.
  const move = isAgentHost(env, asked.hostname) ? null : moved(env, asked);
  // A file an old address answers for itself is the new address's file, links and all.
  const url = move?.inPlace ? new URL(move.to) : asked;
  const method = request.method;
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const isPost = method === 'POST';
  // An old address forwards straight to the new one, which is https, further down.
  if (asked.protocol === 'http:' && !onThisComputer(asked.hostname) && (!move || move.inPlace)) {
    log({ event: 'http', step: isPost ? 'refused' : 'forwarded' });
    if (isPost) return refused(403, 'This site needs a secure connection, so nothing was sent. Open it again with https at the start of the address.');
    return new Response(null, { status: 301, headers: { location: `https${asked.href.slice(4)}`, ...SECURITY_HEADERS, 'cache-control': 'private, max-age=3600' } });
  }
  // The agents' own hostname answers agents and nothing else, whether or not they're turned on.
  if (isAgentHost(env, url.hostname)) return agentDoor(request, url, env, pack, { access: accessSettings(env, pack), refused, read: (r, limit) => readCapped(r.body, limit), headers: { ...SECURITY_HEADERS, ...PRIVATE_HEADERS }, log });
  if (method !== 'GET' && method !== 'HEAD' && !isPost) {
    return new Response('Method not allowed', { status: 405, headers: { allow: 'GET, HEAD, POST', ...SECURITY_HEADERS } });
  }
  if (move && isPost) return refused(409, `This site has moved to ${new URL(move.to).origin}, so nothing was sent. Go back to copy what you wrote, then send it from there.`);
  // Browsers keep a permanent forward for good unless it says for how long, and a site may have to move back.
  if (move && !move.inPlace) return new Response(null, { status: 301, headers: { location: move.to, ...SECURITY_HEADERS, 'cache-control': 'private, max-age=3600' } });
  if (isPost && !sameOrigin(request, url)) {
    log({ event: 'form', step: 'refused', reason: 'other-site' });
    return refused(403, 'This form must be sent from this site.');
  }
  if (path === LOOK_PATH && pack.theme.dark) {
    const chosen = isPost ? lookCookie((await readForm(request))?.get('look')) : null;
    return redirect(pageBefore(request, url), chosen ? [chosen] : []);
  }
  // "Not now" on a welcome. It comes back to the page it was on.
  if (path === WELCOME_PATH) {
    const turnedDown = isPost ? seenCookie(request, (await readForm(request))?.get('tour')) : null;
    return redirect(pageBefore(request, url), turnedDown ? [turnedDown] : []);
  }
  const db = env.DB;
  const notices = db ? noticesFrom(env, pack, url.origin, (req) => accountsToTell(accessSettings(env, pack), db, req)) : null;
  const later: Later = async (work) => {
    if (waitUntil) waitUntil(work);
    else await work;
  };

  // Resident sign-in. Staff use Cloudflare Access for the desk instead.
  const signinOn = Boolean(pack.community.signIn && env.DB && env.EMAIL && env.EMAIL_FROM);
  if (ACCOUNT_PATH.test(path)) {
    if (!pack.community.signIn) return html(notFound(pack), 404);
    if (!signinOn) return privateHtml(signinOff(pack), 503);
    return accountRoutes(request, url, path, env.DB!, env, pack, notices, later);
  }

  // Neighbor cards, Lend a hand and messages, for people linked to a home. While a site tries them out, anyone
  // else is told there is no such page.
  if (isNeighborsPath(path)) {
    const whoTries = async () => (signinOn ? testers(pack, accessSettings(env, pack), env.DB!) : null);
    const trying = await whoTries();
    const tester = trying && (await currentPerson(env.DB!, request));
    const cards = pack.community.neighbors ? pack : tester && trying.includes(tester.email) ? trialPack(pack) : null;
    if (cards) {
      if (path === QUILT_PATH && !isPost) return svg(quiltPicture(cards), trying ? PRIVATE_HEADERS : {});
      if (!signinOn) return privateHtml(signinOff(cards), 503);
      return neighborRoutes(request, url, path, env.DB!, cards, neighborHttp(cards), { mail: mailToNeighbors(env, env.DB!, cards, url.origin), later, allowed: () => underFormLimit(env, request, 'neighbors'), testers: whoTries });
    }
    // A browser that kept this answer would still show it once a tester has signed in.
    if (pack.community.neighborsTrial && !isPost) return html(notFound(pack), 404, { 'cache-control': 'no-store' });
  }

  // Requests from owners and residents.
  if (path === '/request') {
    if (!env.DB) return privateHtml(notSetUp(pack));
    const s = await sending(request, env, env.DB, pack, signinOn, notices, later);
    const manager = pack.community.contacts.manager?.email;
    const offerBoardOnly = canKeepToBoard(await everyone(accessSettings(env, pack), env.DB), manager);
    const formPage = (values: Record<string, string>, problems: string[], status = 200, offerBoard = offerBoardOnly) =>
      privateHtml(requestForm(pack, values, problems, s.person?.email, s.emailsSender, s.check, s.uploads, offerBoard, s.aiHelps, s.filesOff), status, { check: Boolean(s.check), spot: hasPhotos(pack.map) });
    if (!isPost) {
      // A kind of request with a form of its own is asked for there, unless the link brings words to fill in here.
      const own = formForKind(pack, url.searchParams.get('kind') || '');
      const part = url.searchParams.get('part') || '';
      if (own && (!part || fieldOf(own, 'part')) && !['title', 'body', 'where', 'urgency'].some((k) => url.searchParams.get(k))) {
        return redirect(`/forms/${own.id}${part ? `?part=${encodeURIComponent(part.slice(0, 64))}` : ''}`);
      }
      // Links can fill in the form, such as the Ask page's "send your question" (docs/requests.md).
      const values: Record<string, string> = {};
      for (const [k, max] of [['kind', 40], ['to', 8], ['part', 64], ['title', 140], ['body', 2000], ['where', 200], ['urgency', 10]] as const) {
        const v = url.searchParams.get(k);
        if (v) values[k] = v.slice(0, max);
      }
      if (s.person) Object.assign(values, { name: s.person.display_name || '', email: s.person.email, phone: s.person.phone || '' });
      return formPage(values, []);
    }
    const got = await s.read();
    if (got instanceof Response) return got;
    if (!got.form) return formPage({}, got.problems, got.status);
    const typed = Object.fromEntries([...got.form.entries()].filter(([, v]) => typeof v === 'string').map(([k, v]) => [k, String(v)]));
    const again = s.chooseAgain(got.form);
    const tooMany = await s.tooMany();
    if (tooMany.length) return formPage(typed, [...tooMany, ...again], 429);
    const { request: parsed, problems } = parseRequestForm(got.form, pack, offerBoardOnly);
    const marked = generalSpot(pack, typed.spot || '');
    if (!marked) problems.push(SPOT_PROBLEM);
    if (parsed) problems.push(...(await s.noPerson(got.form)));
    const attached = await s.files(got.form);
    problems.push(...attached.problems);
    if (!parsed || problems.length) return formPage(typed, [...problems, ...again], 422);
    // A form with photos takes a while to arrive, and the manager may have been given a role that opens these since.
    const kept = parsed.boardOnly ? { ...keptFromManager(accessSettings(env, pack), manager), instead: () => formPage(typed, [CANT_KEEP, ...again], 409, false) } : undefined;
    return s.send({ ...parsed, ...marked }, attached.files, kept);
  }

  // The community pack's own forms.
  const formPath = pack.forms ? FORM_PATH.exec(path) : null;
  // A form staff started stays at its address, even if the pack has no public forms left.
  if (formPath && (hasForms(pack) || formPath[1]?.includes('/'))) {
    if (!env.DB) return privateHtml(notSetUp(pack));
    return formRoutes(request, url, formPath[1], env.DB, pack, signinOn, await sending(request, env, env.DB, pack, signinOn, notices, later), formHttp(pack, env));
  }

  const track = /^\/r\/([A-Za-z0-9_-]{20,64})(?:\/f\/([^/]+))?$/.exec(path);
  if (track) {
    if (!env.DB) return privateHtml(notSetUp(pack));
    const token = track[1];
    const req = await findByToken(env.DB, token);
    if (!req) return privateHtml(trackingMissing(pack), 404);
    if (track[2]) return isPost ? refused(405, 'Method not allowed') : serveFile(env, env.DB, req, track[2], false);
    const person = signinOn ? await currentPerson(env.DB, request) : null;
    let problems: string[] = [];
    if (isPost) {
      const allowed = formLimit(request, env, 'message');
      const posted = env.FILES ? await readUploadForm(request, allowed) : { form: await readForm(request), tooBig: false };
      if (String(posted.form?.get('action') || '') === 'claim') {
        if (person) await claimRequest(env.DB, req.id, person.id);
        return redirect(`/r/${token}?claimed=1`);
      }
      const result = await addFromSender(env, env.DB, req, posted, allowed, notices, later);
      if (result === 'added') return redirect(`/r/${token}?added=1`);
      if (result === 'slow') return redirect(`/r/${token}?slow=1`);
      if (result === 'empty') return redirect(`/r/${token}`);
      problems = result;
    }
    // Right after sending, show where the link is going, so a typo can be caught.
    // Only for a few minutes: later, the tracking page shows no contact details.
    const fresh = url.searchParams.has('new') && Date.now() - Date.parse(req.created_at) < 10 * 60_000;
    const emailTo = fresh && notices?.requester ? await requesterAddress(env.DB, req) : null;
    const filesFailed = url.searchParams.get('files') === 'failed' ? ` The files couldn't be saved, though. Please add them again under "Add details".` : '';
    const notice = url.searchParams.has('new')
      ? `Request ${req.id} is in. Bookmark or save this page's address: it's your private link to this request.${emailTo ? ` We're also emailing the link to ${emailTo}.` : ''}${filesFailed}`
      : url.searchParams.has('added')
        ? 'Your message was added.'
        : url.searchParams.has('slow')
          ? "You've sent several messages in the last minute. Please wait a minute, then send yours again."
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
    const attach = { files: await filesFor(env.DB, req.id), base: `/r/${token}/f/`, uploads: Boolean(env.FILES), filesOff: filesOff(env), problems };
    const page = trackingPage(pack, `/r/${token}`, req, await eventsFor(env.DB, req.id, true), await clocksFor(env.DB, req.id), notice, extra, attach);
    return privateHtml(page, problems.length ? 422 : 200);
  }

  // A live calendar link, for calendar apps that can't sign in. The secret in the address is the key.
  const feed = FEED_PATH.exec(path);
  if (feed) {
    if (env.CALENDAR_FEEDS !== 'on' || !env.DB || !pack.board) return html(notFound(pack), 404);
    if (isPost) return refused(405, 'Method not allowed');
    const row = await feedFor(env.DB, feed[1]);
    // A link is good for as long as the person who made it can open the board room.
    const maker = row && (await everyone(accessSettings(env, pack), env.DB)).find((u) => u.who === row.created_by);
    if (!row || !maker || !opens(maker, 'board')) {
      log({ event: 'feed', step: 'unknown' });
      return new Response('This calendar link is turned off or was never made.', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS, ...PRIVATE_HEADERS } });
    }
    log({ event: 'feed', step: 'served', meetings: Boolean(row.only_meetings) });
    const body = await boardCalendarFile(env.DB, pack, url.origin, Boolean(row.only_meetings), new Date(), 'PT1H', eventHost(env));
    return new Response(body, { headers: { 'content-type': ICS_TYPE, 'content-disposition': 'inline; filename="board-calendar.ics"', ...SECURITY_HEADERS, ...PRIVATE_HEADERS } });
  }

  // Staff sign in through Cloudflare Access, so its own address signs them out. This comes before the
  // staff check, so someone signed in with the wrong email can switch.
  if (path === '/desk/sign-out' && !isPost) return redirect(env.ACCESS_TEAM_DOMAIN && !demoStaff ? '/cdn-cgi/access/logout' : '/');

  // The staff desk, behind Cloudflare Access.
  if (path === '/desk' || path.startsWith('/desk/')) {
    const found = demoStaff ?? await deskUser(request, accessSettings(env, pack));
    const user = found && env.DB && pack.community.mail ? { ...found, offices: await officesOf(env.DB, found.who) } : found;
    if (!user) {
      log({ event: 'desk', step: 'refused', reason: 'not-staff', part: deskPart(path) });
      return privateHtml(staffOnly(pack), 403);
    }
    door.staff = user;
    // An administrator may be looking as another role. From here on they are that role, and nothing they send is saved.
    const shown = await lookingAs(request, env.DB, user);
    if (isPost && path === PREVIEW && env.DB && mayPreview(user)) {
      const role = await roleToSee(env.DB, (await readForm(request))?.get('role'));
      if (role) return redirect('/desk', [startLooking(role.id)]);
      return redirect(shown.preview ? `${ACCOUNTS}/roles/${shown.preview.id}` : ACCOUNTS, [stopLooking()]);
    }
    if (isPost && (shown.preview || isMarked(url))) {
      log({ event: 'desk', step: 'refused', reason: 'preview', part: deskPart(path) });
      return asStaff(request, privateHtml(notSavedPage(pack, shown.preview?.name ?? null), 403), pack, shown, path, env);
    }
    return asStaff(request, await deskRoutes(request, url, path, env, pack, shown, notices, later), pack, shown, path, env);
  }

  // The knowledge base: questions and answers from the records database, or the pack until staff bring them in.
  if (FAQ_PATH.test(path)) {
    const siteKey = turnstileKey(env);
    const problems = async (form: FormData) => {
      if (!(await underFormLimit(env, request, 'suggest'))) return [FORM_LIMIT_PROBLEM];
      return (await passesTurnstile(env, request, form)) ? [] : [TURNSTILE_PROBLEM];
    };
    return answerRoutes(request, url, path, env.DB, pack, { check: siteKey ? turnstileField(siteKey) : '', problems }, answerHttp(pack));
  }

  // The residents' calendar. Calendar apps follow /calendar.ics, so it answers without a sign-in of its own.
  if (pack.community.calendar && CALENDAR_PATH.test(path)) {
    if (isPost) return refused(405, 'Nothing to send here.');
    return calendarRoutes(path, env.DB, pack, (env.SITE_URL || url.origin).replace(/\/+$/, ''), newsHttp(pack, env));
  }

  // The helper as a download for people's own AI apps, put together now so its answers are today's.
  const download = pack.skill && !isPost ? /^\/ask\/helper\.(zip|txt)$/.exec(path)?.[1] : undefined;
  if (pack.skill && download) {
    const site = (env.SITE_URL || url.origin).replace(/\/+$/, '');
    const answers = answersAsFile(pack, await publishedAnswers(env.DB, pack));
    const day = today(timeZoneOf(pack));
    const at = { site, agents: Boolean(agentAddress(env, pack)), answers, day };
    const body = download === 'zip' ? skillZip(pack.skill, at) : skillText(pack.skill, pack.community.assistant!.name, at);
    return new Response(body, {
      headers: {
        'content-type': download === 'zip' ? 'application/zip' : 'text/plain; charset=utf-8',
        'content-disposition': `attachment; filename="${pack.skill.name}.${download}"`,
        'cache-control': 'public, no-cache',
        'x-robots-tag': 'noindex',
        ...SECURITY_HEADERS,
      },
    });
  }

  // Ask: one box. Words are searched with no AI, and a question also goes to the AI helper, which answers from
  // the published answers and the document library. Only a POST asks it, so links and crawlers can't spend the
  // AI allowance. Nothing asked here is stored or cached.
  if (path === '/ask') {
    const assistant = pack.community.assistant;
    if (!assistant || !pack.library) return html(notFound(pack), 404);
    const agents = Boolean(agentAddress(env, pack));
    const form = isPost ? await readForm(request) : null;
    if (isPost && !form) return refused(400, 'That form could not be read.');
    const question = String((form ? form.get('q') : url.searchParams.get('q')) || '').replace(/\s+/g, ' ').trim();
    const typed = question.slice(0, QUESTION_MAX);
    if (!env.DB || (!env.AI && !typed)) return privateHtml(askPage(pack, { question: typed, problem: 'off', agents }), 503);
    if (!isPost && !typed) return html(askPage(pack, { question: '', agents }));
    const known = { answers: await publishedAnswers(env.DB, pack), homeTypes: pack.community.homeTypes, maintenance: pack.maintenance, calls: pack.safety?.call };
    const siteKey = turnstileKey(env);
    const check = siteKey ? turnstileField(siteKey, true) : '';
    const page = async (v: AskView, status = 200) => {
      const matches = v.result || v.problem === 'short' || v.problem === 'long' ? undefined : await findMatches(env.DB!, v.question, known);
      return askHtml(pack, askPage(pack, { ...v, matches, check, agents }), status);
    };
    if (!env.AI) return page({ question: typed, problem: 'off' }, isPost ? 503 : 200);
    if (!isPost) {
      const ask = isQuestion(typed) || url.searchParams.has('ask');
      if (!ask || !askable(typed)) return page({ question: typed });
      // Someone who came from a page of this site pressed Ask there. From anywhere else, they press it here.
      return page({ question: typed, asking: request.headers.get('sec-fetch-site') === 'same-origin' ? 'now' : 'press' });
    }
    if (question.length > QUESTION_MAX) return page({ question: typed, problem: 'long' }, 422);
    if (!askable(question)) return page({ question, problem: 'short' }, 422);
    if (!(await underLimit(env.ASK_LIMIT, visitorKey(request)))) return page({ question, problem: 'busy' }, 429);
    if (!(await passesTurnstile(env, request, form!))) return page({ question, problem: 'check' }, 422);
    const result = await askLibrary({ db: env.DB, ai: env.AI, model: env.AI_MODEL, assistantName: assistant.name, communityName: pack.community.name, notes: pack.helperNotes, ...known }, question);
    // Counts only, for watching the free allowance. Never the question.
    console.log(JSON.stringify({ event: 'ask', status: result.status, report: result.report, sources: result.sources.length, cited: result.cited.length, neurons: Math.round(result.neurons * 10) / 10 }));
    const boardOnly = result.report === 'concern' && canKeepToBoard(await everyone(accessSettings(env, pack), env.DB), pack.community.contacts.manager?.email);
    return page({ question, result, boardOnly });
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
      return html(libraryHome(pack, docs, q, results, docId, await lastChecked(env.DB)));
    }
    const m = /^\/library\/([a-z0-9][a-z0-9-]{0,63})(?:\/(\d{1,4}))?$/.exec(path);
    const doc = m ? await getDocument(env.DB, m[1]) : null;
    if (!m || !doc) return html(notFound(pack), 404);
    if (m[2] === undefined) return html(documentPage(pack, doc, q, doc.pages === null ? await readPage(env.DB, doc.id, null, q) : null));
    const page = Number(m[2]);
    if (doc.pages === null || page < 1 || page > doc.pages) return html(notFound(pack), 404);
    return html(pageView(pack, doc, page, await readPage(env.DB, doc.id, page, q), q));
  }

  // The 3D map, for whoever its audience is. Board-only maps and layers are under /desk/map.
  if ((path === '/map' || path.startsWith('/map/')) && pack.map && pack.map.manifest.audience !== 'board') {
    const { level, signedIn } = await mapLevel(request, env, signinOn);
    if (mayOpen(pack.map, level)) return mapRoutes(request, path, '/map', level, env, pack, pack.map);
    if (path !== '/map' && path !== '/map/list') return html(notFound(pack), 404, PRIVATE_HEADERS);
    return signedIn ? privateHtml(mapForResidents(pack), 403) : redirect('/signin?notice=needed');
  }

  switch (path) {
    case '/':
      return home(env, pack, url, waitUntil);
    case '/emergency': {
      if (!pack.safety) return html(notFound(pack), 404);
      const now = new Date();
      return html(emergencyPage(pack, await outsideNow(env, pack, now), now), 200, { 'cache-control': 'public, no-cache' });
    }
    case '/explorer': {
      const page = explorer(pack, url);
      return page ? html(page) : html(notFound(pack), 404);
    }
    case '/help':
      return html(helpPage(pack, { ai: Boolean(env.AI) }));
    case PRIVACY_PATH: {
      const page = privacyPage(pack, await privacyFacts(env, pack, signinOn, notices));
      return page ? html(page) : html(notFound(pack), 404);
    }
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

/**
 * Takes in one email: for one of the board's shared addresses, or forwarded to someone's private inbox.
 * An error here makes the sender's mail system try again later.
 */
export async function handleEmail(message: InboundMessage, env: Env, pack: Pack = builtPack): Promise<void> {
  const to = officeIn(pack, message.to);
  const site = to && mailSite(env, pack, env.SITE_URL);
  if (site?.files) {
    await receiveMail(message, to!, site);
    return retryCopies(site);
  }
  if (to) return message.setReject("This address doesn't take mail yet.");
  const db = env.INTAKE_ADDRESS ? env.DB : undefined;
  await receiveEmail(message, db, db ? await inboxOwners(accessSettings(env, pack), db) : [], log, timeZoneOf(pack));
}

export default {
  async fetch(request: Request, env: Env, ctx: { waitUntil(work: Promise<unknown>): void }): Promise<Response> {
    return handle(request, env, builtPack, (work) => ctx.waitUntil(work));
  },
  async email(message: InboundMessage, env: Env): Promise<void> {
    return handleEmail(message, env);
  },
};
