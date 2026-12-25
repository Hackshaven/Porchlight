// Pictures from the community pack: which files a pack uses, and how big each one is.
// scripts/build-pack.ts copies them to the site's static files; the pages only read Pack.art.

import type { MapManifest } from './map.ts';
import type { Pack } from './types.ts';

/** File types a pack picture may be. SVG is checked like logo.svg and served with a sandbox policy. */
export const ART_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
};

/** Pictures bigger than this are refused: they would slow the pages down on phones. */
export const ART_MAX_BYTES = 1_500_000;

/** A line of a custom page that is a block of its own: {{timeline}}, or a picture as ![alt](file "caption"). */
export const PAGE_BLOCK = /^(?:\{\{(timeline)\}\}|!\[([^\]\n]*)\]\(([^\s)]+)(?:[ \t]+"([^"\n]*)")?\))[ \t]*$/gm;

export interface PagePicture {
  file: string;
  alt: string;
  caption?: string;
}

/** The pictures a custom page's Markdown shows, in order. */
export function pagePictures(md: string): PagePicture[] {
  return [...md.matchAll(PAGE_BLOCK)].filter((m) => !m[1]).map((m) => ({ file: m[3], alt: m[2], ...(m[4] ? { caption: m[4] } : {}) }));
}

/** Every picture path a pack refers to, with where it is used (for error messages). */
export function artReferences(pack: Pick<Pack, 'theme' | 'community' | 'maintenance' | 'timeline' | 'pages'>): Array<{ file: string; where: string }> {
  const refs: Array<{ file: string; where: string }> = [];
  const add = (file: unknown, where: string) => {
    if (file !== undefined) refs.push({ file: String(file), where });
  };
  const art = pack.theme?.art || {};
  for (const key of ['logoLarge', 'homeBanner', 'pageBanner', 'footer', 'icon'] as const) add(art[key]?.file, `theme.art.${key}`);
  const layers = art.homeBanner?.weather;
  for (const key of ['land', 'snow', 'lights'] as const) add(layers?.[key], `theme.art.homeBanner.weather.${key}`);
  for (const x of Array.isArray(layers?.extras) ? layers.extras : []) add(x?.file, 'theme.art.homeBanner.weather.extras');
  for (const file of Object.values(pack.theme?.dark?.art || {})) add(file, 'theme.dark.art');
  add(pack.community?.assistant?.avatar, 'community.assistant.avatar');
  add(pack.timeline?.picture?.file, 'timeline.picture');
  add(pack.timeline?.panorama?.file, 'timeline.panorama');
  for (const v of pack.maintenance?.views || []) add(v?.file, `maintenance view "${v?.id}"`);
  for (const [slug, md] of Object.entries(pack.pages || {})) for (const pic of pagePictures(md)) add(pic.file, `page "${slug}"`);
  return refs;
}

/** The map's flat photos, which people see on a form, so they are public like the rest. `file` is from the pack folder. */
export const flatFile = (file: string) => `map/${file}`;
export function flatReferences(map: MapManifest | undefined): Array<{ file: string; where: string }> {
  return Object.entries(map?.flat?.areas || {}).map(([id, photo]) => ({ file: flatFile(String(photo?.file)), where: `flat photo "${id}"` }));
}

/** A path inside the pack folder: relative, no "..", one of the picture types. */
export function artPathProblem(file: string): string | null {
  if (!file || file.startsWith('/') || file.includes('\\') || file.split('/').includes('..')) return 'must be a path inside the pack folder, such as art/banner.png';
  const ext = extension(file);
  if (!ART_TYPES[ext]) return `must be a ${Object.keys(ART_TYPES).join(', ')} file`;
  return null;
}

export function extension(file: string): string {
  const m = /\.[a-z0-9]+$/i.exec(file);
  return m ? m[0].toLowerCase() : '';
}

/** Width and height in pixels from a picture's own header, or null when the file isn't what its name says. */
export function imageSize(bytes: Uint8Array, file: string): { width: number; height: number } | null {
  const ext = extension(file);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (ext === '.png') {
    const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    if (bytes.length < 24 || sig.some((b, i) => bytes[i] !== b)) return null;
    return { width: view.getUint32(16), height: view.getUint32(20) };
  }
  if (ext === '.jpg' || ext === '.jpeg') {
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) return null;
      const marker = bytes[i + 1];
      const length = view.getUint16(i + 2);
      // Start-of-frame markers (baseline, progressive and the rarer kinds) hold the size.
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { height: view.getUint16(i + 5), width: view.getUint16(i + 7) };
      }
      i += 2 + length;
    }
    return null;
  }
  if (ext === '.webp') {
    const text = (a: number, b: number) => String.fromCharCode(...bytes.subarray(a, b));
    if (bytes.length < 30 || text(0, 4) !== 'RIFF' || text(8, 12) !== 'WEBP') return null;
    const chunk = text(12, 16);
    if (chunk === 'VP8X') return { width: 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16)), height: 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16)) };
    if (chunk === 'VP8 ') return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff };
    if (chunk === 'VP8L') {
      const b = view.getUint32(21, true);
      return { width: 1 + (b & 0x3fff), height: 1 + ((b >> 14) & 0x3fff) };
    }
    return null;
  }
  if (ext === '.svg') {
    const head = new TextDecoder().decode(bytes.subarray(0, 4000));
    const tag = /<svg\b[^>]*>/i.exec(head)?.[0];
    if (!tag) return null;
    const box = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(tag);
    const w = /\swidth\s*=\s*["']([\d.]+)(px)?["']/i.exec(tag);
    const h = /\sheight\s*=\s*["']([\d.]+)(px)?["']/i.exec(tag);
    const width = Math.round(Number(w?.[1] ?? box?.[1]));
    const height = Math.round(Number(h?.[1] ?? box?.[2]));
    return width > 0 && height > 0 ? { width, height } : null;
  }
  return null;
}

/**
 * Headers for the static files (Workers static assets read this as `_headers`).
 * Pictures get hashed names, so browsers may keep them; SVG can't run script even when opened directly.
 */
export const ART_HEADERS = `/art/*
  Cache-Control: public, max-age=31536000, immutable
  X-Content-Type-Options: nosniff
  Content-Security-Policy: default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox
  Referrer-Policy: strict-origin-when-cross-origin
`;
