// Fonts a community keeps in its own pack, so a visitor's browser asks nobody else for them.
// scripts/fonts.ts puts them there, and scripts/build-pack.ts copies them to the site's static files.

import type { FontFile } from './types.ts';

/** Fonts bigger than this are refused: every visitor downloads them. */
export const FONT_MAX_BYTES = 300_000;

/** A weight is a whole number from 1 to 1000. A font that holds every weight between two names both. */
const WEIGHT = /^(?:[1-9]\d{0,2}|1000)(?: (?:[1-9]\d{0,2}|1000))?$/;

const is = (value: unknown, like: RegExp) => typeof value === 'string' && like.test(value);

/** What's wrong with theme.fonts.files, one line each. */
export function fontProblems(files: unknown): string[] {
  if (!Array.isArray(files) || !files.length || files.length > 40) return ['theme.fonts.files must be a list of 1 to 40 fonts'];
  return files.flatMap((f: Partial<FontFile> | null, i) => {
    const name = `theme.fonts.files[${i}]`;
    // Each of these goes into the stylesheet as it is.
    return [
      is(f?.family, /^[A-Za-z0-9][A-Za-z0-9 -]{0,59}$/) ? '' : `${name} needs a family, such as "Lato"`,
      is(f?.file, /^(?!.*\.\.)fonts\/[A-Za-z0-9._-]+\.woff2$/) ? '' : `${name} needs a file in the pack's fonts folder that ends in .woff2`,
      is(f?.weight, WEIGHT) ? '' : `${name} needs a weight, such as "400", or "400 700" for a font that holds every weight between`,
      f?.style === undefined || f.style === 'italic' ? '' : `${name}.style must be "italic" or left out`,
      f?.range === undefined || is(f?.range, /^U\+[0-9A-F?]{1,6}(-[0-9A-F]{1,6})?(, ?U\+[0-9A-F?]{1,6}(-[0-9A-F]{1,6})?)*$/i) ? '' : `${name}.range must be the letters it holds, such as "U+0000-00FF, U+20AC"`,
    ].filter(Boolean);
  });
}

/** Whether these bytes are a WOFF2 font, by their first four. */
export const isWoff2 = (bytes: Uint8Array): boolean => String.fromCharCode(...bytes.subarray(0, 4)) === 'wOF2';

/** Why the site can't use this file as a font, or ''. */
export const fontFileProblem = (bytes: Uint8Array): string =>
  !isWoff2(bytes) ? "isn't a WOFF2 font" : bytes.length > FONT_MAX_BYTES ? `is over ${FONT_MAX_BYTES / 1000} KB; use one with fewer letters in it` : '';

/** The stylesheet that names each font. `nameOf` gives a file's name beside the stylesheet. */
export const fontCss = (files: FontFile[], nameOf: (file: string) => string): string =>
  files
    .map((f) => `@font-face{font-family:"${f.family}";font-style:${f.style ?? 'normal'};font-weight:${f.weight};font-display:swap;src:url(${nameOf(f.file)}) format("woff2")${f.range ? `;unicode-range:${f.range}` : ''}}\n`)
    .join('');

/** Google's stylesheet, as the entries for theme.fonts.files and where each file is now. */
export function fromGoogle(css: string): Array<FontFile & { from: string }> {
  const found = new Map<string, FontFile & { from: string }>();
  for (const [, part, rule] of css.matchAll(/(?:\/\*\s*([\w-]+)\s*\*\/\s*)?@font-face\s*\{([^}]*)\}/g)) {
    const said = (key: string) => new RegExp(`(?:^|[;\\s])${key}:\\s*([^;]+)`).exec(rule)?.[1].trim() ?? '';
    // By its format, not its ending: a stylesheet asked for with text= has addresses with no .woff2 in them.
    const from = /url\((https:\/\/fonts\.gstatic\.com\/[^)\s]+)\)\s*format\(['"]woff2['"]\)/.exec(rule)?.[1];
    if (!from) continue;
    const family = said('font-family').replace(/^['"]|['"]$/g, '');
    const [low, high = low] = said('font-weight').split(' ');
    const same = found.get(from);
    if (same) {
      // One file for several weights: it holds all of them.
      const weights = [...same.weight.split(' '), low, high].map(Number);
      same.weight = `${Math.min(...weights)} ${Math.max(...weights)}`;
      continue;
    }
    const italic = said('font-style') === 'italic';
    const range = said('unicode-range');
    const name = [family.toLowerCase().replace(/[^a-z0-9]+/g, '-'), low, italic ? 'italic' : '', part ?? ''].filter(Boolean).join('-');
    // Some fonts come in parts with no name of their own, and each part is a file of its own.
    const taken = new Set([...found.values()].map((f) => f.file));
    let file = `fonts/${name}.woff2`;
    for (let n = 2; taken.has(file); n++) file = `fonts/${name}-${n}.woff2`;
    found.set(from, { family, weight: low === high ? low : `${low} ${high}`, ...(italic ? { style: 'italic' as const } : {}), file, ...(range ? { range } : {}), from });
  }
  return [...found.values()];
}
