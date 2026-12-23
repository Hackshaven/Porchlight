// The question that asks someone to mark a spot on a photo from above, and the close-up that
// request pages show afterward. The photo is flat: the 3D map has its own audience, and this
// works on any phone. viewer/spot.js does the marking; without it the question stays hidden.

import type { Pack } from './types.ts';
import type { FlatPhoto, MapArea } from './map.ts';
import { flatFile } from './art.ts';
import { escapeHtml as e } from './markdown.ts';
import { photoOf } from './map-notes.ts';

export const SPOT_STYLE = `
.spot [hidden],.spot details[open] .shut,.spot details:not([open]) .opened{display:none!important}
.spot summary{width:max-content;color:var(--brand)}
.spot-bar{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0}.spot-bar .btn{min-height:44px;padding:0 14px;font-size:15px}.spot-bar .square{width:48px;padding:0;font-size:22px}
.spot-bar .btn[aria-pressed=true]{background:var(--brand);color:var(--on-brand)}
.spot-window{position:relative;display:grid;margin-top:8px;height:min(66vh,520px);overflow:auto;border:1px solid var(--muted);border-radius:6px;background:var(--tint);touch-action:manipulation;cursor:crosshair}
.spot-window:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.spot-sheet{position:relative;margin:auto;overflow:hidden;user-select:none;-webkit-user-select:none}
.spot-sheet img,.spot-sheet>svg{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.spot-street{position:absolute;color:#fff;font:700 13px/1 var(--body);white-space:nowrap;pointer-events:none;text-shadow:0 0 3px #000,0 0 3px #000,0 0 6px #000}
.spot-pin{position:absolute;width:32px;height:42px;margin:-42px 0 0 -16px;pointer-events:none}
.spot-pin.under{transform:scaleY(-1);transform-origin:50% 100%}
.spot-pin svg{display:block;width:100%;height:100%}
@media (max-width:640px){.spot-street{font-size:11px}}
.spot-say{min-height:1.5em;margin:8px 0 0;font-weight:700}
`;

const PIN = '<svg viewBox="0 0 32 42" aria-hidden="true"><path d="M16 41C12 31 2 26 2 15a14 14 0 0 1 28 0c0 11-10 16-14 26z" fill="#C8462F" stroke="#fff" stroke-width="2.5"/><circle cx="16" cy="15" r="5" fill="#fff"/></svg>';

interface Sheet {
  area: MapArea;
  photo: FlatPhoto;
  src: string;
  wide: number;
  high: number;
}

const sheetOf = (pack: Pack, area: MapArea, photo: FlatPhoto): Sheet => ({
  area, photo, src: pack.art?.[flatFile(photo.file)]?.src || '', wide: photo.to[0] - photo.from[0], high: photo.to[1] - photo.from[1],
});

const num = (n: number) => String(Math.round(n * 100) / 100);

function sheetHtml(s: Sheet, shown: boolean): string {
  const { area, photo: { from, to }, wide, high } = s;
  const edge = area.outline.map(([x, y]) => `${num(x - from[0])} ${num(to[1] - y)}`).join('L');
  const streets = (area.streets || [])
    .filter((t) => t.x > from[0] && t.x < to[0] && t.y > from[1] && t.y < to[1])
    .map((t) => `<span class="spot-street" style="left:${num(((t.x - from[0]) / wide) * 100)}%;top:${num(((to[1] - t.y) / high) * 100)}%;transform:translate(-50%,-50%) rotate(${num(-t.turn)}deg)">${e(t.name)}</span>`)
    .join('');
  const facts = { id: area.id, name: area.name, origin: area.origin, toLocal: area.toLocal, from, to };
  return `<div class="spot-sheet" data-sheet="${e(JSON.stringify(facts))}" style="width:100%;aspect-ratio:${num(wide)}/${num(high)}"${shown ? '' : ' hidden'} aria-hidden="true"><img src="${e(s.src)}" alt="" loading="lazy" draggable="false"><svg viewBox="0 0 ${num(wide)} ${num(high)}" preserveAspectRatio="none"><path d="M0 0H${num(wide)}V${num(high)}H0ZM${edge}Z" fill="#101820" fill-opacity=".5" fill-rule="evenodd"/><path d="M${edge}Z" fill="none" stroke="#fff" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>${streets}</div>`;
}

/** The question itself. `value` is escaped; `legend` and `note` are safe HTML. */
export function spotField(pack: Pack, f: { name: string; value: string; cls: string; legend: string; note: string }): string {
  const flat = pack.map?.manifest.flat;
  const sheets = (pack.map?.manifest.areas || []).filter((a) => flat?.areas[a.id]).map((a) => sheetOf(pack, a, flat!.areas[a.id]));
  if (!sheets.length) return '';
  const areas = sheets.length > 1 ? `<div class="spot-bar" role="group" aria-label="Which photo">${sheets.map(({ area }, i) => `<button type="button" class="btn outline" data-area="${e(area.id)}" aria-pressed="${!i}">${e(area.name)}</button>`).join('')}</div>` : '';
  return `<fieldset class="field spot noprint${f.cls}" hidden><legend>${f.legend}</legend>${f.note}<input type="hidden" name="${f.name}" value="${f.value}" autocomplete="off">
<details${f.value ? ' open' : ''}><summary class="btn outline"><span class="shut">Open the photo</span><span class="opened">Close the photo</span></summary>
${areas}<div class="spot-window" tabindex="0" role="application" aria-label="Photo from above. Press an arrow key to put a pin in the middle, then move it with the arrow keys.">${sheets.map((s, i) => sheetHtml(s, !i)).join('')}<div class="spot-pin" hidden>${PIN}</div></div>
<p class="spot-say" role="status"></p>
<div class="spot-bar"><button type="button" class="btn outline" data-do="here">Use my location</button><button type="button" class="btn outline square" data-do="in" aria-label="Zoom in">+</button><button type="button" class="btn outline square" data-do="out" aria-label="Zoom out">&minus;</button><button type="button" class="btn outline" data-do="remove" hidden>Remove the pin</button></div>
<p style="margin:0"><small>The bright part is ${e(pack.community.shortName)}. Your location is used only to place the pin, and only when you press the button.${flat!.credit ? ` ${e(flat!.credit)}` : ''}</small></p>
</details></fieldset>`;
}

export const spotScript = (pack: Pack): string => (pack.map?.viewer.spot ? `<script type="module" src="/map/viewer/${e(pack.map.viewer.spot)}"></script>` : '');

/** How much of the photo a close-up shows, in meters. */
const CLOSE: [number, number] = [44, 28];

/** A close-up of the spot someone marked, given as "lon,lat". Empty when it's no longer on a photo. */
export function spotPicture(pack: Pack, pick = ''): string {
  const [lon, lat] = pick.split(',').map(Number);
  const at = photoOf(pack.map, lon, lat);
  const s = at && sheetOf(pack, at.area, at.photo);
  if (!at || !s!.src) return '';
  const { photo: { from, to }, src, wide, high } = s!;
  const [w, h] = [Math.min(CLOSE[0], wide), Math.min(CLOSE[1], high)];
  // The window's top left corner on the photo, kept inside it.
  const [x, y] = [at.spot[0] - from[0], to[1] - at.spot[1]];
  const left = Math.min(wide - w, Math.max(0, x - w / 2));
  const top = Math.min(high - h, Math.max(0, y - h / 2));
  // Close to the top the pin hangs below its spot, where there is room for it.
  const under = y - top < h / 4 ? ';transform:scaleY(-1);transform-origin:50% 100%' : '';
  const credit = pack.map!.manifest.flat!.credit;
  return `<dd style="margin-top:8px"><div style="position:relative;overflow:hidden;max-width:440px;aspect-ratio:${num(w)}/${num(h)};border:1px solid var(--line);border-radius:6px"><img src="${e(src)}" alt="Photo from above with a pin at the spot" style="position:absolute;max-width:none;width:${num((wide / w) * 100)}%;height:${num((high / h) * 100)}%;left:${num((-left / w) * 100)}%;top:${num((-top / h) * 100)}%"><span style="position:absolute;width:32px;height:42px;margin:-42px 0 0 -16px;left:${num(((x - left) / w) * 100)}%;top:${num(((y - top) / h) * 100)}%${under}">${PIN}</span></div>${credit ? `<small>${e(credit)}</small>` : ''}</dd>`;
}
