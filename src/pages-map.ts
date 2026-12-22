// The 3D map page and the plain list beside it. The map page is the only page on the site
// that runs a script (viewer/, bundled by the pack build). The list says the same things in
// words, for anyone who can't use a 3D picture or would rather read.

import { escapeHtml as e } from './markdown.ts';
import { layout } from './render.ts';
import { layersFor, plannedFor, type BuiltMap, type MapAudience, type MapItem, type MapLayer } from './map.ts';
import type { Pack } from './types.ts';

/** /map for residents and visitors, /desk/map for staff. The page's files sit under the same path. */
export type MapBase = '/map' | '/desk/map';

const back = (base: MapBase): [string, string] => (base === '/desk/map' ? ['/desk', 'Staff desk'] : ['/', 'Home']);

export function mapPage(pack: Pack, map: BuiltMap, level: MapAudience, base: MapBase): string {
  const m = map.manifest;
  const { colors: c, fonts: f } = pack.theme;
  const [backHref, backLabel] = back(base);
  const planned = plannedFor(map, level);
  const places = m.areas.some((a) => a.places?.length);
  const fonts = f.googleFontsCss ? `<link rel="stylesheet" href="${e(f.googleFontsCss)}">` : '';
  return `<!doctype html>
<html lang="en" data-base="${base}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${e(m.title)} · ${e(pack.community.shortName)}</title>
${fonts}
<style>:root{color-scheme:light;--sky:${c.tint};--paper:${c.surface};--ink:${c.ink};--soft:${c.inkMuted};--line:${c.line};--brand:${c.brand};--on-brand:${c.onBrand};--tint:${c.tint};--link:${c.accent};--focus:${c.accent};--display:${f.display};--body:${f.body}}</style>
<link rel="stylesheet" href="/map/viewer/${e(map.viewer.css)}">
</head>
<body>
<div id="stage">
<canvas id="view" tabindex="0" role="application" aria-label="3D model of the neighborhood. Arrow keys turn it and zoom, plus and minus zoom. The plain list has the same information in words."></canvas>
<div id="marks"></div>
<p id="load" role="status">Loading the map…<noscript> It needs JavaScript. <a href="${base}/list">The plain list</a> has the same information.</noscript></p>
</div>
<header id="top">
<h1>${e(m.title)}</h1>
<div id="areas" role="group" aria-label="Choose an area"></div>
</header>
<div id="tools" role="group" aria-label="Move the map">
<button type="button" data-do="in" aria-label="Zoom in">+</button>
<button type="button" data-do="out" aria-label="Zoom out">−</button>
<button type="button" data-do="left" aria-label="Turn left">↺</button>
<button type="button" data-do="right" aria-label="Turn right">↻</button>
<button type="button" data-do="top" class="word">Top</button>
<button type="button" data-do="home" class="word">Reset</button>
</div>
<section id="card" aria-live="polite" aria-labelledby="card-title" hidden>
<button type="button" id="card-close" aria-label="Close details">×</button>
<h2 id="card-title"></h2>
<div id="card-body"></div>
</section>
<aside id="panel" aria-label="Map layers">
<div id="bar"><button type="button" id="sheet" aria-expanded="false" aria-controls="panel-body">Layers</button><a class="btn" href="${backHref}">${backLabel}</a><a class="btn" href="${base}/list">View as a list</a></div>
<div id="panel-body">
${m.lead ? `<p class="lead">${e(m.lead)}</p>` : ''}
<label for="find">Find a home${places ? ' or place' : ''}</label>
<select id="find"><option value="">Choose an address</option></select>
<div id="layers"></div>
<h3>Your own layer</h3>
<div class="row"><label class="btn" for="file">Open a layer file</label><input id="file" type="file" accept=".geojson,.json"></div>
<p class="small" id="file-note" role="status">Opens a GeoJSON file, the format most mapping tools export. It stays in this window and is sent nowhere.</p>
${planned.length ? `<h3>Room for later</h3>\n<ul class="planned">${planned.map((p) => `<li>${e(p.name)}<span>${e(p.needs)}</span></li>`).join('')}</ul>` : ''}
${m.trust?.length ? `<h3>What to trust</h3>\n<ul class="small">${m.trust.map((t) => `<li>${e(t)}</li>`).join('')}</ul>` : ''}
${m.credits ? `<p class="small">${e(m.credits)}</p>` : ''}
<p class="small">${e(pack.community.disclaimer)}</p>
</div>
</aside>
<script type="module" src="/map/viewer/${e(map.viewer.js)}"></script>
</body>
</html>`;
}

/** Says who a layer is for when that is fewer people than can open the map. */
const audienceNote = (map: BuiltMap, l: MapLayer): string =>
  l.audience === 'board' ? 'Board only.' : l.audience === 'residents' && map.manifest.audience === 'everyone' ? 'For residents.' : '';

const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

export function mapList(pack: Pack, map: BuiltMap, level: MapAudience, base: MapBase): string {
  const m = map.manifest;
  const [backHref, backLabel] = back(base);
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
<p><a href="${base}">Back to the 3D map</a> · <a href="${backHref}">${backLabel}</a></p>
<h1>${e(m.title)}, as a list</h1>
<p style="max-width:780px">Everything on the map, in words.${m.lead ? ` ${e(m.lead)}` : ''}</p>
<h2>Areas</h2>${areas}
${kinds.length ? `<h3>How the homes are drawn</h3><ul style="max-width:780px">${kinds.map(([kind, note]) => `<li><strong>${e(kind)}:</strong> ${e(note)}</li>`).join('')}</ul>` : ''}
${m.trees?.source ? `<p style="max-width:780px">Trees: ${e(m.trees.source)}</p>` : ''}
${groups.map((g) => `<h2>${e(g)}</h2>${layers.filter((l) => l.group === g).map((l) => layerCard(map, l)).join('')}`).join('\n')}
${planned.length ? `<h2>Room for later</h2><ul>${planned.map((p) => `<li><strong>${e(p.name)}.</strong> ${e(p.needs)}</li>`).join('')}</ul>` : ''}
${m.trust?.length ? `<h2>What to trust</h2><ul style="max-width:780px">${m.trust.map((t) => `<li>${e(t)}</li>`).join('')}</ul>` : ''}
${m.credits ? `<p><small>${e(m.credits)}</small></p>` : ''}
</div></main>`;
  return layout(pack, `${m.title}, as a list`, base, body);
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
