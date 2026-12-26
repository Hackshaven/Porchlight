// The 3D map page and the plain list beside it, inside the site's own header and footer. The
// map page is the only page on the site that runs a script (viewer/, bundled by the pack
// build). The list says the same things in words, for anyone who can't use a 3D picture or
// would rather read.

import { escapeHtml as e } from './markdown.ts';
import { icon } from './icons.ts';
import { divider, layout } from './render.ts';
import { directions, homeKey } from '../viewer/places.js';
import { insideFor, layersFor, plannedFor, trustFor, type BuiltMap, type MapAudience, type MapItem, type MapLayer, type MapSpot } from './map.ts';
import type { NewsSpot } from './news-map.ts';
import { isPlaced, nearWords, PIN_KINDS, type MapNotes } from './map-notes.ts';
import { STATUSES, timeZoneOf } from './requests.ts';
import { countyPages } from './property.ts';
import type { Pack, PropertyPack } from './types.ts';

/** /map for residents and visitors, /desk/map for staff. The page's files sit under the same path. */
export type MapBase = '/map' | '/desk/map';

/** Breadcrumbs: the staff map sits under the desk. */
const above = (base: MapBase): Array<[string, string]> => (base === '/desk/map' ? [['/desk', 'Staff desk']] : []);

/** Only the staff map has this: whether the person may add to it, and for the list, what is there. */
export interface StaffMap {
  canAct: boolean;
  notes?: MapNotes;
}

export function mapPage(pack: Pack, map: BuiltMap, level: MapAudience, base: MapBase, staff?: StaffMap): string {
  const m = map.manifest;
  const planned = plannedFor(map, level);
  const trust = trustFor(map, level);
  const listed = layersFor(map, level).some((l) => l.places);
  const places = listed || m.areas.some((a) => a.places?.length);
  const tool = (name: string, label: string, inner: string, only = '') => `<button type="button" data-do="${name}"${only && ` class="${only}"`} aria-label="${label}" title="${label}">${inner}</button>`;
  const body = `<link rel="stylesheet" href="/map/viewer/${e(map.viewer.css)}">
<main id="content" class="mapmain">
<section class="map" id="map" data-base="${base}"${staff ? ` data-added="${staff.canAct ? 'edit' : 'view'}"` : ''} aria-label="3D map">
<div id="areas" class="seg" role="group" aria-label="Choose an area"></div>
<div class="mapview">
<div id="stage">
<canvas id="view" tabindex="0" role="application" aria-label="3D model of the neighborhood. Arrow keys move it, Shift with them turns and tilts it, plus and minus zoom. The plain list has the same information in words."></canvas>
<div id="marks"></div>
<p id="load" role="status">Loading the map…<noscript> It needs JavaScript. <a href="${base}/list">The plain list</a> has the same information.</noscript></p>
<p id="hint" aria-hidden="true" hidden>Click the map first, then scroll to zoom</p>
<p id="where" role="status"></p>
<p id="tip"><span class="touch">Drag to move, pinch to zoom, twist to turn. Two fingers up or down tilt it. Double-tap a spot to go there.</span><span class="mouse">Drag to move, scroll to zoom, right-drag to turn and tilt. Double-click to go to a spot.</span></p>
</div>
<div id="finder"><label class="sr" for="find">Find a home${places ? ' or place' : ''}</label>
<select id="find"><option value="">Find a home${places ? ' or place' : ''}</option></select>
<button type="button" id="measure" class="over" aria-pressed="false" title="Measure a distance or an area">Measure</button></div>
<div id="stand" class="panel" role="group" aria-labelledby="stand-what" hidden>
<p id="stand-what" role="status">Tap or click the spot where you want to stand.</p>
<button type="button" class="btn" id="stand-here">Start in the middle</button>
<button type="button" class="btn outline" id="stand-stop">Cancel</button>
</div>
<div id="measuring" class="panel" role="group" aria-label="Measure" hidden>
<div class="top"><div class="seg" role="group" aria-label="What to measure"><button type="button" data-measure="line" aria-pressed="true">Distance</button><button type="button" data-measure="area" aria-pressed="false">Area</button></div>
<button type="button" class="close" id="measure-stop" aria-label="Stop measuring">${icon('close', 22)}</button></div>
<p id="measured" role="status"></p>
<p id="fill" hidden><label for="deep">Mulch or&nbsp;rock</label><select id="deep">${[1, 2, 3, 4, 6].map((n) => `<option value="${n}"${n === 3 ? ' selected' : ''}>${n} in deep</option>`).join('')}</select><output id="yards" for="deep"></output></p>
<p class="acts"><button type="button" class="btn" id="measure-here">Use the middle</button><button type="button" class="btn outline" id="measure-undo">Undo</button><button type="button" class="btn outline" id="measure-clear">Start over</button></p>
<p class="meta">An estimate from the map, not a survey.</p>
<p class="sr">With the map selected, the arrow keys move it under the mark in the middle, Enter measures to that spot and Backspace takes the last one away.</p>
</div>
${staff?.canAct ? `<div id="placing" class="panel" role="group" aria-labelledby="placing-what" hidden>
<p id="placing-what" role="status"></p>
<button type="button" class="btn" id="placing-here">Use the middle of the picture</button>
<button type="button" class="btn outline" id="placing-stop">Cancel</button>
<p class="sr">With the map selected, the arrow keys move it under the mark in the middle and Enter picks that spot.</p>
</div>` : ''}
<div id="tools" role="group" aria-label="Move the map">
${tool('in', 'Zoom in', icon('plus', 22), 'over')}
${tool('out', 'Zoom out', icon('minus', 22), 'over')}
${tool('ahead', 'Walk ahead', icon('up', 22), 'foot')}
${tool('back', 'Walk back', icon('down', 22), 'foot')}
${tool('left', 'Turn left', icon('turnLeft', 22))}
${tool('right', 'Turn right', icon('turnRight', 22))}
${tool('top', 'Look from above', 'Above', 'over')}
${tool('home', 'Reset: show the whole area again', 'Reset', 'over')}
${tool('walk', 'Walk around at ground level', 'Walk', 'over')}
${tool('leave', 'Back to the map from above', 'Back to the map', 'foot')}
<button type="button" id="full" aria-pressed="false" title="Fill the screen">${icon('expand', 22)}<span>Full screen</span></button>
</div>
<section id="card" class="panel detail" aria-live="polite" aria-labelledby="card-title" hidden>
<button type="button" id="card-close" aria-label="Close details">${icon('close', 22)}</button>
<p class="label" id="card-kind"></p>
<h2 id="card-title" tabindex="-1"></h2>
<div id="card-body"></div>
</section>
</div>
<div class="side panel">
${staff ? `${staff.canAct ? '<button type="button" class="btn" id="add-pin">Add a pin</button>' : ''}<p class="meta" id="added-note" role="status"></p>` : ''}
<h2 class="label">Layers</h2>
<div id="layers"></div>
${staff ? `<details class="group"><summary>Your own layer</summary>
<label for="file">Open a layer file</label>
<input id="file" type="file" accept=".geojson,.json">
<p class="meta" id="file-note" role="status">Opens a GeoJSON file, the format most mapping tools export. It stays in this window and is sent nowhere.</p>
</details>` : ''}
</div>
</section>
<div class="wrap">
<p class="mapcap">${m.lead ? `${e(m.lead)} ` : ''}${m.credits ? e(m.credits) : ''}</p>
${trust.length || planned.length ? `${divider(pack)}
<div class="below">
${trust.length ? `<section class="callout" aria-labelledby="h-trust"><h2 id="h-trust">How accurate is it?</h2><details><summary>How each part was made</summary><ul>${trust.map((t) => `<li>${e(t)}</li>`).join('')}</ul></details></section>` : ''}
${planned.length ? `<section class="contact" aria-labelledby="h-later"><h2 id="h-later">Layers we could add</h2><details><summary>What each one needs</summary><ul>${planned.map((p) => `<li><strong>${e(p.name)}.</strong> ${e(p.needs)}</li>`).join('')}</ul></details></section>` : ''}
</div>` : ''}
</div></main>
<script type="module" src="/map/viewer/${e(map.viewer.js)}"></script>`;
  return layout(pack, m.title, base, body, {
    title: m.title,
    intro: `${listed && !staff ? 'Find a home or a place, see what is going on there, and get directions. Walk shows it from the ground.' : 'Move around, pick layers, and tap anything to see what it is. Walk shows it from the ground, and Measure gives distances and areas.'} The same information is also <a href="${base}/list">in a plain list</a>.`,
    up: above(base),
  });
}

/** Says who a layer is for when that is fewer people than can open the map. */
const audienceNote = (map: BuiltMap, l: MapLayer): string =>
  l.audience === 'board' ? 'Board only.' : l.audience === 'residents' && map.manifest.audience === 'everyone' ? 'For residents.' : '';

const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

export function mapList(pack: Pack, map: BuiltMap, level: MapAudience, base: MapBase, staff?: StaffMap, news: NewsSpot[] = []): string {
  const m = map.manifest;
  const trust = trustFor(map, level);
  const layers = layersFor(map, level);
  const planned = plannedFor(map, level);
  const areas = m.areas
    .map((a) => {
      const streets = layers.some((l) => l.kind === 'streets') ? [...new Set((a.streets || []).map((s) => s.name))] : [];
      const inside = insideFor(map, a.id, level);
      return `<section class="card" aria-labelledby="area-${e(a.id)}"><h3 id="area-${e(a.id)}">${e(a.name)}</h3>
<p>${a.addresses.length} ${a.addresses.length === 1 ? 'address' : 'addresses'}: ${e(a.addresses.map((h) => h.name).join(', '))}.</p>
${streets.length ? `<p>Streets: ${e(streets.join(', '))}.</p>` : ''}
${homeWays(map, base, a.addresses, level === 'board' ? pack.property : undefined)}${fold(map, base, 'Homes', inside.homes)}${fold(map, base, 'Small structures', inside.things)}${fold(map, base, 'Trees', inside.trees)}</section>`;
    })
    .join('');
  const kinds = Object.entries(m.buildingNotes || {});
  const groups = [...new Set(layers.map((l) => l.group))];
  const group = (g: string) => `<h2>${e(g)}</h2>${layers.filter((l) => l.group === g).map((l) => layerCard(map, base, l)).join('')}`;
  // what people come for goes first: what is going on, then the places to find
  const first = groups.filter((g) => layers.some((l) => l.group === g && l.places));
  const body = `<main id="content"><div class="wrap">
${staff?.notes ? addedList(pack, map, staff.notes) : ''}${newsList(base, news)}${first.map(group).join('\n')}<h2>Areas</h2>${areas}
${kinds.length ? `<h3>How the homes are drawn</h3><ul style="max-width:780px">${kinds.map(([kind, note]) => `<li><strong>${e(kind)}:</strong> ${e(note)}</li>`).join('')}</ul>` : ''}
${m.trees?.source ? `<p style="max-width:780px">Trees: ${e(m.trees.source)}</p>` : ''}
${groups.filter((g) => !first.includes(g)).map(group).join('\n')}
${planned.length ? `<h2>Layers we could add</h2><ul>${planned.map((p) => `<li><strong>${e(p.name)}.</strong> ${e(p.needs)}</li>`).join('')}</ul>` : ''}
${trust.length ? `<h2>How accurate is it?</h2><ul style="max-width:780px">${trust.map((t) => `<li>${e(t)}</li>`).join('')}</ul>` : ''}
${m.credits ? `<p><small>${e(m.credits)}</small></p>` : ''}
</div></main>`;
  return layout(pack, `${m.title}, as a list`, base, body, {
    title: `${m.title}, as a list`,
    intro: `Everything <a href="${base}">on the map</a>, in words.${m.lead ? ` ${e(m.lead)}` : ''}`,
    up: [...above(base), [base, m.title]],
  });
}

/** What is going on where, each place with a link that opens the map there. */
function newsList(base: MapBase, news: NewsSpot[]): string {
  if (!news.length) return '';
  const items = news.map((s) => `<li><a href="${base}?at=${encodeURIComponent(s.key)}"><strong>${e(s.title)}</strong></a><ul>${s.news.map((n) => `<li><a href="${e(n.href)}">${e(n.title)}</a> · ${e(n.when)}</li>`).join('')}</ul></li>`);
  return `<h2>Happening now</h2><section class="card" aria-label="Events and notices"><ul>${items.join('')}</ul></section>`;
}

/** What staff have added to the map, newest first, each with a link that opens it there. */
function addedList(pack: Pack, map: BuiltMap, { pins, flags, requests }: MapNotes): string {
  const zone = timeZoneOf(pack);
  const date = (at: string) => new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: zone });
  const near = (lon: number, lat: number) => {
    const home = nearWords(map, lon, lat);
    return home ? `near ${home}` : '';
  };
  const item = (title: string, link: string, facts: string[], note?: string | null) =>
    `<li><a href="/desk/map?${link}"><strong>${e(title)}</strong></a>: ${e(facts.filter(Boolean).join('; '))}${note ? `<br><span class="pre">${e(note)}</span>` : ''}</li>`;
  const block = (id: string, name: string, none: string, items: string[], about = '') =>
    `<section class="card" aria-labelledby="added-${id}"><h3 id="added-${id}">${name}</h3>${items.length ? `${about}<ul>${items.join('')}</ul>` : `<p>${none}</p>`}</section>`;
  const placed = requests.filter((r) => isPlaced(map, r));
  const waiting = requests.filter((r) => !placed.includes(r));
  const known = flags.filter((f) => map.sections?.[f.layer_id]);
  return `<h2>Added by the board</h2>
${block('pins', 'Pins', 'None yet. <a href="/desk/map">Add one on the map.</a>', pins.map((p) => item(p.title, `pin=${p.id}`, [PIN_KINDS[p.kind].label, near(p.lon, p.lat), `added ${date(p.created_at)} by ${p.created_by}`], p.note)))}
${known.length || Object.values(map.sections || {}).some((s) => Object.keys(s).length) ? block('flags', 'Fence sections checked', 'None yet. Choose a fence on the map to set its condition.', known.map((f) => {
    const section = map.sections![f.layer_id][f.section_id];
    return item(section?.title || f.section_title, `section=${encodeURIComponent(f.section_id)}`, [f.state, section?.near ? `near ${section.near}` : section ? '' : 'no longer on the map', `set ${date(f.at)} by ${f.actor}`], f.note);
  }), '<p>Newer than the conditions listed further down, which come from the community’s records.</p>') : ''}
${block('requests', 'Open requests on the map', 'None yet.', placed.map((r) => item(`${r.id} ${r.title}`, `request=${r.id}`, [STATUSES[r.status], near(r.lon!, r.lat!), `sent ${date(r.created_at)}`])))}
${waiting.length ? block('waiting', 'Open requests not on the map yet', '', waiting.map((r) => `<li><a href="/desk/r/${e(r.id)}"><strong>${e(`${r.id} ${r.title}`)}</strong></a>${r.where_text ? `: ${e(r.where_text)}` : ''}</li>`)) : ''}
`;
}

/** Links that open directions to a spot in a map app. */
const ways = (spot: MapSpot, title: string): string =>
  `Directions: ${directions(spot.arrive || spot.at).map(([app, href]) => `<a href="${e(href)}">${app}<span class="sr"> to ${e(title)}</span></a>`).join(', ')}.`;

/** Each home by its address, with the links its card on the map has. The facts are by building, below. */
function homeWays(map: BuiltMap, base: MapBase, homes: { name: string }[], property?: PropertyPack): string {
  const items = homes.flatMap(({ name }) => {
    const key = homeKey(name);
    const spot = map.spots?.[key];
    const county = countyPages(property, name).map((p) => `<a href="${e(p.href)}" rel="noreferrer">${e(p.name)}<span class="sr"> of ${e(name)}</span></a>`);
    return spot ? [`<li><a href="${base}?at=${e(key)}"><strong>${e(name)}</strong></a>. ${ways(spot, name)}${county.length ? ` County record: ${county.join(', ')}.` : ''}</li>`] : [];
  });
  return items.length ? `<details><summary>Directions to a home${property?.pages ? ', and its county record' : ''} (${items.length})</summary><ul>${items.join('')}</ul></details>` : '';
}

const line = (map: BuiltMap, base: MapBase) => (i: MapItem) => {
  const near = i.near && !i.title.includes(i.near) ? `near ${i.near}` : '';
  const spot = i.key ? map.spots?.[i.key] : undefined;
  // what a place says is in sentences, so where it is comes first
  const facts = (spot ? [near, ...i.facts] : [...i.facts, near]).filter(Boolean).join('; ');
  const name = spot ? `<a href="${base}?at=${e(i.key!)}"><strong>${e(i.title)}</strong></a>` : `<strong>${e(i.title)}</strong>`;
  return `<li>${name}${i.count > 1 ? ` (${i.count})` : ''}${facts ? `: ${e(facts)}` : ''}${spot ? `${facts && !/[.!?]$/.test(facts) ? '.' : ''} ${ways(spot, i.title)}` : ''}</li>`;
};

const fold = (map: BuiltMap, base: MapBase, name: string, items: MapItem[]) => (items.length ? `<details><summary>${e(name)} (${items.length})</summary><ul>${items.map(line(map, base)).join('')}</ul></details>` : '');

function layerCard(map: BuiltMap, base: MapBase, l: MapLayer): string {
  const items = map.items[l.id] || [];
  const when = l.when || (l.asOf ? day(l.asOf) : '');
  const source = [l.source ? `Source: ${l.source}${when ? `, ${when}` : ''}.` : '', audienceNote(map, l)].filter(Boolean).join(' ');
  const lists = map.manifest.areas
    .map((a) => ({ name: a.name, items: items.filter((i) => i.area === a.id) }))
    .concat({ name: 'Not placed', items: items.filter((i) => !i.area) })
    .filter((g) => g.items.length)
    .map((g) => `${map.manifest.areas.length > 1 ? `<h4>${e(g.name)}</h4>` : ''}<ul>${g.items.map(line(map, base)).join('')}</ul>`)
    .join('');
  const count = items.length;
  return `<section class="card" aria-labelledby="layer-${e(l.id)}"><h3 id="layer-${e(l.id)}">${e(l.name)}</h3>
${l.note ? `<p>${e(l.note)}</p>` : ''}${l.cardNote ? `<p>${e(l.cardNote)}</p>` : ''}${source ? `<p><small>${e(source)}</small></p>` : ''}
${count > 12 ? `<details><summary>Show the ${count} lines</summary>${lists}</details>` : lists}</section>`;
}

/** For someone signed in whose home isn't linked yet, when the map is for residents. */
export function mapForResidents(pack: Pack): string {
  return layout(pack, 'Map', '/map', `<main id="content"><div class="wrap"><h1>The map is for residents</h1><p>You're signed in, but your sign-in isn't linked to a home yet. <a href="/me">Your home page</a> says how to get linked.</p></div></main>`);
}

/** When the site has a map but the deployment hasn't connected its files. */
export function mapOff(pack: Pack): string {
  return layout(pack, 'Map', '/map', `<main id="content"><div class="wrap"><h1>The map isn't turned on yet</h1><p>This site has a map, but its files aren't connected. The person who runs the site can turn it on (docs/map.md).</p><p><a href="/">Back to the home page</a></p></div></main>`);
}
