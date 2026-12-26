// The public demo: the real app with the made-up community in packs/demo.
//
// Pages without records are answered here. Everything else runs in a DemoSandbox: a
// shared read-only copy until the visitor sends their first form, then a private copy of
// their own that lasts a day. Settings are in wrangler.demo.jsonc; docs/demo.md explains it.

import buildJson from '../src/generated/demo.json' with { type: 'json' };
import { handle, sameOrigin } from '../src/index.ts';
import { CALENDAR_PATH } from '../src/news-routes.ts';
import { PRIVACY_PATH } from '../src/privacy.ts';
import { base64url } from '../src/requests.ts';
import { cookie, readCookie } from '../src/signin.ts';
import { underLimit, visitorKey, type RateLimiter } from '../src/guard.ts';
import { COPY_HEADER, COPY_HOURS, COUNTER, DemoSandbox, DESK_COOKIE, DESK_PATH, GONE_HEADER, PAGE_HEADERS, SEATS, seatNamed, sharedCopy, type Copy, type DemoBuild, type DemoEnv, type SandboxStorage } from './sandbox.ts';
import { seen } from '../src/visits.ts';
import { aboutPage, VISITS_PATH, withDemoBar } from './pages.ts';

const build = buildJson as unknown as DemoBuild;
const COPY_COOKIE = '__Host-demo';

export interface WorkerEnv extends DemoEnv {
  SANDBOX: NonNullable<DemoEnv['SANDBOX']>;
  /** Private copies one address may start in a minute. */
  COPY_LIMIT?: RateLimiter;
  /** Forms one address may send in a minute, on top of the app's own limits. The desk has none, because its staff are trusted; here everyone is staff. */
  SEND_LIMIT?: RateLimiter;
}

/** The Durable Object class. wrangler.demo.jsonc names it. */
export class Sandbox extends DemoSandbox {
  constructor(state: { storage: SandboxStorage }, env: DemoEnv) {
    super(state, env, build);
  }
}

/** The same for every visitor. */
const SHARED = /^\/library(\/.*)?$/;
const RECORDS = /^\/(faq(\.md|\/.*)?|request|r\/.*|forms(\/.*)?|desk(\/.*)?|map(\/.*)?|neighbors(\/(?!quilts\.svg$).*)?|me(\/.*)?|signin(\/.*)?|signout|demo\/(inbox|signin))$/;

/** The demo's answer. Who came is counted once it's on its way. */
export async function demo(request: Request, env: WorkerEnv, now = new Date(), waitUntil?: (work: Promise<unknown>) => void): Promise<Response> {
  const response = await answer(request, env, now);
  const visit = seen(build.pack, request, response);
  if (visit) {
    const counted = counter(env, new Request(`https://demo.invalid${VISITS_PATH}`, { method: 'POST', body: JSON.stringify(visit) })).catch(() => undefined);
    if (waitUntil) waitUntil(counted);
    else await counted;
  }
  return response;
}

function counter(env: WorkerEnv, request: Request): Promise<Response> {
  request.headers.set(COPY_HEADER, 'counter');
  return env.SANDBOX.get(env.SANDBOX.idFromName(COUNTER)).fetch(request);
}

async function answer(request: Request, env: WorkerEnv, now: Date): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const reading = request.method === 'GET' || request.method === 'HEAD';

  const send = (name: string, copy: Copy, from: Request): Promise<Response> => {
    const forwarded = new Request(from);
    forwarded.headers.set(COPY_HEADER, copy);
    return env.SANDBOX.get(env.SANDBOX.idFromName(name)).fetch(forwarded);
  };
  const shared = () => send(sharedCopy(build, now), 'shared', request);

  const mine = readCookie(request, COPY_COOKIE);
  const own = async (): Promise<Response | null> => {
    const answer = mine ? await send(`${build.version}/visitor/${mine}`, 'visitor', reading ? request : request.clone()) : null;
    return answer?.headers.has(GONE_HEADER) ? null : answer;
  };

  if (SHARED.test(path)) return shared();
  // The home page and the calendar show what this visitor may have announced, the helper reads the answers
  // they may have changed, and the privacy page depends on whose role opens requests. Looking or asking
  // never starts a copy.
  if (path === '/' || path === '/ask' || path.startsWith('/ask/') || path === PRIVACY_PATH || CALENDAR_PATH.test(path)) return (await own()) ?? shared();
  if (path === DESK_PATH && reading) {
    const seat = seatNamed(url.searchParams.get('as'));
    return new Response(null, { status: 303, headers: { location: '/desk', 'cache-control': 'no-store', 'set-cookie': seat ? cookie(DESK_COOKIE, SEATS[seat], COPY_HOURS * 3600) : cookie(DESK_COOKIE, '', 0) } });
  }
  if (!RECORDS.test(path)) {
    if (path === '/demo' && reading) return withBar(new Response(aboutPage(build.pack, build.packFiles), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300', ...PAGE_HEADERS } }));
    if (path === VISITS_PATH && reading) return counter(env, new Request(request.url));
    // Nothing here asks the AI. Help and the tours only say whether the site has one.
    return withBar(await handle(request, { AI: env.AI }, build.pack));
  }

  if (!reading) {
    if (request.method !== 'POST' || !sameOrigin(request, url)) return plain(403, 'This form must be sent from this site.');
    if (!(await underLimit(env.SEND_LIMIT, visitorKey(request)))) return plain(429, "You've sent a lot in the last minute. Please wait a minute, then try again.");
  }
  const answered = await own();
  if (answered) return answered;
  if (reading) return shared();

  // The first form a visitor sends starts their own copy.
  if (!(await underLimit(env.COPY_LIMIT, visitorKey(request)))) return plain(429, 'The demo is busy. Please wait a minute, then try again.');
  const token = base64url(crypto.getRandomValues(new Uint8Array(24)));
  const answer = await send(`${build.version}/visitor/${token}`, 'new', request);
  const headers = new Headers(answer.headers);
  headers.append('set-cookie', cookie(COPY_COOKIE, token, COPY_HOURS * 3600));
  return new Response(answer.body, { status: answer.status, headers });
}

async function withBar(response: Response): Promise<Response> {
  if (!(response.headers.get('content-type') || '').startsWith('text/html')) return response;
  return new Response(withDemoBar(await response.text(), build.pack), response);
}

function plain(status: number, text: string): Response {
  return new Response(text, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
}

export default { fetch: (request: Request, env: WorkerEnv, ctx: { waitUntil(work: Promise<unknown>): void }) => demo(request, env, new Date(), (work) => ctx.waitUntil(work)) };
