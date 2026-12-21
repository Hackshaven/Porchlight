// The "Who fixes this?" house drawing: one SVG whose parts are plain links, so it
// works with scripts blocked. Each link opens the same page with that part chosen.
//
// The drawing is the same for every community. A pack ties its maintenance parts to
// places on it (Part.spot) and may color it per home type (Maintenance.look).

import { SPOTS, type HouseLook, type Pack, type Part, type Spot } from './types.ts';
import { escapeHtml as e } from './markdown.ts';

const DEFAULT_LOOK: Required<HouseLook> = {
  body: '#8f8a7e',
  trim: '#ecebe4',
  door: '#5d6b74',
  garage: '#ecebe4',
  fence: '#a08766',
};

// Where the marker sits for each spot, in drawing units (700 x 540).
const PIN: Record<Spot, [number, number]> = {
  roof: [250, 120],
  siding: [250, 262],
  trim: [100, 191],
  windows: [150, 265],
  'front-door': [246, 384],
  'garage-door': [564, 366],
  'porch-light': [310, 352],
  gutters: [451, 300],
  fence: [116, 457],
  yard: [138, 414],
  'heat-pump': [30, 411],
  'common-areas': [350, 514],
};

/** Which part, if any, each spot on the drawing opens. Trim falls back to siding when a pack has no trim part. */
export function spotMap(parts: Part[]): Map<Spot, Part> {
  const map = new Map<Spot, Part>();
  for (const p of parts) {
    const spot = p.spot ?? ((SPOTS as readonly string[]).includes(p.id) ? (p.id as Spot) : undefined);
    if (spot && !map.has(spot)) map.set(spot, p);
  }
  const siding = map.get('siding');
  if (!map.has('trim') && siding) map.set('trim', siding);
  return map;
}

export function houseDrawing(pack: Pack, typeId: string, chosen: Part | undefined): string {
  const parts = pack.maintenance?.parts || [];
  const spots = spotMap(parts);
  const look = { ...DEFAULT_LOOK, ...(pack.maintenance?.look?.[typeId] || {}) };
  const glass = '#cad4d2';

  // A spot's shapes, wrapped in a link when a part is tied to it.
  const spot = (name: Spot, shapes: string): string => {
    const part = spots.get(name);
    if (!part) return `<g class="still">${shapes}</g>`;
    const on = chosen && part.id === chosen.id;
    return `<a href="/explorer?type=${e(typeId)}&amp;part=${e(part.id)}" tabindex="-1"${on ? ' class="on"' : ''}><title>${e(part.label)}</title>${shapes}</a>`;
  };

  const win = (x: number, y: number, w: number, h: number, mullion: boolean) =>
    `<rect class="shape" x="${x}" y="${y}" width="${w}" height="${h}" fill="${look.trim}"/>` +
    `<rect x="${x + 7}" y="${y + 7}" width="${w - 14}" height="${h - 14}" fill="${glass}"/>` +
    (mullion ? `<rect x="${x + w / 2 - 2}" y="${y + 7}" width="4" height="${h - 14}" fill="${look.trim}"/>` : '');

  const commonPart = spots.get('common-areas');
  const pinSpot = chosen ? [...spots.entries()].find(([s, p]) => p.id === chosen.id && s !== 'trim')?.[0] : undefined;
  const pin = pinSpot ? `<circle class="pin" cx="${PIN[pinSpot][0]}" cy="${PIN[pinSpot][1]}" r="12"/>` : '';

  return `<svg class="house" viewBox="0 0 700 540" aria-hidden="true" focusable="false">
<rect width="700" height="540" fill="#eef1ea"/>
<rect y="440" width="700" height="48" fill="#e9e1d0"/>
${spot('roof', `<polygon class="shape" points="40,188 250,30 460,188" fill="#34332f"/><polygon class="shape" points="448,224 448,194 674,170 674,224" fill="#34332f"/>`)}
${spot('siding', `<rect class="shape" x="60" y="190" width="380" height="250" fill="${look.body}"/><rect class="shape" x="464" y="222" width="200" height="218" fill="${look.body}"/>`)}
${spot('trim', `<rect class="shape" x="40" y="184" width="420" height="14" fill="${look.trim}"/><rect x="60" y="198" width="12" height="242" fill="${look.trim}"/><rect x="428" y="198" width="12" height="242" fill="${look.trim}"/>`)}
${spot('windows', win(110, 220, 80, 90, true) + win(310, 220, 80, 90, true) + win(110, 322, 80, 60, false))}
${spot('front-door', `<rect class="shape" x="210" y="318" width="72" height="122" fill="${look.door}"/><rect x="222" y="332" width="48" height="40" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="2"/><rect x="222" y="382" width="48" height="44" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="2"/><circle cx="268" cy="384" r="4" fill="#d4aa55"/>`)}
${spot('porch-light', `<rect x="284" y="326" width="52" height="52" fill="transparent"/><rect class="shape" x="303" y="338" width="14" height="26" rx="3" fill="#22221f" stroke="#f3e6c4" stroke-width="2"/>`)}
${spot('gutters', `<rect class="shape" x="450" y="216" width="220" height="9" fill="#8a9094"/><rect x="436" y="190" width="30" height="250" fill="transparent"/><rect class="shape" x="446" y="190" width="10" height="250" fill="#8a9094"/>`)}
${spot('garage-door', `<rect class="shape" x="494" y="292" width="140" height="148" fill="${look.garage}"/><path d="M494 328h140M494 366h140M494 404h140" stroke="#000" stroke-opacity=".15" stroke-width="2"/>`)}
${spot('heat-pump', `<rect class="shape" x="6" y="388" width="48" height="46" fill="#d6d8d4" stroke="#5c6366" stroke-width="2"/><circle cx="30" cy="411" r="12" fill="none" stroke="#5c6366" stroke-width="3"/>`)}
${spot('yard', `<rect x="74" y="392" width="128" height="44" fill="transparent"/><path class="shape" d="M74 436v-19a23 19 0 0 1 46 0v19zM114 436v-15a25 15 0 0 1 50 0v15zM158 436v-20a22 20 0 0 1 44 0v20z" fill="#5f7a55"/>`)}
${spot('fence', `<rect x="18" y="430" width="196" height="54" fill="transparent"/><rect class="shape" x="18" y="442" width="196" height="7" fill="${look.fence}"/><rect x="18" y="462" width="196" height="7" fill="${look.fence}"/><rect x="22" y="430" width="10" height="54" fill="${look.fence}"/><rect x="110" y="430" width="10" height="54" fill="${look.fence}"/><rect x="200" y="430" width="10" height="54" fill="${look.fence}"/>`)}
${spot('common-areas', `<rect class="shape" y="488" width="700" height="52" fill="#6f8a63"/>${commonPart ? `<text x="684" y="520" text-anchor="end" fill="#fff" font-weight="700" font-size="17">${e(commonPart.label)}</text>` : ''}`)}
${pin}
</svg>`;
}
