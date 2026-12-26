// Brings a pack's fonts from Google Fonts into the pack, so the site serves them itself and
// Google never hears who visits (docs/pack-format.md, "Fonts").
//
//   PACK_DIR=../my-settings/pack npm run fonts
//   PACK_DIR=../my-settings/pack npm run fonts -- "https://fonts.googleapis.com/css2?family=Lato:wght@400;700&display=swap"
//
// Without an address it uses theme.fonts.googleFontsCss. It writes the files to the pack's fonts
// folder and lists them in theme.json. Put each font's license in that folder yourself: its page
// on Google Fonts says which one it is.

import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import type { Pack } from '../src/types.ts';
import { fontFileProblem, fontProblems, fromGoogle } from '../src/fonts.ts';
import { download } from './download.ts';

/** Google answers an unknown browser with bigger, older files, so this asks as a current one. */
const BROWSER = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

/** theme.json with its fonts changed, a line for each file, and the rest of the text as someone laid it out. */
function withFonts(text: string, fonts: Pack['theme']['fonts']): string {
  const { files = [], ...stacks } = fonts;
  const lines = [...Object.entries(stacks).map(([key, value]) => `    ${JSON.stringify(key)}: ${JSON.stringify(value)}`), `    "files": [\n${files.map((f) => `      ${JSON.stringify(f, null, 1).replace(/\n\s*/g, ' ')}`).join(',\n')}\n    ]`];
  // No font's name has a brace in it, so the block ends where its braces do.
  const changed = text.replace(/"fonts"\s*:\s*\{(?:[^{}]|\{[^{}]*\})*\}/, () => `"fonts": {\n${lines.join(',\n')}\n  }`);
  const wanted = { ...JSON.parse(text), fonts: { ...stacks, files } };
  return isDeepStrictEqual(JSON.parse(changed), wanted) ? changed : `${JSON.stringify(wanted, null, 2)}\n`;
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const packDir = resolve(process.env.PACK_DIR || join(root, 'packs', 'demo'));
const themeFile = join(packDir, 'theme.json');
const themeText = readFileSync(themeFile, 'utf8');
const theme = JSON.parse(themeText) as Pack['theme'];
const address = process.argv[2] ?? theme.fonts.googleFontsCss;
if (!address?.startsWith('https://fonts.googleapis.com/')) {
  console.error('Give the address of a Google Fonts stylesheet. It starts with https://fonts.googleapis.com/ and is on the font\'s page, under "Get embed code".');
  process.exit(1);
}

// The files listed now are taken away below, so a list with a path that leads out of the pack stops here.
const before = theme.fonts.files ?? [];
const wrong = before.length ? fontProblems(before) : [];
if (wrong.length) throw new Error(`Fix the fonts in theme.json first:\n${wrong.join('\n')}`);

const res = await fetch(address, { headers: { 'user-agent': BROWSER }, signal: AbortSignal.timeout(60_000) });
if (!res.ok) throw new Error(`Google Fonts answered ${res.status} for ${address}`);
const found = fromGoogle(await res.text());
const files = found.map(({ from: _, ...file }) => file);
const problems = fontProblems(files);
if (problems.length) throw new Error(`Google's stylesheet isn't one this can read:\n${problems.join('\n')}`);

const fonts = await Promise.all(
  found.map(async ({ file, from }) => {
    const bytes = await download(from);
    const problem = bytes ? fontFileProblem(bytes) : 'is missing';
    if (!bytes || problem) throw new Error(`${from} ${problem}. Nothing in the pack has changed`);
    return { file, bytes };
  }),
);

mkdirSync(join(packDir, 'fonts'), { recursive: true });
// Only the ones the last run listed: a file someone put there by hand stays.
for (const { file } of before) if (existsSync(join(packDir, file))) rmSync(join(packDir, file));
for (const { file, bytes } of fonts) writeFileSync(join(packDir, file), bytes);
const { googleFontsCss: _, ...rest } = theme.fonts;
writeFileSync(themeFile, withFonts(themeText, { ...rest, files }));

console.log(`Put ${files.length} font files (${Math.round(fonts.reduce((sum, f) => sum + f.bytes.length, 0) / 1000)} KB) in ${join(packDir, 'fonts')} and listed them in theme.json.`);
if (!readdirSync(join(packDir, 'fonts')).some((f) => /license|ofl/i.test(f))) console.log('Now add each font\'s license to that folder. Most fonts there use the SIL Open Font License, which has to come along with the files.');
