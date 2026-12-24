import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { problems, slugOf, start } from '../scripts/new-community.ts';
import { handle } from '../src/index.ts';
import type { Pack } from '../src/types.ts';
import { validatePack } from '../src/validate.ts';

const root = resolve(import.meta.dirname, '..');
const read = (...path: string[]) => readFileSync(join(...path), 'utf8');

function inTemp(run: (dir: string) => void | Promise<void>): () => Promise<void> {
  return async () => {
    const dir = mkdtempSync(join(tmpdir(), 'porchlight-'));
    try {
      await run(dir);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
}

/** The pack a folder holds, the way the build puts it together. */
const packIn = (dir: string): Pack => ({
  community: JSON.parse(read(dir, 'pack', 'community.json')),
  theme: JSON.parse(read(dir, 'pack', 'theme.json')),
  board: JSON.parse(read(dir, 'pack', 'board.json')),
  faq: read(dir, 'pack', 'faq.md'),
  pages: {},
});

/** wrangler.jsonc without its comments and trailing commas. */
const settingsIn = (dir: string) => JSON.parse(read(dir, 'wrangler.jsonc').replace(/^\s*\/\/.*$/gm, '').replace(/,(\s*[}\]])/g, '$1'));

const maple = { name: 'Maple Commons Owners Association', short: 'Maple Commons', place: 'Example City, Colorado' };

test('a community\'s name becomes a plain one for addresses', () => {
  assert.equal(slugOf('Maple Commons'), 'maple-commons');
  assert.equal(slugOf("  O'Leary’s Crossing #2 "), 'olearys-crossing-2');
  assert.equal(slugOf('Señorío del Río'), 'senorio-del-rio');
  assert.equal(slugOf('桜'), '');
  assert.ok(slugOf(`${'very '.repeat(20)}long`).length <= 40);
  assert.doesNotMatch(slugOf('a'.repeat(39) + ' b'), /-$/);
});

test('a new folder says what is wrong before it makes anything', inTemp((dir) => {
  const target = join(dir, 'settings');
  assert.deepEqual(problems(target, maple, ['us-co']), []);
  assert.deepEqual(problems(target, { ...maple, law: 'us-co', timeZone: 'America/Denver' }, ['us-co']), []);
  assert.equal(problems(target, {}, ['us-co']).length, 3);
  assert.match(problems(target, { ...maple, law: 'us-zz' }, ['us-co'])[0], /isn't in packs\/law \(us-co\)/);
  assert.match(problems(target, { ...maple, timeZone: 'Mountain' }, ['us-co'])[0], /isn't a time zone/);
  for (const name of ['my-settings', '..settings', 'packs/mine', '.']) assert.match(problems(join(root, name), maple, ['us-co'])[0], /inside this public repository/, name);
  assert.deepEqual(problems(join(root, '..', 'no-such-settings'), maple, ['us-co']), []);

  symlinkSync(root, join(dir, 'link'), 'dir');
  for (const name of ['link', 'link/my-settings', 'link/packs/mine/pack']) assert.match(problems(join(dir, name), maple, ['us-co'])[0], /inside this public repository/, name);

  mkdirSync(join(target, '.git'), { recursive: true });
  assert.deepEqual(problems(target, maple, ['us-co']), [], 'a new repository is a fine place');
  writeFileSync(join(target, 'notes.txt'), 'mine');
  assert.match(problems(target, maple, ['us-co'])[0], /already has something in it/);
}));

test('a new folder has a pack that works, with every name filled in', inTemp(async (dir) => {
  const awkward = { name: 'The "Oaks" at O\'Leary\\Pond $& Owners', short: 'The "Oaks"', place: 'Example City, Ohio' };
  start(dir, awkward, 'v9.9.9');
  const pack = packIn(dir);
  assert.deepEqual(validatePack(pack), []);
  assert.equal(pack.community.name, awkward.name);
  assert.equal(pack.community.shortName, awkward.short);
  assert.equal(pack.community.id, 'the-oaks');
  assert.equal(pack.community.lawPack, undefined);
  assert.equal(read(dir, 'porchlight.ref'), 'v9.9.9\n');
  assert.match(read(dir, 'deny-list.txt'), /^the-oaks$/m);
  for (const file of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
    if (statSync(join(dir, file)).isFile()) assert.doesNotMatch(read(dir, file), /Your Community|Your City, State|your-community/, file);
  }
  assert.ok(statSync(join(dir, 'scripts', 'preview.sh')).mode & 0o100, 'the preview can be run');

  const settings = settingsIn(dir);
  assert.equal(settings.name, 'the-oaks-app');
  assert.equal(settings.workers_dev, false);
  assert.equal(settings.routes, undefined, 'no address until the sign-in is in front of it');
  const ours = settingsIn(root);
  assert.deepEqual(settings.assets.run_worker_first, ours.assets.run_worker_first, 'the board\'s files stay behind the Worker');

  for (const path of ['/', '/faq', '/request']) {
    const res = await handle(new Request(`https://demo.example${path}`), {}, pack);
    assert.equal(res.status, 200, path);
  }
}));

test('a law pack and a time zone go in when they are given', inTemp((dir) => {
  start(dir, { ...maple, law: 'us-co', timeZone: 'America/Denver' }, 'main');
  const { community } = packIn(dir);
  assert.equal(community.lawPack, 'us-co');
  assert.equal(community.timeZone, 'America/Denver');
}));

test('the guides name commands and files that are here', () => {
  const { scripts } = JSON.parse(read(root, 'package.json')) as { scripts: Record<string, string> };
  const heading = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s/g, '-');
  const docs = ['README.md', 'CHANGELOG.md', 'SECURITY.md', ...readdirSync(join(root, 'docs')).filter((f) => f.endsWith('.md')).map((f) => join('docs', f))];
  const broken: string[] = [];
  for (const doc of docs) {
    const text = read(root, doc);
    for (const [, name] of text.matchAll(/npm run ([a-z:-]+)/g)) if (!scripts[name]) broken.push(`${doc}: npm run ${name}`);
    for (const [, to] of text.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '').matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^(https?:|mailto:|tel:|\/)/.test(to)) continue;
      const [file, anchor] = to.split('#');
      const path = file ? resolve(root, doc, '..', file) : join(root, doc);
      const found = existsSync(path) && (!anchor || !path.endsWith('.md') || [...read(path).matchAll(/^#+ (.+)$/gm)].some(([, h]) => heading(h) === anchor));
      if (!found) broken.push(`${doc} links to ${to}`);
    }
  }
  assert.deepEqual(broken, []);
});
