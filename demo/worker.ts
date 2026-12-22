// The public demo: the real app with the made-up community in packs/demo.
//
// Pages without records are answered here. Everything else runs in a DemoSandbox: a
// shared read-only copy until the visitor sends their first form, then a private copy of
// their own that lasts a day. Settings are in wrangler.demo.jsonc; docs/demo.md explains it.

import buildJson from '../src/generated/demo.json' with { type: 'json' };
import { handle, sameOrigin } from '../src/index.ts';
import { today } from '../src/clocks.ts';
import { base64url, timeZoneOf } from '../src/requests.ts';
import { cookie, readCookie } from '../src/signin.ts';
import { underLimit, visitorKey, type RateLimiter } from '../src/guard.ts';
import { COPY_HEADER, COPY_HOURS, DemoSandbox, GONE_HEADER, PAGE_HEADERS, type Copy, type DemoBuild, type DemoEnv, type SandboxStorage } from './sandbox.ts';
import { aboutPage, withDemoBar } from './pages.ts';

const build = buildJson as unknown as DemoBuild;
const COPY_COOKIE = '__Host-demo';

interface Stub {
  fetch(request: Request): Promise<Response>;
}

export interface WorkerEnv extends DemoEnv {
  SANDBOX: { idFromName(name: string): unknown; get(id: unknown): Stub };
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

const SHARED = /^\/(library(\/.*)?|ask)$/;
const RECORDS = /^\/(request|r\/.*|desk(\/.*)?|map(\/.*)?|me(\/.*)?|signin(\/.*)?|signout|demo\/(inbox|signin))$/;

export async function demo(request: Request, env: WorkerEnv, now = new Date()): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const reading = request.method === 'GET' || request.method === 'HEAD';

  const send = (name: string, copy: Copy, from: Request): Promise<Response> => {
    const forwarded = new Request(from);
    forwarded.headers.set(COPY_HEADER, copy);
    return env.SANDBOX.get(env.SANDBOX.idFromName(`${build.version}/${name}`)).fetch(forwarded);
  };
  const shared = () => send(`shared/${today(timeZoneOf(build.pack), now)}`, 'shared', request);

  if (SHARED.test(path)) return shared();
  if (!RECORDS.test(path)) {
    if (path === '/demo' && reading) return withBar(new Response(aboutPage(build.pack, build.packFiles), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300', ...PAGE_HEADERS } }));
    return withBar(await handle(request, {}, build.pack));
  }

  if (!reading) {
    if (request.method !== 'POST' || !sameOrigin(request, url)) return plain(403, 'This form must be sent from this site.');
    if (!(await underLimit(env.SEND_LIMIT, visitorKey(request)))) return plain(429, "You've sent a lot in the last minute. Please wait a minute, then try again.");
  }
  const mine = readCookie(request, COPY_COOKIE);
  if (mine) {
    const answer = await send(`visitor/${mine}`, 'visitor', reading ? request : request.clone());
    if (!answer.headers.has(GONE_HEADER)) return answer;
  }
  if (reading) return shared();

  // The first form a visitor sends starts their own copy.
  if (!(await underLimit(env.COPY_LIMIT, visitorKey(request)))) return plain(429, 'The demo is busy. Please wait a minute, then try again.');
  const token = base64url(crypto.getRandomValues(new Uint8Array(24)));
  const answer = await send(`visitor/${token}`, 'new', request);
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

export default { fetch: (request: Request, env: WorkerEnv) => demo(request, env) };
