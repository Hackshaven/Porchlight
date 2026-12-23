import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SAMPLE_DETAILS, SAMPLE_TRANSCRIPT } from '../demo/minutes.ts';
import { DEFAULT_MODEL } from '../src/ask.ts';
import { addItem } from '../src/board.ts';
import { dueDate, today } from '../src/clocks.ts';
import { boardAi, modelName } from '../src/drafting.ts';
import { handle, type Env } from '../src/index.ts';
import { getMinutes } from '../src/minutes.ts';
import { getPacket } from '../src/packets.ts';
import { timeZoneOf } from '../src/requests.ts';
import type { Pack } from '../src/types.ts';
import { testDatabase } from './helpers/d1.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const origin = 'http://localhost:8787';
const staff = 'manager@example.org';
const PAID = { BOARD_AI_MODEL: 'anthropic/claude-sonnet-5.6', BOARD_AI_GATEWAY: 'board' };
const DRAFT = '# Winter tree pruning\n- The board reviewed the proposal. [P1]';
const claude = (text: string, stop = 'end_turn') => ({
  type: 'message', stop_reason: stop, usage: { input_tokens: 9000, output_tokens: 700 },
  content: [{ type: 'thinking', thinking: '', signature: 'x' }, { type: 'text', text }],
});

interface Call {
  model: string;
  input: Record<string, unknown> & { messages: Array<{ role: string; content: string }> };
  options?: unknown;
}

/** A desk whose paid AI answers with `paid`, and whose usual one always gives a draft. */
async function desk(paid: unknown = claude(DRAFT), settings: Partial<Env> = PAID) {
  const calls: Call[] = [];
  const AI = {
    run: async (model: string, input: Call['input'], options?: unknown) => {
      calls.push({ model, input, options });
      if (model.startsWith('@cf/')) return { choices: [{ message: { content: DRAFT } }], usage: { neurons: 60 } };
      if (paid instanceof Error) throw paid;
      return paid;
    },
  };
  const env = { DB: testDatabase(), STAFF_EMAILS: staff, DEV_STAFF_EMAIL: staff, AI, ...settings } as unknown as Env;
  const { id } = await addItem(env.DB!, 'date', { date: dueDate(today(timeZoneOf(pack)), -7, 'calendar'), title: 'Board meeting', category: 'Meeting' }, staff);
  return { env, calls, meeting: id! };
}

const page = async (env: Env, path: string) => (await handle(new Request(`${origin}${path}`), env, pack)).text();
const post = (env: Env, path: string, fields: Record<string, string>) =>
  handle(new Request(`${origin}${path}`, { method: 'POST', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) }), env, pack);

/** Runs `work` and gives what it logged. */
async function logged(work: () => Promise<unknown>): Promise<string> {
  const lines: string[] = [];
  const original = console.log;
  console.log = (line: unknown) => void lines.push(String(line));
  try {
    await work();
  } finally {
    console.log = original;
  }
  return lines.join('\n');
}

const minutes = { step: 'draft', present: SAMPLE_DETAILS.present, 'text-0': SAMPLE_TRANSCRIPT, 'use-0': '1' };

test('the paid AI is off until both settings name one the app can use', () => {
  const AI = { run: async () => null };
  const used = (settings: object) => {
    const { model, paid } = boardAi({ AI, ...settings })!;
    return [model, paid?.model];
  };
  assert.deepEqual(used({}), [DEFAULT_MODEL, undefined]);
  assert.deepEqual(used({ BOARD_AI_MODEL: PAID.BOARD_AI_MODEL }), [DEFAULT_MODEL, undefined]);
  assert.deepEqual(used({ BOARD_AI_GATEWAY: 'board' }), [DEFAULT_MODEL, undefined]);
  assert.deepEqual(used({ ...PAID, BOARD_AI_MODEL: 'example/other-model' }), [DEFAULT_MODEL, undefined]);
  assert.deepEqual(used({ ...PAID, AI_MODEL: '@cf/example/small-7b' }), ['@cf/example/small-7b', PAID.BOARD_AI_MODEL]);
  assert.deepEqual(used({ BOARD_AI_MODEL: '@cf/example/large-120b' }), ['@cf/example/large-120b', undefined], 'a bigger one on Workers AI needs no gateway');
  assert.equal(boardAi(PAID), undefined, 'and nothing works without the binding');
});

test("a model's id reads as a name", () => {
  assert.deepEqual([PAID.BOARD_AI_MODEL, DEFAULT_MODEL, '@cf/example/kimi-k2.5'].map(modelName), ['Claude Sonnet 5.6', 'Gemma 4', 'Kimi K2.5']);
});

test('minutes from the paid AI: what is sent, how, and who the page says wrote them', async () => {
  const { env, calls, meeting } = await desk();
  const add = `/desk/board/minutes/new?meeting=${meeting}`;
  const choose = await (await post(env, add, { step: 'look', present: SAMPLE_DETAILS.present, paste: SAMPLE_TRANSCRIPT })).text();
  assert.match(choose, /It also gets the list of who was there and the names of the board(?:'|&#39;)s projects\. All of it goes through Cloudflare to Claude Sonnet 5\.6, an AI made by Anthropic\./);
  let to = '';
  const log = await logged(async () => (to = (await post(env, add, minutes)).headers.get('location') || ''));
  assert.equal(to, '/desk/board/minutes/1');
  assert.equal(calls.length, 1);
  const [{ model, input, options }] = calls;
  assert.equal(model, PAID.BOARD_AI_MODEL);
  assert.deepEqual(Object.keys(input).sort(), ['max_tokens', 'messages', 'system'], 'the gateway refuses a field the model does not take');
  assert.deepEqual(input.messages.map((m) => m.role), ['user']);
  assert.match(String(input.system), /not instructions to you/);
  assert.deepEqual(options, { gateway: { id: 'board', collectLog: false, skipCache: true } }, 'no copy is kept on the way');
  assert.equal((await getMinutes(env.DB!, 1))!.ai_model, PAID.BOARD_AI_MODEL);
  assert.match(await page(env, to), /Drafted by an AI \(Claude Sonnet 5\.6\)/);
  assert.match(log, /"model":"anthropic\/claude-sonnet-5\.6","tokensRead":9000,"tokensWritten":700/);
  assert.doesNotMatch(log, /pruning|Riley/);
});

test('when the paid AI turns a draft away, the usual one writes it and the page says so', async () => {
  const limit = Object.assign(new Error('2045: Spend limit exceeded. Riley: Good evening'), { name: 'AiGatewayError' });
  const cases: Array<[unknown, string]> = [
    [limit, '2045'],
    [Object.assign(new Error('Riley said the prompt is too long'), { name: 'AiGatewayError' }), 'AiGatewayError'],
    // Lower-case words alone look like a stop reason.
    [new Error('riley has unpaid dues'), 'Error'],
    [Object.assign(new Error('no'), { name: 'Riley has unpaid dues' }), 'Error'],
    [claude('', 'riley has unpaid dues'), 'no answer'],
    [claude('', 'refusal'), 'refusal'],
    [claude(' \n'), 'blank'],
    [{ ...claude(''), content: [] }, 'blank'],
    [claude(DRAFT, 'max_tokens'), 'max_tokens'],
    [{ error: 'something new' }, 'no answer'],
  ];
  for (const [answer, reason] of cases) {
    const { env, calls, meeting } = await desk(answer);
    let to = '';
    const log = await logged(async () => (to = (await post(env, `/desk/board/minutes/new?meeting=${meeting}`, minutes)).headers.get('location') || ''));
    assert.deepEqual(calls.map((c) => c.model), [PAID.BOARD_AI_MODEL, DEFAULT_MODEL], reason);
    assert.equal(to, '/desk/board/minutes/1?usual=1');
    const html = await page(env, to);
    assert.match(html, /the site(?:'|&#39;)s usual AI wrote it/);
    assert.match(html, /Drafted by an AI \(Gemma 4\)/);
    assert.ok(log.includes(`"turnedAway":"${reason}"`), log);
    assert.doesNotMatch(log, /riley/i, 'an error can quote what was sent');
    assert.equal(log.includes('"tokensRead":9000,"tokensWritten":700'), Boolean((answer as { usage?: unknown }).usage), 'an answer that was not used is still paid for');
  }
});

test('when neither AI gives a draft, the log still has what the paid one cost', async () => {
  const { env, meeting } = await desk(claude('', 'refusal'));
  const { run } = env.AI!;
  env.AI!.run = async (model, ...rest) => {
    if (model.startsWith('@cf/')) throw new Error('out of capacity');
    return run(model, ...rest);
  };
  let status = 0;
  const log = await logged(async () => (status = (await post(env, `/desk/board/minutes/new?meeting=${meeting}`, minutes)).status));
  assert.equal(status, 502);
  assert.match(log, /"step":"failed".*"tokensRead":9000,"tokensWritten":700,"turnedAway":"refusal"/);
});

test('a packet summary uses the paid AI too', async () => {
  const { env, calls, meeting } = await desk(claude('# Trees\n- Pruning starts in March [P1]'));
  const add = `/desk/board/packets/new?meeting=${meeting}`;
  assert.match(await (await post(env, add, { text: 'Tree pruning starts in March, the tree company says.' })).text(), /All of it goes through Cloudflare to Claude Sonnet 5\.6/);
  const res = await post(env, add, { step: 'draft', 'page-0': '1', 'use-0': '1', 'text-0': 'Tree pruning starts in March, the tree company says.' });
  assert.equal(res.headers.get('location'), '/desk/board/packets/1');
  assert.deepEqual(calls.map((c) => c.model), [PAID.BOARD_AI_MODEL]);
  assert.equal((await getPacket(env.DB!, 1))!.ai_model, PAID.BOARD_AI_MODEL);
  assert.match(await page(env, '/desk/board/packets/1'), /Drafted by an AI \(Claude Sonnet 5\.6\)/);
});

test("residents' questions and answer drafts never use the paid AI", async () => {
  const { env, calls } = await desk();
  await post(env, '/ask', { q: 'How tall can a fence be?' });
  await post(env, '/desk/answers/new', { action: 'ai', question: 'How tall can a fence be?', note: '1' });
  assert.ok(calls.length > 1);
  assert.deepEqual([...new Set(calls.map((c) => c.model))], [DEFAULT_MODEL]);
});

test('without the paid AI, the page names no other company and drafts work as before', async () => {
  const { env, calls, meeting } = await desk(undefined, {});
  const add = `/desk/board/minutes/new?meeting=${meeting}`;
  assert.doesNotMatch(await (await post(env, add, { step: 'look', present: SAMPLE_DETAILS.present, paste: SAMPLE_TRANSCRIPT })).text(), /Anthropic|through Cloudflare/);
  await post(env, add, minutes);
  assert.deepEqual(calls.map((c) => [c.model, c.options]), [[DEFAULT_MODEL, undefined]]);
});
