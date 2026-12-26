import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { handle } from '../src/index.ts';
import { fontCss, fontProblems, fromGoogle, isWoff2 } from '../src/fonts.ts';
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
  assert.match(await (await get('/', google)).text(), /<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com\/css2\?family=Lato&amp;display=swap">/);
  assert.deepEqual(validatePack(google), []);
  delete google.theme.fonts.googleFontsCss;
  assert.doesNotMatch(await (await get('/', google)).text(), /<link rel="stylesheet"/);

  const both = structuredClone(built);
  both.theme.fonts.googleFontsCss = 'https://fonts.googleapis.com/css2?family=Lato';
  assert.match(validatePack(both).join('\n'), /has both files and googleFontsCss/);
});

test('a font that could break the stylesheet is refused', () => {
  const good: FontFile = { family: 'Sansita', weight: '700', file: 'fonts/sansita.woff2', range: 'U+0000-00FF, U+4??' };
  assert.deepEqual(fontProblems([good, { ...good, weight: '400 700', style: 'italic', range: undefined }]), []);
  const wrong: Array<[Partial<Record<keyof FontFile, unknown>>, RegExp]> = [
    [{ family: 'A"; } body { display: none' }, /needs a family/],
    [{ family: undefined }, /needs a family/],
    [{ file: 'fonts/../../secret.woff2' }, /needs a file/],
    [{ file: 'art/sansita.woff2' }, /needs a file/],
    [{ file: 'fonts/sansita.ttf' }, /needs a file/],
    [{ file: 'fonts/a).woff2' }, /needs a file/],
    [{ weight: 'bold' }, /needs a weight/],
    [{ weight: 700 }, /needs a weight/],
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
  // A file from anywhere else is left alone.
  assert.deepEqual(fromGoogle(rule('latin', 'normal', '400', 'a').replace('fonts.gstatic.com', 'fonts.example.org')), []);
});
