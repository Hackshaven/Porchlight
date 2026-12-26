import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { handle, type Env } from '../src/index.ts';
import { addDecision, addItem, setArchived, updateItem } from '../src/board.ts';
import { addMinutes, approveMinutes, getMinutes, saveMinutes } from '../src/minutes.ts';
import { addPacket, savePacket } from '../src/packets.ts';
import { addItem as addToInbox } from '../src/intake.ts';
import { AGENT_TOOLS, LEFT_OUT } from '../src/agent-tools.ts';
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
  assert.deepEqual(list.tools.map((t: any) => t.name), AGENT_TOOLS.map((t) => t.name));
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
  for (const [, name] of all.matchAll(/`((?:get|list|read|search|board)_[a-z_]+)`/g)) assert.ok(tools.includes(name), name);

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
  assert.equal(result.tools.length, AGENT_TOOLS.length);
  assert.equal(result.resultType, undefined);
  const called = (await (await send(env, { jsonrpc: '2.0', id: 'b', method: 'tools/call', params: { name: 'board_overview' } }, { headers })).json()) as any;
  assert.equal(JSON.parse(called.result.content[0].text).community, pack.community.name);
  assert.equal((await env.DB.prepare('SELECT client FROM agent_reads').first<{ client: string }>())!.client, 'old-app');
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

test('nothing private comes back from any tool', async () => {
  const env = await filled();
  const ids = (await env.DB.prepare('SELECT id FROM board_minutes').all<{ id: number }>()).results.map((r) => r.id);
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
  ];
  assert.deepEqual([...new Set(calls.map(([name]) => name))].sort(), AGENT_TOOLS.map((t) => t.name).sort(), 'a new tool needs a line here');
  const all = (await Promise.all(calls.map(([name, args]) => call(env, name, args)))).map((r) => r.text).join('\n');
  for (const word of ['INBOX', 'FILED', 'TRANSCRIPT', 'FEEDBACK', 'QUESTIONTEXT', 'CONTRACT', 'ACCOUNTCODE', 'ACCOUNTBANK', 'ACCOUNTNOTE', 'FUNDN', 'WORKN', 'COVERN', 'DISCLOSURE', 'RECORDSW', 'RECORDSNOTE', 'REQUEST', 'DRAFTMINUTES', 'DRAFTSUMMARY', 'ARCHIVED', 'FIRSTWORDS', 'SECRETADVICE', 'pat@', 'bids@', ' 555-0142 ', '555-0142 by phone', staff]) {
    assert.ok(!all.includes(word), `${word} came back`);
  }
  assert.ok(all.includes(LEFT_OUT));
  assert.match(all, /\[contact removed\]/);
  assert.match(all, /CHECKEDMINUTES[\s\S]*APPROVEDMINUTES|APPROVEDMINUTES[\s\S]*CHECKEDMINUTES/, 'the open ones do');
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
    ['board_guide', { part: 'pool' }, /no part called that\. It has: start, drafting, look-it-up, meetings, projects\./],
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
  assert.match(page, /value="https:\/\/agents\.example\.org\/mcp"/);
  assert.match(page, /Read a project: G-1<\/td><td>2</);
  assert.match(page, /Read a document page: declaration page 2/);
  assert.match(page, /a skill called <strong>maple-commons-board-guide<\/strong>/);
  assert.doesNotMatch(page, /someone private|<script>alert|old@example/);
  assert.match(await (await open('/desk')).text(), /href="\/desk\/board\/agents"/);

  const off = { ...env, AGENT_HOST: undefined };
  assert.equal((await open('/desk/board/agents', off)).status, 404);
  assert.doesNotMatch(await (await open('/desk', off)).text(), /AI agents/);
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
