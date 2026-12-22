// The 3D map page and the plain list beside it, inside the site's own header and footer. The
// map page is the only page on the site that runs a script (viewer/, bundled by the pack
// build). The list says the same things in words, for anyone who can't use a 3D picture or
// would rather read.

import { escapeHtml as e } from './markdown.ts';
import { icon } from './icons.ts';
import { divider, layout } from './render.ts';
import { layersFor, plannedFor, type BuiltMap, type MapAudience, type MapItem, type MapLayer } from './map.ts';
import type { Pack } from './types.ts';

/** /map for residents and visitors, /desk/map for staff. The page's files sit under the same path. */
export type MapBase = '/map' | '/desk/map';

/** Breadcrumbs: the staff map sits under the desk. */
const above = (base: MapBase): Array<[string, string]> => (base === '/desk/map' ? [['/desk', 'Staff desk']] : []);

export function mapPage(pack: Pack, map: BuiltMap, level: MapAudience, base: MapBase): string {
  const m = map.manifest;
  const planned = plannedFor(map, level);
  const places = m.areas.some((a) => a.places?.length);
  const tool = (name: string, label: string, inner: string) => `<button type="button" data-do="${name}" aria-label="${label}" title="${label}">${inner}</button>`;
  const body = `<link rel="stylesheet" href="/map/viewer/${e(map.viewer.css)}">
<main id="content" class="mapmain">
<section class="map" id="map" data-base="${base}" aria-label="3D map">
<div id="areas" class="seg" role="group" aria-label="Choose an area"></div>
<div class="mapview">
<div id="stage">
<canvas id="view" tabindex="0" role="application" aria-label="3D model of the neighborhood. Arrow keys turn it and zoom, plus and minus zoom. The plain list has the same information in words."></canvas>
<div id="marks"></div>
<p id="load" role="status">Loading the map…<noscript> It needs JavaScript. <a href="${base}/list">The plain list</a> has the same information.</noscript></p>
<p id="hint" aria-hidden="true" hidden>Click the map first, then scroll to zoom</p>
</div>
<div id="tools" role="group" aria-label="Move the map">
${tool('in', 'Zoom in', icon('plus', 22))}
${tool('out', 'Zoom out', icon('minus', 22))}
${tool('left', 'Turn left', icon('turnLeft', 22))}
${tool('right', 'Turn right', icon('turnRight', 22))}
${tool('top', 'Look from above', 'Above')}
${tool('home', 'Show the whole area again', 'Reset')}
<button type="button" id="full" aria-pressed="false" title="Fill the screen">${icon('expand', 22)}<span>Full screen</span></button>
</div>
<section id="card" class="panel detail" aria-live="polite" aria-labelledby="card-title" hidden>
<button type="button" id="card-close" aria-label="Close details">${icon('close', 22)}</button>
<p class="label" id="card-kind"></p>
<h2 id="card-title"></h2>
<div id="card-body"></div>
</section>
</div>
<div class="side panel">
<label for="find">Find a home${places ? ' or place' : ''}</label>
<select id="find"><option value="">Choose an address</option></select>
<h2 class="label">Layers</h2>
<div id="layers"></div>
<details class="group"><summary>Your own layer</summary>
<label for="file">Open a layer file</label>
<input id="file" type="file" accept=".geojson,.json">
<p class="meta" id="file-note" role="status">Opens a GeoJSON file, the format most mapping tools export. It stays in this window and is sent nowhere.</p>
</details>
</div>
</section>
<div class="wrap">
<p class="mapcap">${m.lead ? `${e(m.lead)} ` : ''}${m.credits ? e(m.credits) : ''}</p>
${m.trust?.length || planned.length ? `${divider(pack)}
<div class="below">
${m.trust?.length ? `<section class="callout" aria-labelledby="h-trust"><h2 id="h-trust">How accurate is it?</h2><details><summary>How each part was made</summary><ul>${m.trust.map((t) => `<li>${e(t)}</li>`).join('')}</ul></details></section>` : ''}
${planned.length ? `<section class="contact" aria-labelledby="h-later"><h2 id="h-later">Layers we could add</h2><details><summary>What each one needs</summary><ul>${planned.map((p) => `<li><strong>${e(p.name)}.</strong> ${e(p.needs)}</li>`).join('')}</ul></details></section>` : ''}
</div>` : ''}
</div></main>
<script type="module" src="/map/viewer/${e(map.viewer.js)}"></script>`;
  return layout(pack, m.title, base, body, {
    title: m.title,
    intro: `Turn the map, pick layers, and tap anything to see what it is. The same information is also <a href="${base}/list">in a plain list</a>.`,
    up: above(base),
  });
}

/** Says who a layer is for when that is fewer people than can open the map. */
const audienceNote = (map: BuiltMap, l: MapLayer): string =>
  l.audience === 'board' ? 'Board only.' : l.audience === 'residents' && map.manifest.audience === 'everyone' ? 'For residents.' : '';

const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

export function mapList(pack: Pack, map: BuiltMap, level: MapAudience, base: MapBase): string {
  const m = map.manifest;
  const layers = layersFor(map, level);
  const planned = plannedFor(map, level);
  const areas = m.areas
    .map((a) => {
      const streets = layers.some((l) => l.kind === 'streets') ? [...new Set((a.streets || []).map((s) => s.name))] : [];
      return `<section class="card" aria-labelledby="area-${e(a.id)}"><h3 id="area-${e(a.id)}">${e(a.name)}</h3>
<p>${a.addresses.length} ${a.addresses.length === 1 ? 'address' : 'addresses'}: ${e(a.addresses.map((h) => h.name).join(', '))}.</p>
${streets.length ? `<p>Streets: ${e(streets.join(', '))}.</p>` : ''}
${fold('Homes', map.inside[a.id].homes)}${fold('Small structures', map.inside[a.id].things)}${fold('Trees', map.inside[a.id].trees)}</section>`;
    })
    .join('');
  const kinds = Object.entries(m.buildingNotes || {});
  const groups = [...new Set(layers.map((l) => l.group))];
  const body = `<main id="content"><div class="wrap">
<h2>Areas</h2>${areas}
${kinds.length ? `<h3>How the homes are drawn</h3><ul style="max-width:780px">${kinds.map(([kind, note]) => `<li><strong>${e(kind)}:</strong> ${e(note)}</li>`).join('')}</ul>` : ''}
${m.trees?.source ? `<p style="max-width:780px">Trees: ${e(m.trees.source)}</p>` : ''}
${groups.map((g) => `<h2>${e(g)}</h2>${layers.filter((l) => l.group === g).map((l) => layerCard(map, l)).join('')}`).join('\n')}
${planned.length ? `<h2>Layers we could add</h2><ul>${planned.map((p) => `<li><strong>${e(p.name)}.</strong> ${e(p.needs)}</li>`).join('')}</ul>` : ''}
${m.trust?.length ? `<h2>How accurate is it?</h2><ul style="max-width:780px">${m.trust.map((t) => `<li>${e(t)}</li>`).join('')}</ul>` : ''}
${m.credits ? `<p><small>${e(m.credits)}</small></p>` : ''}
</div></main>`;
  return layout(pack, `${m.title}, as a list`, base, body, {
    title: `${m.title}, as a list`,
    intro: `Everything <a href="${base}">on the map</a>, in words.${m.lead ? ` ${e(m.lead)}` : ''}`,
    up: [...above(base), [base, m.title]],
  });
}

const line = (i: MapItem) => {
  const near = i.near && !i.title.includes(i.near) ? `near ${i.near}` : '';
  const facts = [...i.facts, near].filter(Boolean).join('; ');
  return `<li><strong>${e(i.title)}</strong>${i.count > 1 ? ` (${i.count})` : ''}${facts ? `: ${e(facts)}` : ''}</li>`;
};

const fold = (name: string, items: MapItem[]) => (items.length ? `<details><summary>${e(name)} (${items.length})</summary><ul>${items.map(line).join('')}</ul></details>` : '');

function layerCard(map: BuiltMap, l: MapLayer): string {
  const items = map.items[l.id] || [];
  const when = l.when || (l.asOf ? day(l.asOf) : '');
  const source = [l.source ? `Source: ${l.source}${when ? `, ${when}` : ''}.` : '', audienceNote(map, l)].filter(Boolean).join(' ');
  const lists = map.manifest.areas
    .map((a) => ({ name: a.name, items: items.filter((i) => i.area === a.id) }))
    .concat({ name: 'Not placed', items: items.filter((i) => !i.area) })
    .filter((g) => g.items.length)
    .map((g) => `${map.manifest.areas.length > 1 ? `<h4>${e(g.name)}</h4>` : ''}<ul>${g.items.map(line).join('')}</ul>`)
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
