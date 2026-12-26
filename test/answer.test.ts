// The script that shows the helper's answer on the Ask page (answer/main.js): when it starts by itself,
// what it says while it waits, and where the answer goes. The pages it runs on are in ask.test.ts.

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test, type TestContext } from 'node:test';
import type { Pack } from '../src/types.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;

interface Page {
  how?: 'now' | 'press';
  /** What the site answers: the part of the page to show, or a card that says why there is none. */
  reply?: () => Promise<{ html?: string; card?: [heading: string, line: string]; ok?: boolean }>;
  /** Whether the card is still in view when the answer comes. */
  inView?: boolean;
  /** The answer the browser kept for someone who comes back. */
  kept?: string;
  /** On a site that checks for a person: what the check gives, and when. */
  token?: () => string;
  /** Whether the check's own script got in. */
  turnstile?: boolean;
}

let copies = 0;
/** Runs the script on a made-up page, with a clock the test moves. */
async function open(t: TestContext, { how = 'now', reply = async () => ({ html: '<p>Up to five feet.</p>' }), inView = true, kept, token, turnstile = false }: Page = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const [title, line, said] = [{
    firstChild: { data: 'Ask Acorn' }, dots: false, added: 0,
    get textContent() { return this.firstChild.data; },
    insertAdjacentHTML() { this.dots = true; this.added += 1; },
    querySelector() { return this.dots ? { remove: () => { this.dots = false; } } : null; },
  }, { textContent: '' }, { textContent: '' }];
  const button = { textContent: 'Ask Acorn', style: { display: '' } };
  let submit = (_: { preventDefault: () => void }): void => {};
  const form = {
    action: 'https://hoa.example.org/ask', isConnected: true, addEventListener: (_: string, run: typeof submit) => { submit = run; },
    querySelector: (what: string) => (what === 'button' ? button : what === '.cf-turnstile' ? (token ? {} : null) : { value: token!() }),
  };
  const card = { dataset: { answer: how, helper: 'Acorn' }, querySelector: (what: string) => (what === 'h2' ? title : what === '.sub' ? line : form), getBoundingClientRect: () => ({ bottom: inView ? 200 : -40 }) };
  const found = { innerHTML: '', focused: false, querySelector: () => card, focus() { this.focused = true; }, scrollIntoView() {} };
  const added: Array<{ textContent: string; gone: boolean; press: () => void; remove: () => void; addEventListener: (_: string, run: () => void) => void }> = [];
  const state = { kept: undefined as string | undefined, sent: 0, resets: 0 };
  const history = { state: kept ? { answer: kept } : null, replaceState: (s: { answer: string }) => { state.kept = s.answer; } };
  const page: Record<string, unknown> = {
    document: {
      getElementById: (id: string) => (id === 'found' ? found : said),
      createElement: () => { const b = { textContent: '', gone: false, press: () => {}, remove() { this.gone = true; }, addEventListener(_: string, run: () => void) { this.press = run; } }; added.push(b); return b; },
      body: { append() {} },
    },
    window: turnstile ? { turnstile: { reset: () => { state.resets += 1; } } } : {},
    history,
    FormData: class { *[Symbol.iterator]() { yield ['q', 'How tall can a fence be?']; } },
    IntersectionObserver: class { observe() {} disconnect() {} },
    DOMParser: class {
      parseFromString(text: string) {
        const { html, card: why } = JSON.parse(text) as { html?: string; card?: [string, string] };
        const part = { innerHTML: html, querySelector: () => (why ? { querySelector: (what: string) => ({ textContent: what === 'h2' ? why[0] : why[1] }) } : null) };
        return { getElementById: () => (html || why ? part : null) };
      }
    },
    fetch: async (url: string, init: { method: string; body: URLSearchParams }) => {
      state.sent += 1;
      assert.deepEqual([url, init.method, init.body.get('q')], [form.action, 'POST', 'How tall can a fence be?']);
      const answer = await reply();
      return { ok: answer.ok ?? true, text: async () => JSON.stringify(answer) };
    },
  };
  for (const [name, value] of Object.entries(page)) {
    const before = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
    t.after(() => { if (before) Object.defineProperty(globalThis, name, before); else Reflect.deleteProperty(globalThis, name); });
  }
  await import(`../answer/main.js?copy=${(copies += 1)}`);
  const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
  /** Lets some time pass, a fifth of a second at a time. */
  const pass = async (ms: number) => { for (let at = 0; at < ms; at += 200) { t.mock.timers.tick(200); await settle(); } };
  const press = async () => { let stopped = false; submit({ preventDefault: () => { stopped = true; } }); assert.ok(stopped, 'the page stays'); await settle(); };
  await settle();
  return { title, line, said, button, found, added, state, settle, pass, press };
}

test('the script is built, and its name changes with it', () => {
  assert.match(pack.answer!.js, /^answer-[0-9a-f]{10}\.js$/);
  assert.ok(existsSync(new URL(`../src/generated/public/answer/${pack.answer!.js}`, import.meta.url)));
});

test('a question asked on this site is sent once, and its answer takes the place of the card', async (t) => {
  let done = (_: { html: string }): void => {};
  const p = await open(t, { reply: () => new Promise((r) => { done = r; }) });
  assert.deepEqual([p.state.sent, p.title.textContent, p.title.dots, p.button.style.display], [1, 'Acorn is reading', true, 'none']);
  assert.match(p.said.textContent, /^Acorn is reading\. The answer will show up here/, 'said aloud too');
  await p.press();
  assert.equal(p.state.sent, 1, 'a second press while it reads does nothing');
  await p.pass(10_000);
  assert.equal(p.title.textContent, 'Acorn is still reading');
  assert.deepEqual([p.title.dots, p.title.added], [true, 1], "new words don't start the dots moving again");
  done({ html: '<p>Up to five feet.</p>' });
  await p.settle();
  assert.deepEqual([p.found.innerHTML, p.state.kept, p.said.textContent], ['<p>Up to five feet.</p>', '<p>Up to five feet.</p>', 'Acorn has an answer.']);
  assert.deepEqual([p.added.length, p.found.focused], [0, false], 'nobody is moved');
});

test('a link from somewhere else waits for the button', async (t) => {
  const p = await open(t, { how: 'press' });
  assert.deepEqual([p.state.sent, p.title.textContent], [0, 'Ask Acorn']);
  await p.press();
  assert.deepEqual([p.state.sent, p.found.innerHTML], [1, '<p>Up to five feet.</p>']);
});

test('someone who comes back sees the answer they had, and nothing is asked', async (t) => {
  const p = await open(t, { kept: '<p>Kept.</p>' });
  assert.deepEqual([p.state.sent, p.found.innerHTML], [0, '<p>Kept.</p>']);
});

test('someone who has read on past the card gets a button, and the page stays still', async (t) => {
  const p = await open(t, { inView: false });
  assert.deepEqual([p.found.innerHTML, p.added.length, p.added[0].textContent, p.said.textContent], ['', 1, 'See what Acorn says', 'Acorn has an answer.']);
  p.added[0].press();
  assert.deepEqual([p.found.innerHTML, p.added[0].gone, p.found.focused], ['<p>Up to five feet.</p>', true, true]);
});

test('when there is no answer the card says why, and a button tries again', async (t) => {
  let tries = 0;
  const p = await open(t, {
    reply: async () => {
      tries += 1;
      if (tries === 1) return { card: ["Acorn can't answer right now", 'Wait a moment.'] };
      if (tries === 2) throw new Error('offline');
      if (tries === 3) return {};
      if (tries === 4) return { html: '<p>Only what the search finds.</p>', ok: false };
      return { html: '<p>There it is.</p>' };
    },
  });
  assert.deepEqual([p.title.textContent, p.line.textContent, p.button.textContent, p.button.style.display], ["Acorn can't answer right now", 'Wait a moment.', 'Try again', '']);
  assert.equal(p.title.dots, false);
  for (const why of ['no connection', 'a page that is something else', 'a helper that was just turned off']) {
    await p.press();
    assert.deepEqual([p.title.textContent, p.button.style.display, p.found.innerHTML], ["Acorn can't answer right now", '', ''], why);
    assert.match(p.line.textContent, /Search still works/, why);
  }
  await p.press();
  assert.equal(p.found.innerHTML, '<p>There it is.</p>');
});

test('on a site that checks for a person, it waits for the check', async (t) => {
  let token = '';
  const p = await open(t, { token: () => token, turnstile: true });
  assert.equal(p.state.sent, 0);
  await p.pass(5400);
  assert.deepEqual([p.state.sent, p.title.textContent], [0, 'One quick check']);
  token = 'a-person';
  await p.pass(400);
  assert.deepEqual([p.state.sent, p.found.innerHTML, p.state.resets], [1, '<p>Up to five feet.</p>', 1]);
});

test("a browser that keeps the check out isn't left waiting", async (t) => {
  const p = await open(t, { token: () => '' });
  await p.pass(10_400);
  assert.deepEqual([p.state.sent, p.title.textContent, p.button.style.display], [0, "Acorn can't answer right now", '']);
  assert.match(p.line.textContent, /The check that you're a person didn't finish/);
});
