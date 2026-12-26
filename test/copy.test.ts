// The Copy button beside a field: which pages have one, that they may run its script and no others may,
// and what the script does when it's pressed (copy/main.js).
// The board calendar's links are in board.test.ts, because the demo has none.

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { Pack } from '../src/types.ts';
import { setup, visitor } from './helpers/demo.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;

test('a page with a Copy button may run its script, and names what the button copies', async () => {
  const js = pack.copy!.js;
  assert.match(js, /^copy-[0-9a-f]{10}\.js$/);
  assert.ok(existsSync(new URL(`../src/generated/public/copy/${js}`, import.meta.url)), 'the script is built');

  const v = visitor(setup({}).env);
  const look = async (path: string) => {
    const { body, headers } = await v.go(path);
    const buttons = [...body.matchAll(/<div class="copyable"><(input|textarea) id="([\w-]+)"[^>]* readonly[\s\S]*?<button [^>]*data-copy="([\w-]+)" style="display:none">([\s\S]*?)<\/button><span class="sr" role="status"><\/span><\/div>/g)];
    assert.ok(buttons.every((b) => b[2] === b[3]), `${path}: the button is for the field beside it`);
    return { names: buttons.map((b) => b[4].replace(/<[^>]+>/g, '').replace(/&#39;/g, "'")), script: body.includes(`<script type="module" src="/copy/${js}"></script>`), csp: headers.get('content-security-policy')! };
  };
  await v.go('/demo/desk');
  const year = /href="(\/desk\/board\/records\/\d{4})"/.exec((await v.go('/desk/board/records')).body)![1];
  for (const [path, name] of [['/calendar', "Copy the calendar's address"], ['/desk/board/reports/questions', 'Copy the questions'], [year, 'Copy the notice']]) {
    const page = await look(path);
    assert.deepEqual([page.names, page.script], [[name], true], path);
    assert.match(page.csp, /script-src 'self';/, path);
  }
  for (const path of ['/', '/faq', '/desk/board/calendar']) {
    const page = await look(path);
    assert.deepEqual([page.names, page.script], [[], false], path);
    assert.match(page.csp, /script-src 'none'/, path);
  }
});

test('the button copies the field and says so, or picks the words when it may not', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const field = { value: 'https://hoa.example.org/calendar.ics', picked: false, focus() {}, setSelectionRange(from: number, to: number) { this.picked = from === 0 && to === this.value.length; } };
  const [word, status] = [{ textContent: 'Copy' }, { textContent: '' }];
  let press = async (): Promise<void> => {};
  const button = { dataset: { copy: 'address' }, firstChild: word, nextElementSibling: status, style: { display: 'none' }, addEventListener: (_: string, run: () => Promise<void>) => { press = run; } };
  let [copied, allowed, older] = ['', true, true];
  const page = {
    document: { querySelectorAll: () => [button], getElementById: (id: string) => (id === 'address' ? field : null), execCommand: () => older },
    navigator: { clipboard: { writeText: async (text: string) => { if (!allowed) throw new Error('not allowed'); copied = text; } } },
  };
  for (const [name, value] of Object.entries(page)) {
    const before = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => { if (before) Object.defineProperty(globalThis, name, before); else Reflect.deleteProperty(globalThis, name); });
  }
  await import('../copy/main.js');
  assert.equal(button.style.display, '', 'the button shows once the script is there');

  await press();
  assert.deepEqual([copied, word.textContent, status.textContent, field.picked], [field.value, 'Copied', 'Copied', false]);
  t.mock.timers.tick(2000);
  await press();
  t.mock.timers.tick(2000);
  assert.equal(word.textContent, 'Copied', 'a second press starts the wait again');
  t.mock.timers.tick(1000);
  assert.deepEqual([word.textContent, status.textContent], ['Copy', '']);

  allowed = false;
  await press();
  assert.deepEqual([word.textContent, field.picked], ['Copied', true], 'an older way');
  older = false;
  await press();
  assert.deepEqual([word.textContent, status.textContent], ['Selected', 'Selected'], 'left picked for the person to copy');
});
