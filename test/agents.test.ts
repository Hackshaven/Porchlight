import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { handle, type Env } from '../src/index.ts';
import { addDecision, addItem, setArchived, updateItem } from '../src/board.ts';
import { sampleFinancials } from '../demo/reports.ts';
import { readFinancials } from '../src/financials.ts';
import { FILLABLE } from '../src/fill-in.ts';
import type { ManagementData } from '../src/management.ts';
import { addMinutes, approveMinutes, getMinutes, saveMinutes } from '../src/minutes.ts';
import { addPacket, savePacket } from '../src/packets.ts';
import { addItem as addToInbox } from '../src/intake.ts';
import { sortPages, splitPages } from '../src/report-text.ts';
import { addReport, listReports } from '../src/reports.ts';
import { clearedOfContacts, LEFT_OUT } from '../src/agent-context.ts';
import { MONEY_TOOLS } from '../src/agent-money.ts';
import { AGENT_PARTS, openParts, PART_IDS, setPart, type AgentPart } from '../src/agent-parts.ts';
import { AGENT_TOOLS } from '../src/agent-tools.ts';
import { dueDate } from '../src/clocks.ts';
import { clientName } from '../src/mcp.ts';
import { withoutContacts } from '../src/private-text.ts';
import { buildBoardGuide } from '../src/skill-build.ts';
import { guideProblems } from '../src/skill.ts';
import { markdownIn } from '../scripts/helper.ts';
import type { Pack } from '../src/types.ts';
import demo from '../src/generated/demo.json' with { type: 'json' };
import { testDatabase } from './helpers/d1.ts';

const pack = demo.pack as unknown as Pack;
const team = 'https://agents-demo.cloudflareaccess.com';
const staff = 'board@example.org';
const NOW = '2026-07-28';
const now = new Date();
/** The tools everyone's agent has from the start. */
const FIRST_TOOLS = AGENT_TOOLS.filter((t) => !t.needs);
const GUIDE = 'skill://maple-commons-board-guide';
const day = (ahead: number) => new Date(now.getTime() + ahead * 86_400_000).toLocaleDateString('en-CA', { timeZone: pack.community.timeZone });

// One signing key for the file. The app fetches its public half the way it fetches Cloudflare's.
const pair = (await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
const jwk = (await crypto.subtle.exportKey('jwk', pair.publicKey)) as JsonWebKey;
globalThis.fetch = (async (input: RequestInfo | URL) => {
  assert.equal(String(input), `${team}/cdn-cgi/access/certs`, 'the app asks for nothing but the keys');
  return Response.json({ keys: [{ kid: 'k1', kty: 'RSA', n: jwk.n, e: jwk.e }] });
}) as typeof fetch;

const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
async function token(aud: string, claims: Record<string, unknown> = { email: staff }): Promise<string> {
  const body = `${enc({ alg: 'RS256', kid: 'k1' })}.${enc({ aud: [aud], iss: team, exp: Math.floor(Date.now() / 1000) + 600, ...claims })}`;
  return `${body}.${Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(body))).toString('base64url')}`;
}

type TestEnv = Env & { DB: ReturnType<typeof testDatabase> };
const setup = (more: Env = {}): TestEnv => ({
  DB: testDatabase(), ACCESS_TEAM_DOMAIN: team, ACCESS_AUD: 'desk', AGENT_HOST: 'agents.example.org', AGENT_ACCESS_AUD: 'agents',
  STAFF_EMAILS: `${staff}, casey@example.org`, REQUEST_STAFF_EMAILS: 'manager@example.org', SITE_URL: 'https://hoa.example.org/', ...more,
} as TestEnv);

interface Sent {
  url?: string;
  headers?: Record<string, string>;
  as?: string | null;
  http?: string;
}
async function send(env: Env, body: unknown, { url = 'https://agents.example.org/mcp', headers = {}, as, http = 'POST' }: Sent = {}): Promise<Response> {
  const jwt = as === undefined ? await token('agents') : as;
  return handle(new Request(url, {
    method: http,
    headers: { ...(http === 'POST' ? { 'content-type': 'application/json' } : {}), ...(jwt ? { 'cf-access-jwt-assertion': jwt } : {}), ...headers },
    ...(http === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}),
  }), env, pack);
}

/** A request the way a 2026-07-28 app sends it. */
const modern = (method: string, params: Record<string, unknown> = {}, client = 'ExampleApp') => ({ jsonrpc: '2.0', id: 7, method, params: { ...params, _meta: { 'io.modelcontextprotocol/protocolVersion': NOW, 'io.modelcontextprotocol/clientInfo': { name: client, version: '1' }, 'io.modelcontextprotocol/clientCapabilities': {} } } });
const modernHeaders = (method: string, name?: string) => ({ 'mcp-protocol-version': NOW, 'mcp-method': method, ...(name ? { 'mcp-name': name } : {}) });

interface Called {
  text: string;
  isError: boolean;
  data: any;
}
async function call(env: Env, name: string, args: Record<string, unknown> = {}, sent: Sent = {}): Promise<Called> {
  const res = await send(env, modern('tools/call', { name, arguments: args }), { headers: modernHeaders('tools/call', name), ...sent });
  assert.equal(res.status, 200);
  const { result } = (await res.json()) as any;
  assert.equal(result.resultType, 'complete');
  const text = result.content[0].text as string;
  // The guide is text, and everything else is JSON.
  return { text, isError: result.isError, data: result.isError || name === 'board_guide' ? null : JSON.parse(text) };
}

/** A board room with something of every kind, private kinds included. */
async function filled(): Promise<TestEnv> {
  const env = setup();
  const db = env.DB;
  db.exec(demo.library);
  const meeting = (await addItem(db, 'date', { date: day(10), title: 'Quarterly board meeting', category: 'Meeting', time: '6 PM', note: 'Online. Ask bids@example.org or 555-0142 for the packet.' }, staff)).id!;
  const last = (await addItem(db, 'date', { date: day(-80), title: 'Quarterly board meeting', category: 'Meeting' }, staff)).id!;
  await addItem(db, 'date', { date: day(12), title: 'Insurance renewal', category: 'Insurance' }, staff);
  await addItem(db, 'project', { id: 'G-1', title: 'Fountain pump', status: 'In progress', owner: 'Riley', due: day(10), next: 'FIRSTWORDS about the pump.', links: 'Bids: https://files.example.org/d/555-0142-abc' }, staff);
  await updateItem(db, 'project', 'G-1', { next: 'Compare the two bids.' }, staff);
  await addItem(db, 'project', { id: 'L-1', title: 'Rules review', status: 'In progress', owner: 'Casey, pat@example.org', due: day(-3), next: 'The attorney thinks SECRETADVICE.' }, staff);
  await addItem(db, 'project', { id: 'X-1', title: 'ARCHIVEDPROJECT', status: 'In progress' }, staff);
  await setArchived(db, 'project', 'X-1', true, staff);
  await addItem(db, 'project', { id: 'P-1', title: 'Mailboxes', status: 'Done' }, staff);
  await addDecision(db, { decided_on: day(-80), text: 'Asked for a third bid.', result: 'Passed', vote: '3 to 0', project_id: 'G-1', source: null }, staff);

  const details = { time: '6 PM', place: 'Online, or 555-0142 by phone', present: 'Riley Stone, President', absent: '', ended: '7 PM', next: '' };
  const add = (text: string) => addMinutes(db, { meetingId: last, details, text, by: 'person' }, staff);
  await add('## Business\nDRAFTMINUTES');
  const checked = await add('## Business\nCHECKEDMINUTES');
  const approved = await add('## Business\nAPPROVEDMINUTES');
  for (const id of [checked, approved]) assert.ok(await saveMinutes(db, id, { details, text: (await getMinutes(db, id))!.text }, true, (await getMinutes(db, id))!.revision, staff));
  assert.ok(await approveMinutes(db, approved, day(-1), (await getMinutes(db, approved))!.revision, staff));

  await addPacket(db, { meetingId: meeting, summary: 'DRAFTSUMMARY', docs: [], source: null, by: 'ai' }, staff);
  assert.equal((await call(env, 'get_meeting')).data.packet_summary, null, 'a draft summary stays out');
  const packet = await addPacket(db, { meetingId: meeting, summary: 'CHECKEDSUMMARY of the packet', docs: [], source: null, by: 'person' }, staff);
  assert.ok(await savePacket(db, packet, 'CHECKEDSUMMARY of the packet', true, 1, staff));

  // It ends soon, so the desk's front page shows it.
  db.exec(`INSERT INTO board_contracts (service, vendor, ends_on, at_end, note, created_at, created_by, updated_at, updated_by) VALUES ('CONTRACTSERVICE', 'CONTRACTVENDOR', '${day(9)}', 'ends', 'CONTRACTNOTE', '2026-01-01T00:00:00Z', '${staff}', '2026-01-01T00:00:00Z', '${staff}')`);
  // So does a CD that comes due soon. The rest of the money pages stay in the board room with it.
  const by = `'2026-01-01T00:00:00Z', '${staff}', '2026-01-01T00:00:00Z', '${staff}'`;
  db.exec(`INSERT INTO money_accounts (code, bank, matures_on, note, created_at, created_by, updated_at, updated_by) VALUES ('ACCOUNTCODE', 'ACCOUNTBANK', '${day(9)}', 'ACCOUNTNOTE', ${by});
    INSERT INTO money_funds (name, note, created_at, created_by, updated_at, updated_by) VALUES ('FUNDNAME', 'FUNDNOTE', ${by});
    INSERT INTO money_work (fund_id, name, note, next_year, created_at, created_by, updated_at, updated_by) VALUES (1, 'WORKNAME', 'WORKNOTE', 2026, ${by});
    INSERT INTO money_cover (name, state, note, created_at, created_by, updated_at, updated_by) VALUES ('COVERNAME', 'no', 'COVERNOTE', ${by});
    INSERT INTO disclosure_items (year, item, state, links, note, created_at, created_by, updated_at, updated_by) VALUES (2027, 'budget', 'missing', 'DISCLOSURELINK', 'DISCLOSURENOTE', ${by});
    INSERT INTO disclosure_years (year, place, note, created_at, created_by, updated_at, updated_by) VALUES (2027, 'DISCLOSUREPLACE', 'DISCLOSUREYEARNOTE', ${by});
    INSERT INTO records_requests (asked_on, due_on, who, what, outcome, note, created_at, created_by, updated_at, updated_by) VALUES ('${day(-1)}', '${day(9)}', 'RECORDSWHO', 'RECORDSWHAT', 'open', 'RECORDSNOTE', ${by});
    INSERT INTO board_changes (kind, item_id, at, actor, what) VALUES ('records', '1', '${now.toISOString()}', '${staff}', 'added');
    INSERT INTO board_changes (kind, item_id, at, actor, what) VALUES ('fund', '1', '${now.toISOString()}', '${staff}', 'added');`);
  await addToInbox(db, staff, { kind: 'email', title: 'INBOXTITLE', text: 'INBOXTEXT', via: 'added', sender: null, sentOn: null });
  db.exec(`INSERT INTO board_filed (kind, title, text, about_kind, about_id, filed_at, filed_by) VALUES ('email', 'FILEDTITLE', 'FILEDTEXT', 'project', 'G-1', '2026-01-01T00:00:00Z', '${staff}');
    INSERT INTO board_filed (kind, title, text, about_kind, about_id, filed_at, filed_by) VALUES ('recording', 'TRANSCRIPTTITLE', 'TRANSCRIPTTEXT', 'date', '${last}', '2026-01-01T00:00:00Z', '${staff}');
    INSERT INTO feedback (page, text, actor, created_at) VALUES ('/desk/board', 'FEEDBACKTEXT', '${staff}', '2026-01-01T00:00:00Z');
    INSERT INTO board_questions (key, text, status, created_at, created_by, updated_at, updated_by) VALUES ('k', 'QUESTIONTEXT', 'kept', '2026-01-01T00:00:00Z', '${staff}', '2026-01-01T00:00:00Z', '${staff}');`);
  const form = new URLSearchParams({ kind: 'concern', title: 'REQUESTTITLE', body: 'REQUESTBODY', name: 'REQUESTNAME', email: 'pat@example.org', urgency: 'routine' });
  const sent = await handle(new Request('https://hoa.example.org/request', { method: 'POST', body: form, headers: { origin: 'https://hoa.example.org' } }), env, pack);
  assert.equal(sent.status, 303);
  return env;
}

test('agents are off unless they have a hostname and an audience tag of their own', async () => {
  const init = { jsonrpc: '2.0', id: 1, method: 'ping' };
  assert.equal((await send(setup(), init)).status, 200);
  for (const [name, env] of [
    ['no audience tag', setup({ AGENT_ACCESS_AUD: '' })],
    ["the desk's own audience tag", setup({ AGENT_ACCESS_AUD: 'desk' })],
    ['no records', { ...setup(), DB: undefined }],
  ] as Array<[string, Env]>) {
    assert.equal((await send(env, init, { as: await token(env.AGENT_ACCESS_AUD || 'agents') })).status, 404, name);
  }
  const { board: _, ...noBoard } = pack;
  const res = await handle(new Request('https://agents.example.org/mcp', { method: 'POST', body: '{}' }), setup(), noBoard as Pack);
  assert.equal(res.status, 404, 'no board room');
  // Without the setting, the site has no such address.
  assert.notEqual((await send(setup({ AGENT_HOST: undefined }), init, { url: 'https://hoa.example.org/mcp', headers: { origin: 'https://hoa.example.org' } })).status, 200);
});

test("the agents' hostname answers agents and nothing else, and the site doesn't answer agents", async () => {
  const env = setup();
  const as = await token('agents');
  for (const path of ['/', '/faq', '/desk', '/desk/board', '/request', '/healthz', '/feed/board/abcdefghijklmnopqrstuvwxyz012345.ics', '/mcp/x']) {
    assert.equal((await send(env, '', { url: `https://agents.example.org${path}`, as, http: 'GET' })).status, 404, path);
  }
  assert.equal((await send(env, { jsonrpc: '2.0', id: 1, method: 'ping' }, { url: 'https://hoa.example.org/mcp', headers: { origin: 'https://hoa.example.org' } })).status, 405);
  assert.equal((await send(env, '', { url: 'https://hoa.example.org/mcp', http: 'GET' })).status, 404);
  const browser = await send(env, '', { http: 'GET' });
  assert.equal(browser.status, 405);
  assert.equal(browser.headers.get('allow'), 'POST');
  assert.equal((await send(env, '', { http: 'DELETE' })).status, 405);
});

test("an agent's sign-in can't open the desk, and the desk's can't be used by an agent", async () => {
  const env = setup();
  const [agent, desk] = [await token('agents'), await token('desk')];
  const open = (jwt: string, init: RequestInit = {}) => handle(new Request('https://hoa.example.org/desk/board/projects/new', { ...init, headers: { 'cf-access-jwt-assertion': jwt, origin: 'https://hoa.example.org' } }), env, pack);
  assert.equal((await open(desk)).status, 200);
  assert.equal((await open(agent)).status, 403);
  const form = () => ({ method: 'POST', body: new URLSearchParams({ 'form-action': 'save', id: 'Z-1', title: 'Added by an agent' }) });
  assert.equal((await open(agent, form())).status, 403);
  assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM board_items').first<{ n: number }>())!.n, 0);
  assert.equal((await send(env, modern('tools/list'), { as: desk, headers: modernHeaders('tools/list') })).status, 403);
});

test('only someone who may open the whole desk can sign an agent in', async () => {
  const env = setup({ DESK_VIEWER_TOKENS: 'abc.access' });
  const ping = { jsonrpc: '2.0', id: 1, method: 'ping' };
  const none = await send(env, ping, { as: null });
  assert.equal(none.status, 401);
  assert.match(none.headers.get('www-authenticate') || '', /^Bearer/);
  for (const [name, claims] of [
    ['someone on no list', { email: 'pat@example.org' }],
    ['a requests-only sign-in', { email: 'manager@example.org' }],
    ["the desk's read-only service token", { common_name: 'abc.access' }],
    ['an expired sign-in', { email: staff, exp: 1 }],
  ] as Array<[string, Record<string, unknown>]>) assert.equal((await send(env, ping, { as: await token('agents', claims) })).status, 403, name);
  assert.equal((await send(env, ping, { as: 'not.a.token' })).status, 403);
  assert.equal((await send(env, ping)).status, 200);
});

test("an agent works for someone whose role opens the board room, and stops when their role doesn't", async () => {
  const env = setup();
  const ping = async (email: string) => (await send(env, { jsonrpc: '2.0', id: 1, method: 'ping' }, { as: await token('agents', { email }) })).status;
  const add = (email: string, role: string) => env.DB.prepare("INSERT INTO staff_accounts (email, role, added_at, added_by) VALUES (?, ?, '2026-12-01T00:00:00Z', ?)").bind(email, role, staff).run();
  await add('priya@example.org', 'board');
  await add('ellis@example.org', 'review');
  assert.equal(await ping('priya@example.org'), 200);
  assert.equal(await ping('ellis@example.org'), 403);
  await env.DB.prepare("UPDATE staff_accounts SET ended_at = '2026-12-02T00:00:00Z' WHERE email = 'priya@example.org'").run();
  assert.equal(await ping('priya@example.org'), 403);
});

test('messages that are too long, too many, or from another website are turned away', async () => {
  const ping = { jsonrpc: '2.0', id: 1, method: 'ping' };
  const env = setup();
  assert.equal((await send(env, ping, { headers: { origin: 'https://elsewhere.example' } })).status, 403);
  assert.equal((await send(env, ping, { headers: { origin: 'null' } })).status, 403);
  assert.equal((await send(env, ping, { headers: { 'content-type': 'text/plain' } })).status, 415);
  assert.equal((await send(env, ' '.repeat(64_001))).status, 413);
  const keys: string[] = [];
  const busy = await send({ ...env, AGENT_LIMIT: { limit: async ({ key }) => (keys.push(key), { success: false }) } }, ping);
  assert.equal(busy.status, 429);
  assert.deepEqual(keys, [`agent:${staff}`]);
});

test('an app on the current protocol finds the tools', async () => {
  const env = setup();
  const found = await send(env, modern('server/discover'), { headers: modernHeaders('server/discover') });
  assert.equal(found.status, 200);
  assert.equal(found.headers.get('content-type'), 'application/json; charset=utf-8');
  assert.equal(found.headers.get('cache-control'), 'no-store');
  const { id, result } = (await found.json()) as any;
  assert.equal(id, 7);
  assert.deepEqual(result.supportedVersions, [NOW]);
  assert.deepEqual(result.capabilities, { tools: {}, resources: {}, extensions: { 'io.modelcontextprotocol/skills': {} } });
  assert.match(result.instructions, new RegExp(pack.community.name));
  assert.equal(result._meta['io.modelcontextprotocol/serverInfo'].name, 'porchlight-board-room');

  const list = ((await (await send(env, modern('tools/list'), { headers: modernHeaders('tools/list') })).json()) as any).result;
  assert.equal(list.cacheScope, 'private');
  assert.ok(list.ttlMs > 0);
  assert.deepEqual(list.tools.map((t: any) => t.name), FIRST_TOOLS.map((t) => t.name));
  for (const t of list.tools) {
    assert.equal(t.annotations.readOnlyHint, true, t.name);
    assert.equal(t.inputSchema.type, 'object');
    assert.equal(t.inputSchema.additionalProperties, false);
    for (const key of t.inputSchema.required || []) assert.ok(key in t.inputSchema.properties);
  }
});

test('the guide to board work comes as a skill that matches its own checksums', async () => {
  const env = setup();
  const ask = async (method: string, params: Record<string, unknown> = {}, name?: string) => {
    const res = await send(env, modern(method, params), { headers: modernHeaders(method, name) });
    return (await res.json()) as any;
  };
  const { result: list } = await ask('skills/list');
  assert.deepEqual([list.resultType, list.cacheScope, list.skills.length], ['complete', 'private', 1]);
  const [skill] = list.skills;
  assert.equal(skill.uri, `${GUIDE}/SKILL.md`);
  assert.deepEqual((await ask('skills/get', { uri: skill.uri })).result.skill, skill);
  assert.deepEqual((await ask('resources/list')).result.resources, []);

  // An app turns away a file that differs from the list by a byte, so read each one the way it does.
  assert.equal(skill.resources.length, pack.boardGuide!.files.length);
  for (const file of skill.resources) {
    const { result } = await ask('resources/read', { uri: file.uri }, file.uri);
    const [{ uri, mimeType, text }] = result.contents;
    assert.deepEqual([uri, mimeType], [file.uri, 'text/markdown']);
    const bytes = Buffer.from(text);
    assert.equal(bytes.length, file.size, uri);
    assert.equal(`sha256:${createHash('sha256').update(bytes).digest('hex')}`, file.digest, uri);
    assert.doesNotMatch(text, /\{\{/, uri);
    if (uri === skill.uri) {
      const front = Object.fromEntries(text.split('---\n')[1].trim().split('\n').map((l: string) => [l.slice(0, l.indexOf(': ')), l.slice(l.indexOf(': ') + 2)]));
      assert.deepEqual(front, skill.frontmatter);
      assert.match(text, /https:\/\/hoa\.example\.org\/desk\/board\/minutes/);
      assert.equal((await call(env, 'board_guide')).text, text, 'the tool gives the same words');
    }
  }
  assert.match((await call(env, 'board_guide', { part: 'meetings' })).text, /In Maple Commons[\s\S]*Sam posts the agenda/);
  assert.equal((await call(env, 'board_guide', { part: 'references/meetings.md' })).text, (await call(env, 'board_guide', { part: 'meetings' })).text);

  for (const [method, uri] of [['skills/get', `${GUIDE}/references/meetings.md`], ['skills/get', 'skill://other/SKILL.md'], ['resources/read', `${GUIDE}/../x`]]) {
    assert.equal((await ask(method, { uri }, uri)).error.code, -32602, `${method} ${uri}`);
  }
  const rows = (await env.DB.prepare("SELECT tool, about, times FROM agent_reads WHERE about IN ('start', 'projects') ORDER BY about").all<Record<string, unknown>>()).results.map((r) => ({ ...r }));
  assert.deepEqual(rows, [{ tool: 'board_guide', about: 'projects', times: 1 }, { tool: 'board_guide', about: 'start', times: 2 }]);
});

test("someone who can't open the board room can't read its guide, and residents never see it", async () => {
  const env = setup();
  for (const [name, as, status] of [
    ['nobody signed in', null, 401],
    ['a requests-only sign-in', await token('agents', { email: 'manager@example.org' }), 403],
    ["the desk's sign-in", await token('desk'), 403],
  ] as Array<[string, string | null, number]>) {
    for (const [method, params, header] of [['skills/list', {}, undefined], ['resources/read', { uri: `${GUIDE}/SKILL.md` }, `${GUIDE}/SKILL.md`]] as Array<[string, Record<string, unknown>, string | undefined]>) {
      const res = await send(env, modern(method, params), { as, headers: modernHeaders(method, header) });
      assert.equal(res.status, status, `${name}: ${method}`);
      assert.doesNotMatch(await res.text(), /Board work for/);
    }
  }
  for (const path of ['/ask/helper.txt', '/ask/helper.zip', '/ask', '/faq.md']) assert.doesNotMatch(await (await handle(new Request(`https://hoa.example.org${path}`), env, pack)).text(), /Board work for|board-guide|Sam posts the agenda/, path);
});

test('a community can say how its board works, and the build checks it', () => {
  const shared = markdownIn(new URL('../skill-board', import.meta.url).pathname);
  const { skill, problems } = buildBoardGuide(pack, shared, []);
  assert.deepEqual([...problems, ...guideProblems(skill)], []);
  const all = skill.files.map((f) => f.text).join('\n');
  assert.deepEqual([...all.matchAll(/\{\{([^}]*)\}\}/g)].filter(([, word]) => word !== 'site'), []);
  assert.doesNotMatch(all, /\n{3}|undefined|\(\)|\S {2}/);
  // Every tool the guide names is one the connection has.
  const tools = AGENT_TOOLS.map((t) => t.name);
  for (const [, name] of all.matchAll(/`((?:get|list|read|search|board|fill_in)_[a-z_]+)`/g)) assert.ok(tools.includes(name), name);

  const { contacts, assistant: _, calendar: __, ...rest } = pack.community;
  const alone = buildBoardGuide({ ...pack, community: { ...rest, contacts: { emergency: contacts.emergency } }, board: { ...pack.board!, reports: undefined } }, shared, []);
  assert.deepEqual([...alone.problems, ...guideProblems(alone.skill)], []);
  const own = alone.skill.files.map((f) => f.text).join('\n');
  assert.doesNotMatch(own, /undefined|the manager or|A note to|desk\/board\/reports|You are /);

  assert.match(buildBoardGuide(pack, shared, [{ path: 'pool.md', text: 'x' }]).problems.join(), /skill-board\/pool\.md isn't the name of a guide; use one of drafting\.md, general\.md/);
  assert.match(guideProblems({ ...skill, name: `${'x'.repeat(60)}-board-guide` }).join(), /community\.id/);
});

test("requests that don't match their headers, or that nothing answers, get the protocol's own errors", async () => {
  const env = setup();
  const ask = async (body: unknown, headers: Record<string, string>) => {
    const res = await send(env, body, { headers });
    return [res.status, ((await res.json()) as any).error] as const;
  };
  const list = modern('tools/list');
  const headers = modernHeaders('tools/list');
  for (const [name, body, h] of [
    ['no version header', list, { 'mcp-method': 'tools/list' }],
    ['another version in the header', list, { ...headers, 'mcp-protocol-version': '2025-11-25' }],
    ['no version in the message', { jsonrpc: '2.0', id: 1, method: 'tools/list' }, headers],
    ['no method header', list, { 'mcp-protocol-version': NOW }],
    ['another method in the header', list, { ...headers, 'mcp-method': 'tools/call' }],
    ['another tool in the header', modern('tools/call', { name: 'board_overview' }), modernHeaders('tools/call', 'get_minutes')],
    ['another file in the header', modern('resources/read', { uri: `${GUIDE}/SKILL.md` }), modernHeaders('resources/read', `${GUIDE}/references/meetings.md`)],
    ['no file in the header', modern('resources/read', { uri: `${GUIDE}/SKILL.md` }), modernHeaders('resources/read')],
  ] as Array<[string, unknown, Record<string, string>]>) {
    const [status, error] = await ask(body, h);
    assert.equal(status, 400, name);
    assert.equal(error.code, -32020, name);
  }
  const later = modern('tools/list');
  (later.params._meta as Record<string, unknown>)['io.modelcontextprotocol/protocolVersion'] = '2031-01-01';
  const [status, error] = await ask(later, { ...headers, 'mcp-protocol-version': '2031-01-01' });
  assert.equal(status, 400);
  assert.equal(error.code, -32022);
  assert.deepEqual(error.data, { supported: [NOW], requested: '2031-01-01' });

  assert.deepEqual((({ 0: s, 1: e }) => [s, e.code])(await ask(modern('prompts/list'), modernHeaders('prompts/list'))), [404, -32601]);
  assert.equal((await ask(modern('tools/call', { name: 'delete_project' }), modernHeaders('tools/call', 'delete_project')))[1].code, -32602);
  assert.equal((await ask('{', {}))[1].code, -32700);
  assert.equal((await ask([list], headers))[1].code, -32600);
  assert.equal((await ask({ jsonrpc: '2.0', id: { a: 1 }, method: 'ping' }, {}))[1].code, -32600);

  // A header can carry the tool's name in base64.
  const coded = await send(env, modern('tools/call', { name: 'board_overview' }), { headers: modernHeaders('tools/call', `=?base64?${btoa('board_overview')}?=`) });
  assert.equal(coded.status, 200);
});

test('an app on an older protocol opens with initialize', async () => {
  const env = setup();
  const init = async (version: string) => ((await (await send(env, { jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: version, capabilities: {}, clientInfo: { name: 'Old', version: '1' } } })).json()) as any).result;
  const first = await init('2025-06-18');
  assert.equal(first.protocolVersion, '2025-06-18');
  assert.deepEqual(first.capabilities, { tools: {} });
  assert.equal(first.serverInfo.name, 'porchlight-board-room');
  assert.equal((await init('2024-11-05')).protocolVersion, '2025-11-25');

  const ready = await send(env, { jsonrpc: '2.0', method: 'notifications/initialized' });
  assert.equal(ready.status, 202);
  assert.equal(await ready.text(), '');
  const headers = { 'mcp-protocol-version': '2025-06-18', 'user-agent': 'old-app/2.1 (test)' };
  const { result } = (await (await send(env, { jsonrpc: '2.0', id: 'a', method: 'tools/list' }, { headers })).json()) as any;
  assert.equal(result.tools.length, FIRST_TOOLS.length);
  assert.equal(result.resultType, undefined);
  const called = (await (await send(env, { jsonrpc: '2.0', id: 'b', method: 'tools/call', params: { name: 'board_overview' } }, { headers })).json()) as any;
  assert.equal(JSON.parse(called.result.content[0].text).community, pack.community.name);
  const noted = (await env.DB.prepare('SELECT client, tool, times FROM agent_reads ORDER BY tool').all<Record<string, unknown>>()).results.map((r) => ({ ...r }));
  assert.deepEqual(noted, [{ client: 'old-app', tool: 'board_overview', times: 1 }, { client: 'Old', tool: 'connect', times: 2 }], 'its list of tools comes after it has opened, so that counts once');
  const unknown = await send(env, { jsonrpc: '2.0', id: 'c', method: 'prompts/list' }, { headers });
  assert.equal(unknown.status, 200);
  assert.equal(((await unknown.json()) as any).error.code, -32601);
});

test('an agent reads the projects, the calendar, meetings, decisions and minutes', async () => {
  const env = await filled();
  const home = (await call(env, 'board_overview')).data;
  assert.equal(home.next_meeting.days_away, 10);
  assert.deepEqual(home.next_meeting.projects, ['G-1']);
  assert.deepEqual(home.late.map((p: any) => p.id), ['L-1']);
  assert.equal(home.open_projects, 2);
  assert.equal(home.draft_minutes_being_checked, 1);
  assert.equal(home.minutes_waiting_for_approval.length, 1);

  assert.deepEqual((await call(env, 'list_projects')).data.projects.map((p: any) => p.id), ['G-1', 'L-1']);
  assert.deepEqual((await call(env, 'list_projects', { show: 'all', lead: 'riley' })).data.projects.map((p: any) => p.id), ['G-1']);
  assert.deepEqual((await call(env, 'list_projects', { show: 'done' })).data.projects.map((p: any) => p.id), ['P-1']);

  const pump = (await call(env, 'get_project', { id: 'G-1' })).data;
  assert.equal(pump['Next step'], 'Compare the two bids.');
  assert.equal(pump.decisions[0].text, 'Asked for a third bid.');
  assert.ok(pump.changes.some((x: any) => x.what === 'Next step changed'));
  assert.equal(pump.page, 'https://hoa.example.org/desk/board/projects/G-1');
  assert.match(JSON.stringify(pump), /https:\/\/files\.example\.org\/d\/555-0142-abc/, 'a link keeps its numbers');

  const calendar = (await call(env, 'list_calendar')).data;
  assert.deepEqual(calendar.entries.map((x: any) => x.title), ['Quarterly board meeting', 'Insurance renewal']);
  assert.equal(calendar.entries[0].projects_due, 1);
  assert.equal((await call(env, 'list_calendar', { meetings_only: true })).data.count, 1);
  assert.equal((await call(env, 'list_calendar', { from: day(-90), to: day(-70) })).data.count, 1);

  const meeting = (await call(env, 'get_meeting', { date: day(10) })).data;
  assert.equal(meeting.packet_summary, 'CHECKEDSUMMARY of the packet');
  assert.equal(meeting.Time, '6 PM');
  assert.equal((await call(env, 'get_meeting', { date: day(-80) })).data.minutes.length, 2);
  assert.equal((await call(env, 'list_decisions', { project: 'G-1' })).data.count, 1);
  assert.equal((await call(env, 'list_decisions', { from: day(-5) })).data.count, 0);

  const { minutes, drafts_being_checked } = (await call(env, 'list_minutes')).data;
  assert.equal(drafts_being_checked, 1);
  assert.equal(minutes.length, 2);
  const texts = await Promise.all(minutes.map(async (m: any) => (await call(env, 'get_minutes', { id: m.id })).data));
  assert.match(texts.find((m) => /APPROVEDMINUTES/.test(m.text)).state, /^Approved by the board/);
  assert.match(texts.find((m) => /CHECKEDMINUTES/.test(m.text)).state, /NOT approved/);
  assert.equal(texts[0].details.present, 'Riley Stone, President');
});

test("an agent reads the community's answers and documents, with their pages", async () => {
  const env = await filled();
  const found = (await call(env, 'search_documents', { query: 'fence height' })).data;
  assert.ok(found.answers.length && found.passages.length);
  const answer = (await call(env, 'read_answer', { id: found.answers[0].id })).data;
  assert.equal(answer.question, found.answers[0].question);
  assert.ok(answer.answer.length > 40);
  const hit = found.passages.find((p: any) => p.page_number !== null);
  const page = (await call(env, 'read_document', { document: hit.document, page: hit.page_number })).data;
  assert.equal(page.title, hit.title);
  assert.ok(page.text.includes(hit.text.slice(0, 60)));
  assert.equal(page.page, `https://hoa.example.org/library/${hit.document}/${hit.page_number}`);
  assert.equal((await handle(new Request(page.page), env, pack)).status, 200, 'the link opens');
  assert.match((await call(env, 'read_document', { document: hit.document })).text, /Say which page/);
  assert.match((await call(env, 'read_document', { document: hit.document, page: 9999 })).text, /no text on that page/);
});

/** A board room with figures too: a financial and a management report, a sent question, and a recorded sale. */
async function withReports(): Promise<TestEnv> {
  const env = await filled();
  const db = env.DB;
  const month = (back: number) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1)).toISOString().slice(0, 7);
  for (const back of [3, 2]) {
    const { data } = readFinancials(sortPages(splitPages(sampleFinancials(month(back), 3)), 'financial').kept);
    await addReport(db, { kind: 'financial', data: data! }, 'https://files.example.org/REPORTSOURCE', staff);
  }
  const management = { date: `${month(2)}-10`, items: [{ section: 'done', mark: 'A', text: 'REPORTITEM, call 555-0142', page: 1 }, { section: 'other', mark: 'B', text: 'The lien at HELDITEM', page: 1 }], contracts: [{ type: 'Pond', vendor: 'CONTRACTINREPORT', ends: 'N/A', cost: 'Hourly' }], totals: [] } as unknown as ManagementData;
  await addReport(db, { kind: 'management', data: management }, 'https://files.example.org/REPORTSOURCE', staff);
  const at = '2026-01-01T00:00:00Z';
  db.exec(`UPDATE money_accounts SET code = '1000';
    INSERT INTO board_questions (key, text, status, answer, asked_on, reply, reply_at, reply_by, reply_done, created_at, created_by, updated_at, updated_by)
      VALUES ('sent', 'SENTTEXT', 'answered', 'CONTRACTSIDEANSWER', '2026-01-02', 'MANAGERREPLY', '${at}', 'manager@example.org', 1, '${at}', '${staff}', '${at}', '${staff}');`);
  return env;
}
const open = async (env: TestEnv, ...parts: AgentPart[]) => {
  for (const part of PART_IDS) await setPart(env.DB, part, parts.includes(part), staff);
};

/** One call of every tool there is, and of each kind of record. */
async function everyCall(env: TestEnv): Promise<Array<[string, Record<string, unknown>]>> {
  const ids = (await env.DB.prepare('SELECT id FROM board_minutes').all<{ id: number }>()).results.map((r) => r.id);
  const reports = await listReports(env.DB);
  const calls: Array<[string, Record<string, unknown>]> = [
    ...pack.boardGuide!.files.map((f): [string, Record<string, unknown>] => ['board_guide', { part: f.path }]),
    ['board_overview', {}],
    ['list_projects', { show: 'all' }],
    ...['G-1', 'L-1', 'X-1', 'P-1'].map((id): [string, Record<string, unknown>] => ['get_project', { id }]),
    ['list_calendar', { from: '2020-01-01', to: '2040-01-01' }],
    ['get_meeting', {}],
    ['get_meeting', { date: day(-80) }],
    ['list_decisions', {}],
    ['list_minutes', {}],
    ...ids.map((id): [string, Record<string, unknown>] => ['get_minutes', { id }]),
    ...['INBOXTEXT', 'FILEDTEXT', 'TRANSCRIPTTEXT', 'CONTRACTNOTE', 'ACCOUNTNOTE', 'FUNDNOTE', 'WORKNOTE', 'COVERNOTE', 'DISCLOSURENOTE', 'RECORDSWHAT', 'REQUESTBODY', 'DRAFTMINUTES', 'SECRETADVICE'].map((query): [string, Record<string, unknown>] => ['search_documents', { query }]),
    ['read_answer', { id: 'solar-panels' }],
    ['read_document', { document: 'declaration', page: 2 }],
    ['get_budget', {}],
    ['get_reserves', {}],
    ['get_reserves', { fund: 1 }],
    ['get_insurance', {}],
    ['list_accounts', {}],
    ['list_reports', {}],
    ...[...reports.financials, ...reports.management].map((r): [string, Record<string, unknown>] => ['get_report', { id: r.id }]),
    ['list_questions', {}],
    ['list_findings', {}],
    ['list_contracts', { ended: true }],
    ['get_contract', { id: 1 }],
    ['list_prices', {}],
    ['fill_in_project', { id: 'L-1', next_step: 'Ask again.' }],
    ['fill_in_date', { date: day(20), title: 'Walk the grounds' }],
    ['fill_in_decision', { decided_on: day(-80), text: 'Asked for a bid.', result: 'Passed' }],
  ];
  assert.deepEqual([...new Set(calls.map(([name]) => name))].sort(), AGENT_TOOLS.map((t) => t.name).sort(), 'a new tool needs a line here');
  return calls;
}
const everything = async (env: TestEnv, sent: Sent = {}) => Promise.all((await everyCall(env)).map(async ([name, args]) => ({ name, ...(await call(env, name, args, sent)) })));

/** Words from records no agent gets, whatever is open. */
const NEVER = ['INBOX', 'FILED', 'TRANSCRIPT', 'FEEDBACK', 'DISCLOSURE', 'RECORDSW', 'RECORDSNOTE', 'REQUEST', 'DRAFTMINUTES', 'DRAFTSUMMARY', 'ARCHIVED', 'FIRSTWORDS', 'SECRETADVICE', 'HELDITEM', 'REPORTSOURCE', 'pat@', 'bids@', ' 555-0142 ', '555-0142 by phone', 'call 555-0142', staff, 'manager@example.org'];
/** Words from each part, with the parts that all have to be open before they come back. */
const MARKS: Array<[string, AgentPart[]]> = [
  ['ACCOUNTBANK', ['money']], ['ACCOUNTNOTE', ['money']], ['FUNDNAME', ['money']], ['FUNDNOTE', ['money']], ['WORKNAME', ['money']], ['WORKNOTE', ['money']], ['COVERNAME', ['money']], ['COVERNOTE', ['money']],
  ['REPORTITEM', ['reports']], ['SENTTEXT', ['reports']], ['MANAGERREPLY', ['reports']],
  ['CONTRACTSERVICE', ['contracts']], ['CONTRACTVENDOR', ['contracts']], ['CONTRACTNOTE', ['contracts']],
  ['CONTRACTINREPORT', ['reports', 'contracts']], ['CONTRACTSIDEANSWER', ['reports', 'contracts']], ['QUESTIONTEXT', ['reports', 'contracts']],
];

test('nothing private comes back from any tool, and each part of the board room only once it is open', async () => {
  const env = await withReports();
  for (const parts of [[], ['money'], ['reports'], ['contracts'], ['forms'], ['reports', 'contracts'], [...PART_IDS]] as AgentPart[][]) {
    await open(env, ...parts);
    const got = await everything(env);
    const all = got.map((r) => r.text).join('\n');
    const which = parts.join(' and ') || 'nothing';
    for (const word of NEVER) assert.ok(!all.includes(word), `${word} came back with ${which} open`);
    for (const [word, needs] of MARKS) assert.equal(all.includes(word), needs.every((p) => parts.includes(p)), `${word} with ${which} open`);
    // Every closed tool says so, and no open one does.
    for (const r of got) {
      const closed = (AGENT_TOOLS.find((t) => t.name === r.name)!.needs || []).some((p) => !parts.includes(p));
      assert.equal(/isn't open to AI agents/.test(r.text), closed, `${r.name} with ${which} open`);
    }
    assert.ok(all.includes(LEFT_OUT));
    assert.match(all, /\[contact removed\]/);
    assert.match(all, /CHECKEDMINUTES[\s\S]*APPROVEDMINUTES|APPROVEDMINUTES[\s\S]*CHECKEDMINUTES/, 'the open ones do');
  }
});

test('an email or a phone number typed in any box of these records is taken out', async () => {
  const env = await withReports();
  await open(env, ...PART_IDS);
  const db = env.DB;
  // Every box that takes words, in every table the money, report and contract tools read.
  const CONTACTS = 'SOMEWORDS pat@example.org or 555-0142';
  const FIXED = new Set(['id', 'fund_id', 'code', 'state', 'spread', 'paper', 'at_end', 'cost_per', 'archived', 'revision', 'created_at', 'created_by', 'updated_at', 'updated_by', 'key', 'status', 'asked_on', 'reply_at', 'reply_by', 'kind', 'data', 'source', 'as_of', 'period']);
  for (const table of ['board_contracts', 'money_accounts', 'money_funds', 'money_work', 'money_cover', 'board_questions']) {
    const columns = (await db.prepare(`PRAGMA table_info(${table})`).all<{ name: string; type: string }>()).results;
    const typed = columns.filter((c) => c.type === 'TEXT' && !FIXED.has(c.name) && !/_on$|_year$/.test(c.name)).map((c) => c.name);
    assert.ok(typed.length, table);
    db.exec(`UPDATE ${table} SET ${typed.map((c) => `${c} = '${CONTACTS} in ${table}.${c}'`).join(', ')}`);
  }
  // A newer contract with no signed copy, from someone else: the app's own sentence names them.
  const by = `'2026-01-01T00:00:00Z', '${staff}', '2026-01-01T00:00:00Z', '${staff}'`;
  db.exec(`INSERT INTO board_contracts (service, vendor, starts_on, paper, budget_line, created_at, created_by, updated_at, updated_by) SELECT service, 'NEXTVENDOR pat@example.org', '${day(10)}', 'unsigned', 'BUDGETLINE 555-0142', ${by} FROM board_contracts WHERE id = 1`);
  const { management } = await listReports(db);
  const data = { ...management[0].data, contracts: [{ type: 'Pond', vendor: 'Pond pat@example.org', ends: 'ENDSCELL, call 555-0142', cost: 'Hourly' }] };
  db.exec(`UPDATE board_reports SET data = '${JSON.stringify(data).replace(/'/g, "''")}' WHERE id = ${management[0].id}`);

  const got = (await everything(env)).filter((r) => MONEY_TOOLS.some((t) => t.name === r.name));
  for (const r of got) assert.doesNotMatch(r.text, /pat@|555-0142/, r.name);
  const all = got.map((r) => r.text).join('\n');
  for (const word of ['The next one, with NEXTVENDOR', 'ENDSCELL', 'board_contracts.budget_line', 'money_accounts.bank', 'money_funds.held_note', 'money_work.links', 'money_cover.limit_note', 'board_questions.reply']) assert.ok(all.includes(word), `${word} did come back`);
  // A number in the manager's books isn't a phone number, and a page's address stays whole.
  assert.deepEqual(clearedOfContacts({ account: '555-0142', page: 'https://hoa.example.org/555-0142', name: '555-0142', list: [{ note: 'pat@example.org' }], none: null, n: 5 }), { account: '555-0142', page: 'https://hoa.example.org/555-0142', name: '[contact removed]', list: [{ note: '[contact removed]' }], none: null, n: 5 });
});

test('recorded home sales stay out of what an agent hears about the reports', async () => {
  const env = await withReports();
  await open(env, ...PART_IDS);
  const { text } = await call(env, 'list_findings');
  const { financials } = await listReports(env.DB);
  await env.DB.prepare("INSERT INTO property_sales (account, paper, day, deed, price_cents, added_at, note) VALUES (?, 'SALEDEED', ?, 'WD', 100000000, '2026-08-05T00:00:00Z', 'SALENOTE')").bind(pack.property!.accounts['14 Maple Court'], `${financials[0].period}-04`).run();
  const page = await handle(new Request('https://hoa.example.org/desk/board/reports/questions'), env, pack, undefined, { who: staff, canAct: true });
  assert.match(await page.text(), /Garden fee: /, 'the board sees what the sale raises');
  assert.equal((await call(env, 'list_findings')).text, text);
  assert.doesNotMatch((await everything(env)).map((r) => r.text).join('\n'), /SALENOTE|SALEDEED|14 Maple Court/);
});

test("a part reaches only the agents of people whose own role opens it", async () => {
  const env = await withReports();
  await open(env, ...PART_IDS);
  const names = async (access: Record<string, string>) => {
    env.DB.exec(`INSERT OR REPLACE INTO staff_roles (id, name, access) VALUES ('test', 'Test', '${JSON.stringify(access)}'); INSERT OR IGNORE INTO staff_accounts (email, role, added_at, added_by) VALUES ('robin@example.org', 'test', '2026-12-01T00:00:00Z', '${staff}')`);
    const as = await token('agents', { email: 'robin@example.org' });
    const res = await send(env, modern('tools/list'), { as, headers: modernHeaders('tools/list') });
    if (res.status !== 200) return res.status;
    const listed = ((await res.json()) as any).result.tools.map((t: any) => t.name) as string[];
    // What's offered and what answers are the same.
    for (const r of await everything(env, { as })) assert.equal(/isn't open to AI agents/.test(r.text), !listed.includes(r.name), r.name);
    return listed.filter((n) => !FIRST_TOOLS.some((t) => t.name === n));
  };
  const needing = (...parts: AgentPart[]) => AGENT_TOOLS.filter((t) => t.needs?.every((p) => parts.includes(p))).map((t) => t.name);
  assert.deepEqual(await names({ board: 'look' }), []);
  assert.deepEqual(await names({ board: 'change' }), needing('forms'));
  assert.deepEqual(await names({ board: 'look', money: 'look' }), needing('money'));
  assert.deepEqual(await names({ board: 'change', money: 'change', reports: 'look', contracts: 'look' }), needing(...PART_IDS));
  assert.equal(await names({ reports: 'change', money: 'look' }), 403, 'without the board room there is no agent at all');
});

test('an administrator opens and closes a part, everyone in the board room sees which, and it is kept', async () => {
  const env = await filled();
  const page = 'https://hoa.example.org/desk/board/agents';
  const as = async (who: string, fields?: Record<string, string>) => handle(new Request(page, { headers: { 'cf-access-jwt-assertion': await token('desk', { email: who }), origin: 'https://hoa.example.org' }, ...(fields && { method: 'POST', body: new URLSearchParams(fields) }) }), env, pack);
  await env.DB.prepare("INSERT INTO staff_accounts (email, role, added_at, added_by) VALUES ('priya@example.org', 'board', '2026-12-01T00:00:00Z', ?)").bind(staff).run();
  const tools = async () => ((await (await send(env, modern('tools/list'), { headers: modernHeaders('tools/list') })).json()) as any).result.tools.map((t: any) => t.name) as string[];

  assert.deepEqual(await openParts(env.DB, pack), [], 'every part starts closed');
  const first = await (await as(staff)).text();
  for (const part of PART_IDS) assert.match(first, new RegExp(`name="part" value="${part}"><button[^>]* value="on">Turn on`), part);
  assert.match(first, /What it can't<\/h2>[\s\S]*Vendor contracts/);

  // A director who doesn't look after accounts sees the list and can't change it.
  const theirs = await (await as('priya@example.org')).text();
  assert.match(theirs, /An administrator turns them on/);
  assert.doesNotMatch(theirs, /name="part"/);
  assert.equal((await as('priya@example.org', { part: 'money', action: 'on' })).status, 403);
  for (const wrong of [{ part: 'people', action: 'on' }, { part: 'money', action: 'maybe' }, { action: 'on' }] as Array<Record<string, string>>) assert.equal((await as(staff, wrong)).status, 400, JSON.stringify(wrong));
  assert.deepEqual(await openParts(env.DB, pack), []);
  assert.ok(!(await tools()).includes('list_contracts'));

  const done = await as(staff, { part: 'contracts', action: 'on' });
  assert.equal(done.status, 303);
  await as('casey@example.org', { part: 'contracts', action: 'on' });
  assert.deepEqual((await openParts(env.DB, pack)).map((o) => [o.part, o.on_by]), [['contracts', staff]], 'a second press changes nothing');
  assert.ok((await tools()).includes('list_contracts'));
  const after = await (await handle(new Request(new URL(done.headers.get('location')!, page), { headers: { 'cf-access-jwt-assertion': await token('desk') } }), env, pack)).text();
  assert.match(after, /role="status"[^>]*>Contracts: agents can use this now\./);
  assert.match(after, /What it can read<\/h2>[\s\S]*Vendor contracts[\s\S]*What it can't/);

  await as(staff, { part: 'contracts', action: 'off' });
  assert.ok(!(await tools()).includes('list_contracts'));
  assert.match((await call(env, 'list_contracts')).text, /isn't open to AI agents for this person: Contracts\. An administrator turns each part on at https:\/\/hoa\.example\.org\/desk\/board\/agents/);
  const log = (await env.DB.prepare("SELECT actor, action, target FROM audit_log WHERE action LIKE 'access:agents%' ORDER BY id").all<Record<string, unknown>>()).results.map((r) => ({ ...r }));
  assert.deepEqual(log, [{ actor: staff, action: 'access:agents-on', target: AGENT_PARTS.contracts.name }, { actor: staff, action: 'access:agents-off', target: AGENT_PARTS.contracts.name }]);
  const accounts = await handle(new Request('https://hoa.example.org/desk/accounts', { headers: { 'cf-access-jwt-assertion': await token('desk') } }), env, pack);
  assert.match(await accounts.text(), /Opened to AI agents: Contracts/);

  // A site without the manager's reports has no figures to open.
  await setPart(env.DB, 'money', true, staff);
  assert.deepEqual(await openParts(env.DB, { ...pack, board: { ...pack.board!, reports: undefined } }), []);
});

test('the instructions say what is open, and only that', async () => {
  const env = await filled();
  const said = async () => ((await (await send(env, modern('server/discover'), { headers: modernHeaders('server/discover') })).json()) as any).result.instructions as string;
  const none = await said();
  assert.match(none, /Not here: [^.]*the manager's reports, money, vendor contracts/);
  assert.doesNotMatch(none, /fill_in/);
  await open(env, 'money', 'forms');
  const some = await said();
  assert.match(some, /^[^\n]*minutes, money, and the community's own rules/);
  assert.match(some, /Not here: [^.]*the manager's reports, vendor contracts/);
  assert.match(some, /fill_in tools[^\n]*never say that something was added/);
});

test('the figures an agent gets are the ones on the pages', async () => {
  const env = await withReports();
  await open(env, ...PART_IDS);
  const { financials } = await listReports(env.DB);
  const latest = financials[financials.length - 1];
  const budget = (await call(env, 'get_budget')).data;
  assert.equal(budget.through, latest.period);
  const lines = budget.spending.flatMap((g: any) => g.lines);
  const spent = latest.data.budget.filter((l) => l.part === 'expense');
  assert.equal(lines.length, spent.length);
  assert.equal(budget.spending_total.actual, spent.reduce((n, l) => n + (l.year[0] || 0), 0) / 100);
  assert.equal(budget.spending_total.budget_for_the_year, spent.reduce((n, l) => n + (l.annual || 0), 0) / 100);
  assert.match((await call(env, 'get_budget', { year: 1999 })).text, /no figures for 1999/);

  const accounts = (await call(env, 'list_accounts')).data;
  const checking = latest.data.balance.find((l) => l.code === '1000')!;
  assert.equal(accounts.accounts.find((a: any) => a.account === '1000').balance, checking.cents / 100);
  assert.equal(accounts.accounts.find((a: any) => a.account === '1000').comes_due, day(9));

  // Nothing says which account is this fund's, so there is no balance rather than a zero.
  const fund = (await call(env, 'get_reserves', { fund: 1 })).data;
  assert.match(fund.balance, /^unknown/);
  assert.deepEqual(fund.years, []);
  assert.equal(fund.work[0].next_due, 2026);
  assert.match((await call(env, 'get_reserves', { fund: 9 })).text, /no fund with that id/);

  const contract = (await call(env, 'get_contract', { id: 1 })).data;
  assert.equal(contract.ends, day(9));
  assert.match(contract.needs_a_look, /^Ends/);
  assert.equal((await call(env, 'list_contracts', { service: 'nothing like it' })).data.count, 0);
  assert.equal((await call(env, 'board_overview')).data.contracts_to_look_at[0].id, 1);
  assert.equal((await call(env, 'list_questions')).data.questions[0].state, 'settled');
  assert.match((await call(env, 'get_report', { id: 99 })).text, /list_reports/);
});

test('a filled-in form is a link: nothing is saved until a person sends it', async () => {
  const env = await filled();
  await open(env, 'forms');
  const db = env.DB;
  const count = async () => JSON.stringify((await db.prepare('SELECT (SELECT COUNT(*) FROM board_items) AS items, (SELECT COUNT(*) FROM board_changes) AS changes, (SELECT COUNT(*) FROM board_decisions) AS decisions').first())!);
  const desk = async (link: string, who = staff) => handle(new Request(link, { headers: { 'cf-access-jwt-assertion': await token('desk', { email: who }) } }), env, pack);
  const before = await count();

  const made = (await call(env, 'fill_in_project', { title: 'Bench <b>& "gate"', lead: 'Riley', status: 'in progress', next_step: 'Get two prices.\nThen ask.' })).data;
  assert.equal(made.saved, false);
  assert.match(made.next, /Nothing is saved\..*"Add the project"/);
  const form = await (await desk(made.link)).text();
  assert.match(form, /A link filled in (?:&quot;[^&]+&quot;, ){3}and &quot;[^&]+&quot;\. It may have come from an AI/);
  assert.match(form, /name="title"[^>]* value="Bench &lt;b&gt;&amp; &quot;gate&quot;"/);
  assert.match(form, /<option value="In progress" selected>/);
  assert.match(form, />Get two prices\.\nThen ask\.<\/textarea>/);

  const changed = (await call(env, 'fill_in_project', { id: 'G-1', next_step: 'Ask for a third.', due: day(30) })).data;
  assert.deepEqual(changed.project, { id: 'G-1', title: 'Fountain pump' });
  const again = await (await desk(changed.link)).text();
  assert.match(again, />Compare the two bids\.\nAsk for a third\.<\/textarea>/, "what's there now stays");
  assert.match(again, /<details id="change" open>/);

  const date = (await call(env, 'fill_in_date', { date: day(40), title: 'Board meeting', meeting: true, time: '6 to 8 PM' })).data;
  const calendar = await (await desk(date.link)).text();
  assert.match(calendar, /name="time" type="time" value="18:00"/);
  assert.match(calendar, /name="time-end" type="time" value="20:00"/);
  assert.match(calendar, /<option value="Meeting" selected>/);

  const decision = (await call(env, 'fill_in_decision', { decided_on: day(-80), text: 'Asked Pat for a bid.', result: 'Passed', project: 'G-1' })).data;
  assert.deepEqual(decision.already_recorded_that_day, ['Asked for a third bid.']);
  const log = await (await desk(decision.link)).text();
  assert.match(log, new RegExp(`name="decided_on" type="date" value="${day(-80)}"`));
  assert.match(log, /<option value="G-1" selected>/);
  assert.match(log, /A link filled in &quot;Date&quot;, &quot;What was decided&quot;, &quot;Result&quot;, and &quot;Project&quot;/);

  assert.equal(await count(), before, 'neither the tools nor the links save anything');

  // The person sends the form, and it's saved as theirs.
  const values = new URLSearchParams({ 'form-action': 'save', title: 'Bench', status: 'In progress' });
  const sent = await handle(new Request('https://hoa.example.org/desk/board/projects/new', { method: 'POST', body: values, headers: { 'cf-access-jwt-assertion': await token('desk'), origin: 'https://hoa.example.org' } }), env, pack);
  assert.equal(sent.status, 303);
  assert.equal((await db.prepare("SELECT actor FROM board_changes WHERE what = 'added' ORDER BY id DESC").first<{ actor: string }>())!.actor, staff);
});

test('a link fills in only the boxes it may, and only for someone who can save them', async () => {
  const env = await filled();
  const get = async (path: string, canAct = true) => (await handle(new Request(`https://hoa.example.org/desk/board/${path}`), env, pack, undefined, { who: staff, canAct })).text();
  const NOTE = /A link filled in/;
  assert.doesNotMatch(await get('projects/new?title=Plain&fill-id=Z-9&fill-links=https://elsewhere.example&fill-other=x'), /Plain|Z-9|elsewhere|A link filled in/);
  assert.doesNotMatch(await get('projects/new?fill-title=Sneaky', false), /Sneaky/);
  assert.doesNotMatch(await get('decisions?fill-text=Sneaky', false), /Sneaky/);
  const named = await get('projects/G-1?fill-title=Renamed');
  assert.doesNotMatch(named, /Renamed/);
  assert.doesNotMatch(named, NOTE);
  assert.doesNotMatch(await get('projects/X-1?fill-next=More'), NOTE, 'not on a project off the list');
  const attack = '"><script>alert(1)</script>';
  for (const [path, form] of [['projects/new', 'project'], ['projects/G-1', 'project'], ['calendar/new', 'date'], ['decisions', 'decision']] as const) {
    const html = await get(`${path}?${new URLSearchParams(FILLABLE[form].map((k) => [`fill-${k}`, attack]))}`);
    assert.match(html, NOTE, path);
    assert.doesNotMatch(html, /<script>alert/, path);
  }
  const twice = await get(`projects/G-1?${new URLSearchParams({ 'fill-next': 'Compare the two bids.' })}`);
  assert.doesNotMatch(twice, /Compare the two bids\.\nCompare the two bids\./);
});

test('words that don\'t fit under a full next step are never dropped without a sign', async () => {
  const env = await filled();
  await open(env, 'forms');
  const full = `${'Long ago. '.repeat(399)}The end.`;
  assert.deepEqual(await updateItem(env.DB, 'project', 'G-1', { next: full }, staff), []);
  const refused = await call(env, 'fill_in_project', { id: 'G-1', next_step: 'Ask the plumber too.' });
  assert.ok(refused.isError);
  assert.match(refused.text, /doesn't fit under what is there now: the box holds 4000 characters and has 3998/);
  // The link can be older than what's in the box, or made by hand.
  const get = async (query: Record<string, string>) => (await handle(new Request(`https://hoa.example.org/desk/board/projects/G-1?${new URLSearchParams(query)}`), env, pack, undefined, { who: staff, canAct: true })).text();
  const page = await get({ 'fill-next': 'Ask the plumber too.', 'fill-owner': 'Riley' });
  assert.match(page, /A link filled in &quot;[^&]+&quot;\. It may have come/, 'only the box it did fill');
  assert.match(page, /has no room for what the link adds, so it isn&#39;t in the form\. Shorten the box, then add this yourself: Ask the plumber too\.<\/p>/);
  assert.match(page, /The end\.<\/textarea>/, "what's there now stays whole");
  assert.match(await get({ 'fill-next': 'Ask <b>' }), /<p class="callout">&quot;[^&]+&quot; has no room[^<]*Ask &lt;b&gt;<\/p>/, 'also when it was the only box');
  assert.match((await call(env, 'fill_in_project', { id: 'G-1', next_step: 'The end.' })).data.link, /fill-next/, 'words it already has take no room');
});

test('a form that can\'t be filled in says why', async () => {
  const env = await filled();
  await open(env, 'forms');
  for (const [name, args, want] of [
    ['fill_in_project', { lead: 'Riley' }, /name/],
    ['fill_in_project', { title: 'x', status: 'Nope' }, /must be one of: .*In progress/],
    ['fill_in_project', { id: 'NOPE', next_step: 'x' }, /list_projects/],
    ['fill_in_project', { id: 'X-1', next_step: 'x' }, /no project on the list/],
    ['fill_in_project', { id: 'G-1' }, /Say what to change/],
    ['fill_in_project', { id: 'G-1', title: 'New name' }, /can't rename/],
    ['fill_in_date', { date: '2027-02-31', title: 'x' }, /isn't a date/],
    ['fill_in_date', { date: day(3), title: 'x', time: 'noonish' }, /isn't a time/],
    ['fill_in_decision', { decided_on: day(3), text: 'x', result: 'Passed' }, /hasn't come yet/],
    ['fill_in_decision', { decided_on: '2026-02-31', text: 'x', result: 'Passed' }, /real day/],
    ['fill_in_decision', { decided_on: day(-3), text: 'x', result: 'Passed', project: 'NOPE' }, /no project with that ID/],
  ] as Array<[string, Record<string, unknown>, RegExp]>) {
    const got = await call(env, name, args);
    assert.equal(got.isError, true, `${name} ${JSON.stringify(args)}`);
    assert.match(got.text, want);
  }
  const { SITE_URL: _, ...rest } = env;
  assert.match((await call(rest as TestEnv, 'fill_in_project', { title: 'x' })).text, /no link to give/);
});

test("a project's files stay in the board room, and so do their names", async () => {
  const env = await filled();
  const by = `'${now.toISOString()}', '${staff}'`;
  env.DB.exec(`INSERT INTO board_files (id, record, record_id, name, kind, content_type, bytes, sha256, stored, created_at, created_by) VALUES ('f_1', 'project', 'G-1', 'PROJECTFILE', 'pdf', 'application/pdf', 1, 's', 'board/f_1', ${by});
    INSERT INTO board_changes (kind, item_id, at, actor, what, field, new) VALUES ('project', 'G-1', ${by}, 'changed', 'a-file', 'PROJECTFILE')`);
  const said = await call(env, 'get_project', { id: 'G-1' });
  assert.ok(said.data.changes.some((c: { what: string }) => c.what === 'Files changed'), 'only that they changed');
  const all = [said, await call(env, 'board_overview'), await call(env, 'list_projects', { show: 'all' }), await call(env, 'search_documents', { query: 'PROJECTFILE' })].map((r) => r.text).join('\n');
  assert.doesNotMatch(all, /PROJECTFILE|f_1|a-file/);
});

test('notes about collections or a lawyer stay out, and a search can\'t find what was taken out', async () => {
  const env = await filled();
  const next = async (text: string) => {
    await updateItem(env.DB, 'project', 'G-1', { next: text }, staff);
    return (await call(env, 'list_projects', { show: 'all' })).data.projects.find((p: { id: string }) => p.id === 'G-1').next_step;
  };
  for (const text of ['Collections update: review the account at lot 4.', 'Ask the collection agency for a report.', 'The lawyer called.', 'The attorneys recommend accepting it.', 'Discuss the lawsuits.', 'Two closed sessions came of it.', 'They may be sued.', 'A hardship request came in.']) assert.equal(await next(text), LEFT_OUT, text);
  for (const text of ['Move trash collection to Fridays.', 'Pay the pump invoice.']) assert.equal(await next(text), text);
  const led = async (lead: string) => (await call(env, 'list_projects', { show: 'all', lead })).data.projects.map((p: { id: string }) => p.id);
  assert.deepEqual(await led('casey'), ['L-1']);
  for (const lead of ['pat@', 'example.org']) assert.deepEqual(await led(lead), [], lead);
});

test('old decisions and minutes are found however many came after', async () => {
  const env = await filled();
  const old = (await env.DB.prepare("SELECT id FROM board_minutes WHERE status = 'approved'").first<{ id: number }>())!.id;
  const at = '2026-01-01T00:00:00Z';
  env.DB.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 520)
    INSERT INTO board_decisions (decided_on, text, result, created_at, created_by) SELECT '2030-01-01', 'Later ' || i, 'Passed', '${at}', '${staff}' FROM n`);
  await addDecision(env.DB, { decided_on: '2019-05-01', text: 'An early one.', result: 'Passed', vote: null, project_id: null, source: null }, staff);
  const found = (await call(env, 'list_decisions', { from: '2019-01-01', to: '2019-12-31' })).data;
  assert.deepEqual([found.count, found.decisions[0].text], [1, 'An early one.']);
  const last = (await env.DB.prepare('SELECT meeting_id AS id FROM board_minutes WHERE id = ?').bind(old).first<{ id: string }>())!.id;
  for (let i = 0; i < 201; i++) await addMinutes(env.DB, { meetingId: last, details: { time: '', place: '', present: '', absent: '', ended: '', next: '' }, text: 'x', by: 'person' }, staff);
  assert.match((await call(env, 'get_minutes', { id: old })).data.text, /APPROVEDMINUTES/);
  const { minutes, drafts_being_checked } = (await call(env, 'list_minutes')).data;
  assert.deepEqual([minutes.length, drafts_being_checked], [2, 202]);

  // Off the calendar, the meeting's name and day go from minutes the board hasn't approved, which keep their own.
  await setArchived(env.DB, 'date', last, true, staff);
  const named = (await call(env, 'list_minutes')).data.minutes.map((m: any) => [/^Approved/.test(m.state), m.meeting, m.date]);
  assert.deepEqual(named.sort(), [[false, null, null], [true, 'Quarterly board meeting', day(-80)]]);
});

test('a wrong question gets words the agent can use', async () => {
  const env = await filled();
  for (const [name, args, want] of [
    ['board_guide', { part: 'pool' }, /no part called that\. It has: start, drafting, look-it-up, meetings, money, projects\./],
    ['get_project', {}, /needs "id"/],
    ['get_project', { id: 'NOPE' }, /list_projects/],
    ['get_project', { id: 5 }, /must be text/],
    ['get_project', { id: 'G-1', delete: true }, /takes no "delete"/],
    ['get_project', { id: 'x'.repeat(30) }, /too long/],
    ['list_projects', { show: 'everything' }, /one of: open/],
    ['list_calendar', { from: 'next week' }, /such as 2027-02-01/],
    ['get_meeting', { date: day(12) }, /no board meeting/],
    ['get_minutes', { id: 1.5 }, /whole number/],
    ['get_minutes', { id: 99 }, /list_minutes/],
    ['get_minutes', { id: 1 }, /still a draft/],
    ['read_answer', { id: '../x' }, /search_documents/],
    ['read_document', { document: 'nope' }, /search_documents/],
    ['list_projects', { constructor: 'x' }, /takes no "constructor"/],
  ] as Array<[string, Record<string, unknown>, RegExp]>) {
    const got = await call(env, name, args);
    assert.equal(got.isError, true, name);
    assert.match(got.text, want);
  }
  assert.equal((await call(env, 'list_projects', { show: null, lead: '' })).isError, false, 'an empty argument counts as left out');
});

test('staff see what agents read, without the words they searched for', async () => {
  const env = await filled();
  await env.DB.prepare('DELETE FROM agent_reads').run();
  await env.DB.prepare("INSERT INTO agent_reads (day, who, client, tool, about, last_at) VALUES ('2020-01-01', 'old@example.org', '', 'list_projects', '', '2020-01-01T00:00:00Z')").run();
  await call(env, 'get_project', { id: 'G-1' });
  await call(env, 'get_project', { id: 'G-1' });
  await call(env, 'search_documents', { query: 'someone private' });
  await call(env, 'read_document', { document: 'declaration', page: 2 }, { as: await token('agents', { email: 'Casey@example.org' }) });
  const rows = (await env.DB.prepare('SELECT who, client, tool, about, times FROM agent_reads ORDER BY tool').all<Record<string, unknown>>()).results.map((r) => ({ ...r }));
  assert.deepEqual(rows, [
    { who: staff, client: 'ExampleApp', tool: 'get_project', about: 'G-1', times: 2 },
    { who: 'casey@example.org', client: 'ExampleApp', tool: 'read_document', about: 'declaration page 2', times: 1 },
    { who: staff, client: 'ExampleApp', tool: 'search_documents', about: '', times: 1 },
  ]);

  // The page keeps to 90 days even when no agent has come by since.
  await env.DB.prepare("INSERT INTO agent_reads (day, who, client, tool, about, last_at) VALUES ('2020-01-01', 'old@example.org', '', 'list_projects', '', '2020-01-01T00:00:00Z')").run();

  const odd = await send(env, modern('tools/call', { name: 'get_project', arguments: { id: '<b>1</b>' } }, '<script>alert(1)</script>'), { headers: modernHeaders('tools/call', 'get_project') });
  assert.equal(odd.status, 200);
  const open = (path: string, e: Env = env) => handle(new Request(`https://hoa.example.org${path}`), e, pack, undefined, { who: staff, canAct: true });
  const page = await (await open('/desk/board/agents')).text();
  // Fields, so that the keyboard reaches them to copy, each with a button that copies it.
  assert.match(page, /<label for="agents-address">[^<]+<\/label><div class="copyable"><input id="agents-address" type="text" readonly value="https:\/\/agents\.example\.org\/mcp"><button [^>]*data-copy="agents-address"[^>]*>Copy<span class="sr"> the address</);
  assert.match(page, /<label for="agents-command">[^<]+<\/label><div class="copyable"><input id="agents-command" type="text" readonly value="claude mcp add [^"]*https:\/\/agents\.example\.org\/mcp"><button [^>]*data-copy="agents-command"[^>]*>Copy<span class="sr"> the command</);
  // ChatGPT has no link that fills in its form, so its steps come with the address.
  assert.match(page, /id="agents-address"[\s\S]*?<summary>Use ChatGPT<\/summary>[\s\S]*?href="https:\/\/chatgpt\.com\/plugins"/);
  assert.match(page, /<span>Read a project: G-1 <span class="meta">2 times<\/span><\/span>/);
  assert.match(page, /<span>Read a document page: declaration page 2<\/span>/);
  assert.match(page, /a skill called <strong>maple-commons-board-guide<\/strong>/);
  assert.doesNotMatch(page, /someone private|<script>alert|old@example/);
  assert.match(await (await open('/desk')).text(), /href="\/desk\/board\/agents"/);

  const off = { ...env, AGENT_HOST: undefined };
  assert.equal((await open('/desk/board/agents', off)).status, 404);
  assert.doesNotMatch(await (await open('/desk', off)).text(), /AI agents/);
});

/** The lines of the list on a page, as day, whose, app and what. */
function readsOn(page: string): string[] {
  const text = (html: string) => html.replace(/<[^>]+>/g, '').trim();
  return [...page.matchAll(/<h3 id="reads-\d+">([^<]*)<\/h3>((?:<p class="whose"[\s\S]*?<\/ul>)+)/g)].flatMap(([, on, visits]) =>
    [...visits.matchAll(/<p class="whose" [^>]*>([\s\S]*?)<\/p><ul [^>]*>([\s\S]*?)<\/ul>/g)].flatMap(([, whose, lines]) =>
      [...lines.matchAll(/<li><span class="meta">[^<]*<\/span>([\s\S]*?)<\/li>/g)].map((m) => `${on} | ${text(whose)} | ${text(m[1])}`)));
}

test('the whole list of what agents read can be searched, narrowed down and paged through', async (t) => {
  // A few days after the clocks changed, and late in the evening: by UTC it's already tomorrow.
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-11-05T06:30:00Z') });
  const day = (ahead: number) => dueDate('2026-11-04', ahead, 'calendar');
  const env = setup();
  const add = (ago: number, at: string, who: string, client: string, tool: string, about = '', times = 1) =>
    env.DB.prepare('INSERT INTO agent_reads (day, who, client, tool, about, times, last_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(day(-ago), who, client, tool, about, times, `${day(-ago)}T${at}:00Z`).run();
  await add(0, '18:05', staff, 'Claude', 'get_project', 'G-1', 3);
  await add(0, '18:04', 'casey@example.org', 'ChatGPT', 'list_projects');
  await add(0, '18:03', staff, 'Claude', 'connect');
  await add(6, '18:00', staff, '', 'get_project', 'G-10');
  await add(7, '18:00', staff, 'Claude', 'search_documents');
  await add(40, '18:00', 'casey@example.org', '<b>App</b>', 'read_document', 'declaration page 2');
  const open = async (query = '', e: Env = env, user = { who: staff, canAct: true }) => handle(new Request(`https://hoa.example.org/desk/board/agents/reads${query}`), e, pack, undefined, user);
  const lines = async (query = '') => readsOn(await (await open(query)).text()).map((l) => l.split(' | ').slice(1).join(' | '));

  const all = await (await open()).text();
  assert.equal(readsOn(all).length, 6);
  assert.match(all, /<p role="status">6 lines, latest first\.<\/p>/);
  // A person's lines in one app are together, though someone else's agent came by in between.
  assert.deepEqual((await lines()).slice(0, 3), ['board@example.org in Claude | Read a project: G-1 3 times', 'board@example.org in Claude | Connected', 'casey@example.org in ChatGPT | List projects']);
  assert.match(all, /in &lt;b&gt;App&lt;\/b&gt;/);
  // Each list says its day, whose agent and the app to someone who goes straight to it.
  const names = [...all.matchAll(/<ul role="list" aria-labelledby="(reads-\d+) (reads-\d+-\d+)">/g)];
  assert.equal(names.length, 5);
  for (const id of names.flatMap(([, on, whose]) => [on, whose])) assert.equal(all.split(` id="${id}"`).length, 2, id);
  assert.doesNotMatch(all, /<b>App/);
  assert.doesNotMatch(all, /<details open><summary>Filter|class="reads-pages"/);

  // Search takes what the page shows, however it's typed, and every word has to be in the line.
  assert.deepEqual(await lines('?q=read+a+project:+g-10'), ["board@example.org in an app that didn't say its name | Read a project: G-10"]);
  assert.deepEqual(await lines('?q=DECLARATION'), ['casey@example.org in &lt;b&gt;App&lt;/b&gt; | Read a document page: declaration page 2']);
  assert.deepEqual(await lines('?q=casey+chatgpt'), ['casey@example.org in ChatGPT | List projects']);
  assert.deepEqual(await lines('?q=connected'), ['board@example.org in Claude | Connected']);
  assert.equal((await lines('?q=read+a+project+g-1+board+claude')).length, 1);
  assert.equal((await lines('?q=read+a+project+g-1+board+claude+nowhere')).length, 0, 'the last word counts as much as the first');
  assert.deepEqual(await lines('?q=%25'), [], 'a percent sign is only a percent sign');

  assert.equal((await lines('?who=casey%40example.org')).length, 2);
  assert.equal((await lines('?app=Claude')).length, 3);
  assert.deepEqual(await lines('?app=%28none%29'), ["board@example.org in an app that didn't say its name | Read a project: G-10"]);
  assert.match(await (await open('?app=%28none%29')).text(), /<option value="\(none\)" selected>\(not given\)</);
  // An app may call itself that, and a long name can be cut at a space.
  const cut = clientName({ clientInfo: { name: `${'A'.repeat(39)} helper` } }, null);
  assert.equal(cut, `${'A'.repeat(39)} `);
  assert.doesNotMatch(clientName({ clientInfo: { name: '(none)' } }, null), /[()]/);
  await add(50, '18:00', staff, 'Not given', 'get_minutes', '1');
  await add(51, '18:00', staff, cut, 'get_minutes', '2');
  assert.match(await (await open()).text(), /<option value="\(none\)">\(not given\)<\/option>[\s\S]*<option value="Not given">Not given<\/option>/, 'the menu tells the two apart');
  assert.deepEqual(await lines('?app=Not+given'), ['board@example.org in Not given | Read minutes: 1']);
  assert.match(await (await open(`?app=${encodeURIComponent(cut)}`)).text(), /<option value="A{39} " selected>[\s\S]*Read minutes: 2/);
  // One that has since been taken out is listed by its own name, and found by it. The others go by their titles only.
  await add(52, '18:00', staff, 'Claude', 'old_tool', 'X-9');
  assert.deepEqual(await lines('?q=old_tool+x-9'), ['board@example.org in Claude | old_tool: X-9']);
  assert.deepEqual(await lines('?q=get_minutes'), []);
  env.DB.exec("DELETE FROM agent_reads WHERE tool IN ('get_minutes', 'old_tool')");
  assert.equal((await lines('?tool=get_project')).length, 2);
  assert.deepEqual([(await lines('?days=1')).length, (await lines('?days=7')).length, (await lines('?days=30')).length, (await lines('?days=9999')).length], [3, 4, 5, 6]);
  assert.equal((await lines('?who=board%40example.org&app=Claude&tool=get_project&days=7&q=g-1')).length, 1);

  const narrowed = await (await open('?who=casey%40example.org&days=7')).text();
  assert.match(narrowed, /<details open><summary>Filter/);
  assert.match(narrowed, /<option value="casey@example\.org" selected>/);
  assert.match(narrowed, /<option value="7" selected>/);
  assert.match(narrowed, /1 line, latest first\. <a href="\/desk\/board\/agents\/reads">Show everything<\/a>/);
  const gone = await (await open('?who=%22%3E%3Cscript%3E')).text();
  assert.match(gone, /Nothing matches\. <a[^>]*>Show everything/);
  assert.match(gone, /<option value="&quot;&gt;&lt;script&gt;" selected>/, 'the menu still says what was asked for');

  // More than a page of them. Turning the page keeps what was asked for.
  for (let i = 0; i < 60; i++) await add(20, `10:${String(i).padStart(2, '0')}`, 'casey@example.org', 'ChatGPT', 'get_project', `B-${i}`);
  const first = await (await open('?q=b-&who=casey%40example.org')).text();
  assert.equal(readsOn(first).length, 50);
  assert.match(first, /1 to 50 of 60 lines/);
  assert.doesNotMatch(first, />Newer</);
  const older = /<a class="btn outline" href="([^"]+)">Older</.exec(first)![1].replaceAll('&amp;', '&');
  const second = await (await handle(new Request(`https://hoa.example.org${older}`), env, pack, undefined, { who: staff, canAct: true })).text();
  assert.match(second, /51 to 60 of 60 lines/);
  assert.equal(new Set([...readsOn(first), ...readsOn(second)]).size, 60, 'every line is on one page or the other');
  assert.doesNotMatch(second, />Older</);
  for (const [page, says] of [['2', '51 to 66 of 66'], ['99', '51 to 66 of 66'], ['1e999', '51 to 66 of 66'], ['-4', '1 to 50 of 66'], ['x', '1 to 50 of 66']]) {
    const shown = await (await open(`?page=${page}`)).text();
    assert.ok(shown.includes(`>${says} lines`), `page ${page}`);
    assert.equal(readsOn(shown).length, says.startsWith('1 ') ? 50 : 16, page);
  }

  // The page about agents has only the latest few, and the way to the rest.
  const { page } = await agentsAs(env, staff);
  assert.equal(readsOn(page).length, 5);
  assert.match(page, /The latest 5 of 66 lines from the last 90 days/);
  assert.match(page, /href="\/desk\/board\/agents\/reads">Search the whole list</);

  assert.equal((await open('', { ...env, AGENT_HOST: undefined })).status, 404);
  assert.equal((await handle(new Request('https://hoa.example.org/desk/board/agents/reads', { headers: { 'cf-access-jwt-assertion': await token('desk', { email: 'manager@example.org' }) } }), env, pack)).status, 403, "someone who can't open the board room can't see it");
  env.DB.exec('DELETE FROM agent_reads');
  const none = await (await open()).text();
  assert.match(none, /No agent has read anything yet/);
  assert.doesNotMatch(none, /class="reads-find"/);
});

/** The page as someone sees it, and the part of it about connecting. */
async function agentsAs(env: Env, email: string): Promise<{ page: string; connect: string }> {
  const page = await (await handle(new Request('https://hoa.example.org/desk/board/agents', { headers: { 'cf-access-jwt-assertion': await token('desk', { email }) } }), env, pack)).text();
  return { page, connect: /<section class="card" id="connect"[\s\S]*?<\/section>/.exec(page)![0] };
}

test('the page says whether your own AI has connected, as soon as it has', async () => {
  const env = setup();
  const before = (await agentsAs(env, staff)).connect;
  assert.match(before, /Not connected yet<\/span> No AI has signed in here as <strong>board@example\.org<\/strong>/);
  // One press opens Claude's own form with both boxes filled in.
  const link = new URL(/<a class="btn" href="([^"]+)"/.exec(before)![1].replaceAll('&amp;', '&'));
  assert.equal(link.origin + link.pathname, 'https://claude.ai/customize/connectors');
  assert.deepEqual(Object.fromEntries(link.searchParams), { modal: 'add-custom-connector', connectorName: 'Maple Commons board room', connectorUrl: 'https://agents.example.org/mcp' });

  // The app opens the connection. Nothing has been asked yet.
  for (const method of ['server/discover', 'tools/list']) {
    env.DB.exec('DELETE FROM agent_reads');
    assert.equal((await send(env, modern(method, {}, 'Claude'), { headers: modernHeaders(method) })).status, 200);
    const { page, connect } = await agentsAs(env, staff);
    assert.match(connect, /<span class="badge">Connected<\/span> Your AI was last here [A-Z][a-z]{2} \d+, \d+:\d\d [AP]M, in an app that calls itself Claude\./, method);
    assert.match(connect, /<details><summary>Connect again, or connect another app/);
    assert.match(page, /<span class="meta">in Claude<\/span><\/p><ul [^>]*><li><span class="meta">\d+:\d\d [AP]M<\/span><span>Connected<\/span><\/li><\/ul>/);
  }
  assert.match((await agentsAs(env, 'casey@example.org')).connect, /Not connected yet/, "someone else's agent doesn't count");
  assert.equal((await send(env, modern('server/discover'), { headers: modernHeaders('server/discover'), as: await token('agents', { email: 'manager@example.org' }) })).status, 403);
  assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM agent_reads').first<{ n: number }>())!.n, 1, "a sign-in that's turned away isn't a visit");

  // Its sign-in may have run out by now.
  env.DB.exec(`UPDATE agent_reads SET day = '${day(-15)}', last_at = '${day(-15)}T18:00:00Z'`);
  assert.match((await agentsAs(env, staff)).connect, /Not seen lately<\/span> Your AI was last here[^<]*The sign-in runs out every so often/);
});

test('an agent still connects when that can\'t be noted', async () => {
  const env = setup();
  env.DB.exec('DROP TABLE agent_reads');
  assert.equal((await send(env, modern('server/discover'), { headers: modernHeaders('server/discover') })).status, 200);
});

test('whoever looks after accounts sees who has connected, and nobody else does', async () => {
  const env = setup();
  const account = (email: string, role: string) => env.DB.prepare("INSERT INTO staff_accounts (email, role, added_at, added_by) VALUES (?, ?, '2026-12-01T00:00:00Z', ?)").bind(email, role, staff).run();
  await account('priya@example.org', 'board');
  await account('ellis@example.org', 'review');
  await send(env, modern('server/discover'), { headers: modernHeaders('server/discover'), as: await token('agents', { email: 'priya@example.org' }) });
  const list = (page: string) => /<h2 id="h-who">[\s\S]*?<\/section>/.exec(page)?.[0];
  const seen = list((await agentsAs(env, staff)).page)!;
  assert.match(seen, /1 of the 3 people who can open the board room has had an AI here/);
  assert.deepEqual([...seen.matchAll(/<tr><td>([^<]*)<\/td><td>(Last here|<span class="badge waiting">Not yet)/g)].map((m) => [m[1], m[2].startsWith('Last')]), [[staff, false], ['casey@example.org', false], ['priya@example.org', true]]);
  assert.doesNotMatch(seen, /ellis|manager/, "a role that doesn't open the board room can't connect one");
  assert.equal(list((await agentsAs(env, 'priya@example.org')).page), undefined);
});

test('the front page offers to connect until someone has, or puts the card away', async () => {
  const env = setup();
  await env.DB.prepare("INSERT INTO staff_accounts (email, role, added_at, added_by) VALUES ('jamie@example.org', 'manager', '2026-12-01T00:00:00Z', ?)").bind(staff).run();
  env.DB.exec(`INSERT INTO staff_roles (id, name, access) VALUES ('test', 'Test', '{"board":"look"}'); INSERT INTO staff_accounts (email, role, added_at, added_by) VALUES ('robin@example.org', 'test', '2026-12-01T00:00:00Z', '${staff}')`);
  const visit = async (path: string, email = staff, init: RequestInit = {}, on: Env = env) => handle(new Request(`https://hoa.example.org${path}`, { ...init, headers: { 'cf-access-jwt-assertion': await token('desk', { email }), origin: 'https://hoa.example.org', ...(init.headers as Record<string, string>) } }), on, pack);
  const offers = async (...args: Parameters<typeof visit>) => /<h2 id="h-connect">/.test(await (await visit(...args)).text());
  assert.ok(await offers('/desk'));
  assert.equal(await offers('/desk', 'jamie@example.org'), false, 'their role leaves out the board room');
  assert.equal(await offers('/desk', staff, {}, { ...env, AGENT_HOST: undefined }), false);

  const away = await visit('/desk/board/agents/hide', staff, { method: 'POST' });
  assert.equal(away.status, 303);
  assert.equal(away.headers.get('location'), '/desk');
  const kept = away.headers.get('set-cookie')!;
  assert.match(kept, /^__Host-agents=hide; Path=\/; Max-Age=31536000; HttpOnly; Secure/);
  assert.equal(await offers('/desk', staff, { headers: { cookie: `__Host-look=dark; ${kept.split(';')[0]}` } }), false);
  assert.ok(await offers('/desk', 'casey@example.org'));

  // It's only their own browser, so a role that looks and can't change puts it away too, and still changes nothing.
  assert.match(await (await visit('/desk', 'robin@example.org')).text(), /<form method="post" action="\/desk\/board\/agents\/hide">/);
  assert.equal((await visit('/desk/board/agents/hide', 'robin@example.org', { method: 'POST' })).headers.get('set-cookie'), kept);
  assert.equal((await visit('/desk/board/agents', 'robin@example.org', { method: 'POST', body: new URLSearchParams({ part: 'money', action: 'on' }) })).status, 403);
  assert.equal((await visit('/desk/board/agents/hide', 'jamie@example.org', { method: 'POST' })).status, 403, 'closed to a role without the board room');

  await send(env, modern('server/discover'), { headers: modernHeaders('server/discover'), as: await token('agents', { email: 'casey@example.org' }) });
  assert.equal(await offers('/desk', 'casey@example.org'), false, 'connected');
  // A visit older than the list keeps doesn't count, whether or not something has dropped it yet.
  env.DB.exec("UPDATE agent_reads SET day = '2020-01-01', last_at = '2020-01-01T00:00:00Z'");
  assert.ok(await offers('/desk', 'casey@example.org'));
  assert.ok(await offers('/desk'));
});

test("if a read can't be noted, nothing is read", async () => {
  const env = await filled();
  env.DB.exec('DROP TABLE agent_reads');
  const res = await send(env, modern('tools/call', { name: 'list_projects' }), { headers: modernHeaders('tools/call', 'list_projects') });
  assert.equal(res.status, 500);
  const body = (await res.json()) as any;
  assert.equal(body.id, 7);
  assert.equal(body.error.code, -32603);
  assert.doesNotMatch(JSON.stringify(body), /agent_reads|G-1/);
});

test('emails and phone numbers come out of notes, and addresses on the web stay', () => {
  assert.equal(withoutContacts('Call 555-0142 or write pat.reed@example.org.'), 'Call [contact removed] or write [contact removed].');
  for (const number of ['303-555-0142', '(303) 555-0142', '(303)555-0142', '303.555.0142', '3035550142', '303 555 0142', '(303) 555 0142', '303-555 0142', '303\u2011555\u20110142', '303 \u2013 555 \u2013 0142', '+1 303 555 0142', '1-303-555-0142']) {
    assert.equal(withoutContacts(`Call ${number}, or not.`), 'Call [contact removed], or not.', number);
  }
  assert.equal(withoutContacts('See https://forms.example.org/f?from=pat@example.org&id=3035550142'), 'See https://forms.example.org/f?from=[contact removed]&id=3035550142');
  assert.equal(withoutContacts('$1,303,555,0142 for 120 homes, 2026-12-24 to 2027-01-15, lots 101 102 103'), '$1,303,555,0142 for 120 homes, 2026-12-24 to 2027-01-15, lots 101 102 103');
  assert.equal(withoutContacts('Bids: https://files.example.org/d/555-0142 due 2027-02-01, $4,500'), 'Bids: https://files.example.org/d/555-0142 due 2027-02-01, $4,500');
});
