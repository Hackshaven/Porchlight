// One visitor's private copy of the demo: a small SQLite database inside a Durable Object,
// filled with made-up people and requests, and the real app running on top of it.
//
// Nothing a visitor types can reach another visitor, no email leaves, and the copy erases
// itself after a day. One shared copy per day answers people who have only looked so far.

import type { Database, Statement } from '../src/db.ts';
import type { Pack } from '../src/types.ts';
import { today } from '../src/clocks.ts';
import { handle, type Env } from '../src/index.ts';
import { asked, spanStart, type VisitsView } from '../src/pages-visits.ts';
import { titlesFrom } from '../src/visit-routes.ts';
import { countedSince, countVisit, visitDays, type Seen } from '../src/visits.ts';
import { packAnswers } from '../src/answers.ts';
import type { AiBinding } from '../src/ask.ts';
import type { RateLimiter } from '../src/guard.ts';
import { PRIVACY_PATH } from '../src/privacy.ts';
import { timeZoneOf } from '../src/requests.ts';
import { readAccess, type DeskUser } from '../src/roles.ts';
import { SESSION_COOKIE, SESSION_DAYS, cookie, createSession, readCookie, SIGNIN_COOKIE, stamp, type OutgoingEmail } from '../src/signin.ts';
import { ACCOUNTS, loadSamples, RESIDENT } from './samples.ts';
import type { DemoWeather } from './weather.ts';
import { inboxPage, SIDES, VISITS_PATH, visitorsPage, withDemoBar, type OutboxRow } from './pages.ts';

/** What scripts/build-demo.ts writes to src/generated/demo.json. */
export interface DemoBuild {
  pack: Pack;
  packFiles: string[];
  /** The app's database migrations, in order. */
  migrations: string[];
  /** SQL that loads the demo's document library. */
  library: string;
  /** What each document in it is called, for the count of the demo's own visits. */
  documents: Array<{ id: string; title: string }>;
  /** The made-up weather: what the climate page shows as of the build, and snow days for a year past it. */
  weather?: DemoWeather;
  /** Changes whenever a sandbox made by an older version would no longer fit. */
  version: string;
}

/** The parts of a Durable Object's storage used here. Tests pass a stand-in. */
export interface SandboxStorage {
  sql: { exec(query: string, ...bindings: unknown[]): { toArray(): Record<string, unknown>[] } };
  transactionSync<T>(work: () => T): T;
  setAlarm(at: number): Promise<void>;
  deleteAll(): Promise<void>;
}

export interface DemoEnv {
  ASSETS?: Env['ASSETS'];
  AI?: AiBinding;
  AI_MODEL?: string;
  FORM_LIMIT?: RateLimiter;
  ASK_LIMIT?: RateLimiter;
  /** Most AI answers the whole demo gives in a day, so a busy day can't use up the account's free allowance. */
  ASK_DAILY?: string;
  /** Every copy, by name. A visitor's copy asks the shared one before it uses the AI. */
  SANDBOX?: { idFromName(name: string): unknown; get(id: unknown): { fetch(request: Request): Promise<Response> } };
}

/** Around the average for each month, in Fahrenheit. */
const TYPICAL = [36, 39, 48, 56, 66, 77, 83, 81, 72, 58, 45, 37];
/** When the made-up county last posted: about two hours ago, on the hour. */
const postedAt = (now: number) => new Date(Math.floor(now / 3_600_000 - 1) * 3_600_000).toUTCString();

/**
 * The demo's weather, in the forms the National Weather Service sends: it's always a windy day with a few
 * clouds, and a wind advisory is on. The made-up county's emergency feed is here too. The demo never asks either.
 */
export const madeUpWeather = async (url: string) => {
  const now = Date.now();
  if (new URL(url).hostname === 'example.org') {
    return new Response(`<rss version="2.0"><channel><title>Example County</title><item><title>Grass fire near Route 9 is out, and the road is open</title><link>https://example.org/emergency/route-9</link><pubDate>${postedAt(now)}</pubDate></item></channel></rss>`, { headers: { 'content-type': 'application/rss+xml' } });
  }
  if (new URL(url).pathname.startsWith('/stations/')) {
    // Stations report once an hour, a few minutes before it.
    const at = new Date(Math.floor((now + 420_000) / 3_600_000) * 3_600_000 - 420_000);
    return Response.json({ features: [{ properties: {
      timestamp: at.toISOString(),
      temperature: { unitCode: 'wmoUnit:degC', value: (TYPICAL[at.getUTCMonth()] - 32) / 1.8 },
      windSpeed: { unitCode: 'wmoUnit:km_h-1', value: 38.6 },
      windGust: { unitCode: 'wmoUnit:km_h-1', value: 56.3 },
      windDirection: { unitCode: 'wmoUnit:degree_(angle)', value: 290 },
      cloudLayers: [{ amount: 'SCT' }],
      presentWeather: [],
    } }] });
  }
  return Response.json({ features: [{ properties: { event: 'Wind Advisory', status: 'Actual', messageType: 'Alert', severity: 'Moderate', ends: new Date(Math.ceil(now / 3_600_000 + 9) * 3_600_000).toISOString() } }] });
};

/** The name of the copy everyone who has only looked shares today. */
export const sharedCopy = (build: DemoBuild, now = new Date()) => `${build.version}/shared/${today(timeZoneOf(build.pack), now)}`;

/** Where a visitor's copy asks the shared one for part of the day's AI. The Worker never sends a visitor here. */
export const SHARE_PATH = '/demo/ai-share';
/** Characters that count as one answer: a question with its passages is about this long, and a packet can be many times that. */
const ONE_ANSWER = 8000;

/** Whose copy this is: the shared one, a visitor's, or a visitor's first. The counter isn't a copy: it keeps the demo's real visits. Set by the Worker, never the visitor. */
export const COPY_HEADER = 'x-demo-copy';
export type Copy = 'shared' | 'visitor' | 'new' | 'counter';
/** The one that counts. No version in the name, so its numbers outlive every release. */
export const COUNTER = 'visits';
/** Tables the counter needs. Migrations about anything else are left out of it. */
const COUNTED_TABLES = /\b(visits_today|visit_salts|visit_days|staff_days)\b/;
/** On the answer when a visitor's copy has been erased. */
export const GONE_HEADER = 'x-demo-gone';

/** Which desk this browser asked for: the whole one, or what someone with less access opens (docs/accounts.md). */
export const DESK_PATH = '/demo/desk';
export const DESK_COOKIE = '__Host-demo-desk';
/** The cookie's value for each choice, long enough to be read as one of the site's cookies. The last two sit in for the sample account with that role. */
export const SEATS = { requests: 'this-browser-opens-requests-only', manager: 'this-browser-opens-what-the-manager-does', review: 'this-browser-opens-reviews-only', look: 'this-browser-can-only-look-around' } as const;
type Seat = keyof typeof SEATS;
export const seatNamed = (name: string | null): Seat | null => (name && Object.hasOwn(SEATS, name) ? (name as Seat) : null);
const seatOf = (request: Request): Seat | null => seatNamed(Object.entries(SEATS).find(([, value]) => value === readCookie(request, DESK_COOKIE))?.[0] ?? null);

export const COPY_HOURS = 24;
const DEFAULT_ASK_DAILY = 150;
/** The demo's own records: each request's private link, emails that weren't sent, and AI answers given. */
const DEMO_TABLES = `
CREATE TABLE demo_links (request_id TEXT PRIMARY KEY, token TEXT NOT NULL);
CREATE TABLE demo_outbox (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, to_email TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL);
CREATE TABLE demo_asks (day TEXT PRIMARY KEY, asked INTEGER NOT NULL);`;

/** The app's database interface over a Durable Object's own SQLite. */
export function sandboxDatabase(storage: SandboxStorage): Database {
  type Local = Statement & { rows(): Record<string, unknown>[] };
  const statement = (sql: string, values: unknown[] = []): Local => {
    const rows = () => storage.sql.exec(sql, ...values).toArray();
    return {
      rows,
      bind: (...v: unknown[]) => statement(sql, v),
      first: async <T>() => (rows()[0] as T) ?? null,
      all: async <T>() => ({ results: rows() as T[] }),
      run: async () => rows(),
    };
  };
  return {
    prepare: (sql) => statement(sql),
    // All or nothing, the way D1 runs a batch.
    batch: async <T>(statements: Statement[]) => storage.transactionSync(() => statements.map((s) => ({ results: (s as Local).rows() as T[] }))),
  };
}

export class DemoSandbox {
  private storage: SandboxStorage;
  private env: DemoEnv;
  private build: DemoBuild;
  private loading: Promise<void> | null = null;
  private loaded = false;

  constructor(state: { storage: SandboxStorage }, env: DemoEnv, build: DemoBuild) {
    this.storage = state.storage;
    this.env = env;
    this.build = build;
  }

  private get db(): Database {
    return sandboxDatabase(this.storage);
  }

  /** Someone on the board, who opens the whole desk. */
  private get board(): string {
    return 'board@example.org';
  }

  /** The manager, whose sign-in opens requests only. */
  private get manager(): string {
    return this.build.pack.community.contacts.manager?.email || 'manager@example.org';
  }

  private isLoaded(): boolean {
    this.loaded ||= this.storage.sql.exec("SELECT name FROM sqlite_master WHERE name = 'demo_ready'").toArray().length > 0;
    return this.loaded;
  }

  private async load(shared: boolean): Promise<void> {
    await this.storage.deleteAll(); // In case an earlier try stopped halfway.
    this.storage.transactionSync(() => {
      for (const sql of this.build.migrations) this.storage.sql.exec(sql);
      this.storage.sql.exec(DEMO_TABLES);
      this.storage.sql.exec(this.build.library);
    });
    await loadSamples(this.db, this.build.pack, this.board, this.manager, new Date(), this.build.weather);
    await this.storage.setAlarm(Date.now() + (shared ? 2 * COPY_HOURS : COPY_HOURS) * 3_600_000);
    this.storage.sql.exec('CREATE TABLE demo_ready (at TEXT)');
  }

  /** Erases this copy when its day is up. */
  async alarm(): Promise<void> {
    await this.storage.deleteAll();
    this.loaded = false;
  }

  /** Counts a visit to the demo itself, or shows the count. Nothing here is made up, and nothing erases it. */
  private async counter(request: Request): Promise<Response> {
    const { pack, migrations } = this.build;
    this.storage.transactionSync(() => {
      this.storage.sql.exec('CREATE TABLE IF NOT EXISTS counter_migrations (n INTEGER PRIMARY KEY)');
      const done = this.storage.sql.exec('SELECT n FROM counter_migrations').toArray().length;
      migrations.filter((sql) => COUNTED_TABLES.test(sql)).slice(done).forEach((sql, i) => {
        this.storage.sql.exec(sql);
        this.storage.sql.exec('INSERT INTO counter_migrations (n) VALUES (?)', done + i + 1);
      });
    });
    const titles = titlesFrom(pack, packAnswers(pack).answers, this.build.documents);
    if (request.method === 'POST') {
      const seen = (await request.json()) as Seen;
      // A visitor can publish an answer in their own copy. What they called it isn't for everyone's page.
      const [first, one] = seen.page.split('/');
      const page = one && first !== 'desk' && !titles.has(seen.page) ? first : seen.page;
      await countVisit(this.db, pack, { ...seen, page }, null);
      return new Response(null, { status: 204 });
    }
    const day = today(timeZoneOf(pack));
    const { span } = asked(new URL(request.url));
    const rows = await visitDays(this.db, spanStart(span, day), day);
    const view: VisitsView = { at: VISITS_PATH, who: 'visitor', span, day, since: await countedSince(this.db), rows, titles, people: null, groups: ['visitor'] };
    return this.page(visitorsPage(pack, view));
  }

  async fetch(request: Request): Promise<Response> {
    const copy = request.headers.get(COPY_HEADER) as Copy | null;
    if (copy === 'counter') return this.counter(request);
    if (!this.isLoaded() || this.loading) {
      if (copy === 'visitor' && !this.loading) return new Response(null, { status: 410, headers: { [GONE_HEADER]: '1' } });
      this.loading ??= this.load(copy === 'shared').finally(() => (this.loading = null));
      await this.loading;
    }
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    const { pack } = this.build;

    if (path === SHARE_PATH && copy === 'shared') {
      return new Response(null, { status: this.takeShare(Math.max(1, Math.min(100, Number(url.searchParams.get('n')) || 1))) ? 204 : 429 });
    }
    if (path === '/demo/inbox') {
      const rows = this.storage.sql.exec('SELECT at, to_email, subject, body FROM demo_outbox ORDER BY id DESC LIMIT 50').toArray() as unknown as OutboxRow[];
      return this.page(inboxPage(pack, rows));
    }
    if (path === '/demo/signin') {
      // The Worker has checked that a form was sent from this site. A link only looks.
      if (request.method !== 'POST') return new Response(null, { status: 303, headers: { location: '/signin', 'cache-control': 'no-store' } });
      const token = await createSession(this.db, RESIDENT);
      return new Response(null, { status: 303, headers: { location: '/me', 'cache-control': 'no-store', 'set-cookie': cookie(SESSION_COOKIE, token, SESSION_DAYS * 86_400) } });
    }

    const response = await handle(request, this.appEnv(copy === 'shared'), pack, undefined, await this.atDesk(seatOf(request)));

    // Remember the private link of a new request, so its desk page can point to the resident's side.
    const sent = /^\/r\/([A-Za-z0-9_-]{20,64})\?new=1$/.exec(response.headers.get('location') || '');
    if (sent && (path === '/request' || path.startsWith('/forms/'))) {
      this.storage.sql.exec('INSERT INTO demo_links (request_id, token) SELECT id, ? FROM requests ORDER BY rowid DESC LIMIT 1', sent[1]);
    }
    // Minutes are downloaded as HTML, and the bar isn't part of them.
    if (!(response.headers.get('content-type') || '').startsWith('text/html') || response.headers.has('content-disposition')) return response;
    return new Response(withDemoBar(await response.text(), pack, this.side(path, request)), response);
  }

  private page(html: string): Response {
    return new Response(withDemoBar(html, this.build.pack), {
      headers: { 'content-type': 'text/html; charset=utf-8', ...PAGE_HEADERS, 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow' },
    });
  }

  /** Who this visitor is on the desk. Someone whose sample account was taken away gets nowhere, as on a real site. */
  private async atDesk(seat: Seat | null): Promise<DeskUser | undefined> {
    if (!seat) return { who: this.board, canAct: true };
    if (seat === 'requests') return { who: this.manager, canAct: true, requestsOnly: true };
    const row = this.storage.sql.exec('SELECT a.email, a.role, r.access FROM staff_accounts a JOIN staff_roles r ON r.id = a.role WHERE a.email = ? AND a.ended_at IS NULL', ACCOUNTS.find((a) => a.role === seat)!.email).toArray()[0] as Record<string, string> | undefined;
    return row && { who: row.email, canAct: true, access: readAccess(row.role, row.access) };
  }

  /** What the app runs with: this copy's database, and an outbox in place of email. */
  private appEnv(shared: boolean): Env {
    const send = async (m: OutgoingEmail) => {
      this.storage.sql.exec('INSERT INTO demo_outbox (at, to_email, subject, body) VALUES (?, ?, ?, ?)', stamp(new Date()), [m.to, m.cc ?? []].flat().join(', '), m.subject, m.text);
      return {};
    };
    return {
      ASSETS: this.env.ASSETS,
      DB: this.db,
      STAFF_EMAILS: this.board,
      REQUEST_STAFF_EMAILS: this.manager,
      EMAIL: { send },
      EMAIL_FROM: 'signin@example.org',
      NOTICE_FROM: 'requests@example.org',
      NOTICES: 'staff,requester',
      AI: this.env.AI && this.countedAi(this.env.AI, shared),
      AI_MODEL: this.env.AI_MODEL,
      FORM_LIMIT: this.env.FORM_LIMIT,
      ASK_LIMIT: this.env.ASK_LIMIT,
      // No FILES, so nobody can leave a file here. The forms show where files would go.
      FILES_OFF_NOTE: 'Switched off in this demo. On a real site, people can add photos and PDFs here.',
      // Shows the page about agents. The demo never answers at this made-up hostname, so none can connect.
      AGENT_HOST: 'agents.example.org',
      AGENT_ACCESS_AUD: 'made-up',
      WEATHER_SERVICE: madeUpWeather,
    };
  }

  /** The AI, until the day's share is used. After that a question still shows the matching passages. */
  private countedAi(ai: AiBinding, shared: boolean): AiBinding {
    let allowed: boolean | null = null;
    const run = async (...args: Parameters<AiBinding['run']>) => {
      // One question makes two calls; count it once.
      allowed ??= await this.mayAsk(Math.ceil(JSON.stringify(args[1]).length / ONE_ANSWER), shared);
      if (!allowed) throw new Error("the demo's AI share for today is used up");
      return ai.run(...args);
    };
    return { run } as AiBinding;
  }

  /** Counts `n` answers against the day's share, which one copy keeps for the whole demo. */
  private async mayAsk(n: number, shared: boolean): Promise<boolean> {
    if (shared || !this.env.SANDBOX) return this.takeShare(n);
    const request = new Request(`https://demo.invalid${SHARE_PATH}?n=${n}`, { method: 'POST', headers: { [COPY_HEADER]: 'shared' } });
    return (await this.env.SANDBOX.get(this.env.SANDBOX.idFromName(sharedCopy(this.build))).fetch(request)).ok;
  }

  private takeShare(n: number): boolean {
    const most = Number(this.env.ASK_DAILY) > 0 ? Number(this.env.ASK_DAILY) : DEFAULT_ASK_DAILY;
    const day = new Date().toISOString().slice(0, 10);
    // Counted only when it fits, so one long packet that is refused leaves the rest for shorter questions.
    return this.storage.sql.exec(
      `INSERT INTO demo_asks (day, asked) SELECT ?, ? WHERE ? <= ?
       ON CONFLICT(day) DO UPDATE SET asked = asked + excluded.asked WHERE asked + excluded.asked <= ? RETURNING asked`,
      day, n, n, most, most,
    ).toArray().length > 0;
  }

  /** What the bar says about this page. */
  private side(path: string, request: Request): string {
    const one = (sql: string, ...values: string[]) => this.storage.sql.exec(sql, ...values).toArray()[0] as Record<string, string> | undefined;
    const seat = seatOf(request);
    if (seat && (path === '/desk' || path.startsWith('/desk/'))) return SIDES.seat[seat];
    if (path === '/desk/accounts' || path.startsWith('/desk/accounts/')) return SIDES.accounts;
    if (path === '/request') return SIDES.request;
    if (path === '/forms' || path.startsWith('/forms/')) return SIDES.forms;
    if (path === '/desk/forms' || path.startsWith('/desk/forms/')) return SIDES.deskForms;
    if (path === '/faq' || path.startsWith('/faq/')) return SIDES.faq;
    if (path === '/desk/answers' || path.startsWith('/desk/answers/')) return SIDES.deskAnswers;
    if (path === '/calendar') return SIDES.calendar;
    if (path === '/emergency') return SIDES.emergency;
    if (path === PRIVACY_PATH) return SIDES.privacy;
    if (path === '/desk/news' || path.startsWith('/desk/news/')) return SIDES.deskNews;
    if (path === '/desk/visits') return SIDES.visits;
    if (path === '/neighbors' || path.startsWith('/neighbors/')) return SIDES.neighbors;
    if (path === '/desk/neighbors' || path.startsWith('/desk/neighbors/')) return SIDES.deskNeighbors;
    if (path === '/signin') return SIDES.signin;
    if (path === '/me' || path.startsWith('/me/')) return SIDES.me;
    if (path === '/signin/code' && readCookie(request, SIGNIN_COOKIE)) {
      const code = /^\d{6}/.exec(one("SELECT subject FROM demo_outbox WHERE subject LIKE '% sign-in code' ORDER BY id DESC LIMIT 1")?.subject || '');
      return code ? SIDES.code(code[0]) : '';
    }
    const tracked = /^\/r\/([A-Za-z0-9_-]{20,64})$/.exec(path);
    if (tracked) {
      const row = one('SELECT request_id FROM demo_links WHERE token = ?', tracked[1]);
      return row ? SIDES.tracking(row.request_id) : '';
    }
    const onDesk = /^\/desk\/r\/([A-Z]-\d{4,})$/.exec(path);
    if (onDesk) {
      const row = one('SELECT l.token, r.board_only FROM demo_links l JOIN requests r ON r.id = l.request_id WHERE l.request_id = ?', onDesk[1]);
      return row ? SIDES.deskRequest(`/r/${row.token}`, Boolean(row.board_only)) : SIDES.desk;
    }
    if (path === '/desk') return SIDES.deskHome;
    if (path === '/desk/board/agents') return SIDES.agents;
    if (path === '/desk/board/agents/reads') return SIDES.agentReads;
    return path.startsWith('/desk/') ? SIDES.desk : '';
  }
}

/** The app's own page headers, for the demo's pages. */
export const PAGE_HEADERS: Record<string, string> = {
  'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; script-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'same-origin',
};
