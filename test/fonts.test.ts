import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { handle } from '../src/index.ts';
import { FONT_MAX_BYTES, fontCss, fontFileProblem, fontProblems, fromGoogle, isWoff2 } from '../src/fonts.ts';
import { validatePack } from '../src/validate.ts';
import type { FontFile, Pack } from '../src/types.ts';

const at = (path: string) => new URL(`../${path}`, import.meta.url);
const built = JSON.parse(readFileSync(at('src/generated/pack.json'), 'utf8')) as Pack;
const get = (path: string, pack?: Pack) => handle(new Request(`https://hoa.example.org${path}`), {}, pack);

test('a page takes its fonts from the site and asks nobody else for them', async () => {
  const res = await get('/');
  const page = await res.text();
  const [, href] = /<link rel="stylesheet" href="(\/fonts\/fonts-[0-9a-f]{10}\.css)">/.exec(page)!;
  assert.doesNotMatch(page, /fonts\.(googleapis|gstatic)\.com/);
  const policy = res.headers.get('content-security-policy')!;
  assert.match(policy, /font-src 'self';/);
  assert.doesNotMatch(policy, /google|gstatic/);

  const css = readFileSync(at(`src/generated/public${href}`), 'utf8');
  const files = [...css.matchAll(/url\(([^)]+)\)/g)].map((m) => m[1]);
  assert.equal(files.length, built.theme.fonts.files!.length);
  for (const file of files) assert.ok(isWoff2(readFileSync(at(`src/generated/public/fonts/${file}`))), file);
  assert.match(readFileSync(at('src/generated/public/_headers'), 'utf8'), /\n\/fonts\/\*\n {2}Cache-Control: public, max-age=31536000, immutable\n/);
  // Every family the pages ask for first is one of the pack's own.
  for (const stack of [built.theme.fonts.display, built.theme.fonts.body]) assert.ok(css.includes(`font-family:"${stack.split(',')[0].replace(/'/g, '')}"`), stack);
});

test('each font in the demo pack has its license beside it', () => {
  const dir = readdirSync(at('packs/demo/fonts'));
  for (const family of new Set(built.theme.fonts.files!.map((f) => f.family))) {
    const name = `OFL-${family.toLowerCase().replace(/ /g, '-')}.txt`;
    assert.ok(dir.includes(name), name);
    assert.match(readFileSync(at(`packs/demo/fonts/${name}`), 'utf8'), /SIL OPEN FONT LICENSE Version 1\.1/);
  }
  assert.deepEqual(dir.filter((f) => f.endsWith('.woff2')).sort(), built.theme.fonts.files!.map((f) => f.file.slice(6)).sort(), 'no file is left over');
});

test('a pack can still name a Google stylesheet, or no fonts at all', async () => {
  const google = structuredClone(built);
  delete google.fonts;
  delete google.theme.fonts.files;
  google.theme.fonts.googleFontsCss = 'https://fonts.googleapis.com/css2?family=Lato&display=swap';
  for (const path of ['/', '/calendar']) {
    const res = await get(path, google);
    assert.match(await res.text(), /<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com\/css2\?family=Lato&amp;display=swap">/, path);
    // The browser may load them, and a page that runs a script keeps the rest of its rules.
    const policy = res.headers.get('content-security-policy')!;
    assert.match(policy, /style-src 'self' 'unsafe-inline' https:\/\/fonts\.googleapis\.com; font-src 'self' https:\/\/fonts\.gstatic\.com;/, path);
    assert.match(policy, path === '/calendar' ? /script-src 'self';/ : /script-src 'none';/, path);
  }
  assert.deepEqual(validatePack(google), []);
  delete google.theme.fonts.googleFontsCss;
  assert.doesNotMatch(await (await get('/', google)).text(), /<link rel="stylesheet"/);

  const both = structuredClone(built);
  both.theme.fonts.googleFontsCss = 'https://fonts.googleapis.com/css2?family=Lato';
  assert.match(validatePack(both).join('\n'), /has both files and googleFontsCss/);
});

test('a font that could break the stylesheet is refused', () => {
  const good: FontFile = { family: 'Sansita', weight: '700', file: 'fonts/sansita.woff2', range: 'U+0000-00FF, U+4??' };
  assert.deepEqual(fontProblems([good, { ...good, weight: '400 700', style: 'italic', range: undefined }, { ...good, weight: '1 1000' }]), []);
  const wrong: Array<[Partial<Record<keyof FontFile, unknown>>, RegExp]> = [
    [{ family: 'A"; } body { display: none' }, /needs a family/],
    [{ family: undefined }, /needs a family/],
    [{ file: 'fonts/../../secret.woff2' }, /needs a file/],
    [{ file: 'art/sansita.woff2' }, /needs a file/],
    [{ file: 'fonts/sansita.ttf' }, /needs a file/],
    [{ file: 'fonts/a).woff2' }, /needs a file/],
    [{ weight: 'bold' }, /needs a weight/],
    [{ weight: 700 }, /needs a weight/],
    [{ weight: '0' }, /needs a weight/],
    [{ weight: '1001' }, /needs a weight/],
    [{ style: 'oblique' }, /must be "italic"/],
    [{ range: 'U+0;}' }, /must be the letters/],
  ];
  for (const [change, says] of wrong) assert.match(fontProblems([{ ...good, ...change }]).join('\n'), says, JSON.stringify(change));
  assert.match(fontProblems([null])[0], /needs a family/);
  for (const list of ['Sansita', [], {}]) assert.match(fontProblems(list)[0], /must be a list/);
});

test("Google's stylesheet becomes a list of files, with one that holds several weights listed once", () => {
  const rule = (part: string, style: string, weight: string, name: string) => `/* ${part} */
@font-face {
  font-family: 'Sample Sans';
  font-style: ${style};
  font-weight: ${weight};
  font-display: swap;
  src: url(https://fonts.gstatic.com/s/samplesans/v7/${name}.woff2) format('woff2');
  unicode-range: U+0000-00FF, U+0131;
}
`;
  const files = fromGoogle(rule('latin', 'italic', '400', 'a') + rule('latin-ext', 'normal', '400', 'b') + rule('latin', 'normal', '400', 'c') + rule('latin', 'normal', '700', 'c'));
  assert.deepEqual(
    files.map((f) => [f.file, f.weight, f.style, f.from.at(-7)]),
    [
      ['fonts/sample-sans-400-italic-latin.woff2', '400', 'italic', 'a'],
      ['fonts/sample-sans-400-latin-ext.woff2', '400', undefined, 'b'],
      ['fonts/sample-sans-400-latin.woff2', '400 700', undefined, 'c'],
    ],
  );
  assert.deepEqual(fontProblems(files), []);
  assert.equal(
    fontCss(files.slice(2), (file) => file.slice(6)),
    '@font-face{font-family:"Sample Sans";font-style:normal;font-weight:400 700;font-display:swap;src:url(sample-sans-400-latin.woff2) format("woff2");unicode-range:U+0000-00FF, U+0131}\n',
  );
  // Parts with no name, as in fonts with thousands of letters, still get a file each.
  assert.deepEqual(
    fromGoogle(rule('[0]', 'normal', '400', 'a') + rule('[1]', 'normal', '400', 'b') + rule('[2]', 'normal', '400', 'c')).map((f) => f.file),
    ['fonts/sample-sans-400.woff2', 'fonts/sample-sans-400-2.woff2', 'fonts/sample-sans-400-3.woff2'],
  );
  // Weights go in order as numbers: 1000 is after 400.
  assert.equal(fromGoogle(rule('latin', 'normal', '1000', 'a') + rule('latin', 'normal', '400', 'a'))[0].weight, '400 1000');
  // A file from anywhere else is left alone.
  assert.deepEqual(fromGoogle(rule('latin', 'normal', '400', 'a').replace('fonts.gstatic.com', 'fonts.example.org')), []);
  // Asked for with text=, a font's address has no ending. Other formats are left out.
  const some = rule('', 'normal', '400', 'a').replace(/https:[^)]+/, 'https://fonts.gstatic.com/l/font?kit=abc&skey=1&v=v1');
  assert.deepEqual(fromGoogle(some).map((f) => f.from), ['https://fonts.gstatic.com/l/font?kit=abc&skey=1&v=v1']);
  assert.deepEqual(fromGoogle(some.replace('woff2', 'truetype')), []);
});

test('a file the build would refuse is refused before it goes into the pack', () => {
  const font = (size: number) => Buffer.concat([Buffer.from('wOF2'), Buffer.alloc(size - 4)]);
  assert.equal(fontFileProblem(font(FONT_MAX_BYTES)), '');
  assert.match(fontFileProblem(font(FONT_MAX_BYTES + 1)), /is over 300 KB/);
  assert.match(fontFileProblem(Buffer.from('<html>')), /isn't a WOFF2 font/);
});

test('bringing fonts in never takes away a file outside the pack', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fonts-'));
  try {
    const pack = join(dir, 'pack');
    cpSync(at('packs/demo/theme.json'), join(pack, 'theme.json'));
    const theme = JSON.parse(readFileSync(join(pack, 'theme.json'), 'utf8')) as Pack['theme'];
    theme.fonts.files![0].file = '../other.json';
    const before = JSON.stringify(theme);
    writeFileSync(join(pack, 'theme.json'), before);
    writeFileSync(join(dir, 'other.json'), '{}');
    // It stops at the list, before it asks Google for anything.
    const run = spawnSync(process.execPath, [fileURLToPath(at('scripts/fonts.ts')), 'https://fonts.googleapis.com/css2?family=Lato'], { env: { ...process.env, PACK_DIR: pack }, encoding: 'utf8' });
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /Fix the fonts in theme\.json first:\ntheme\.fonts\.files\[0\] needs a file/);
    assert.ok(existsSync(join(dir, 'other.json')));
    assert.equal(readFileSync(join(pack, 'theme.json'), 'utf8'), before);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
