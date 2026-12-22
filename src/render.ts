import type { Pack, Part, PartRule, Who } from './types.ts';
import { escapeHtml as e, inline, renderMarkdown } from './markdown.ts';
import { houseDrawing } from './house.ts';
import { icon, type IconName } from './icons.ts';

export const SOURCE_URL = 'https://github.com/Hackshaven/Porchlight';

export const WHO_LABEL: Record<Who, string> = {
  association: 'The association',
  owner: 'You, the owner',
  shared: 'Shared',
  ask: 'Ask the manager',
};

function css(pack: Pack): string {
  const c = pack.theme.colors;
  const f = pack.theme.fonts;
  return `
:root{--brand:${c.brand};--on-brand:${c.onBrand};--surface:${c.surface};--raised:${c.raised};--ink:${c.ink};--muted:${c.inkMuted};--accent:${c.accent};--line:${c.line};--tint:${c.tint};--warm:${c.warmTint};
--display:${f.display};--body:${f.body}}
*{box-sizing:border-box}
body{margin:0;background:var(--surface);color:var(--ink);font:17px/1.55 var(--body)}
a{color:var(--accent)}a:hover{color:var(--ink)}
h1,h2,h3{font-family:var(--display);color:var(--brand);line-height:1.2;margin:0 0 .5em}
h1{font-size:clamp(32px,5vw,48px)}h2{font-size:28px}h3{font-size:21px}
.wrap{max-width:1160px;margin:0 auto;padding:0 24px}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.skip{position:absolute;left:-999px}.skip:focus{left:8px;top:8px;background:#fff;padding:8px;z-index:9}
header.site{background:var(--brand);color:var(--on-brand)}
header.site .wrap{display:flex;flex-wrap:wrap;align-items:center;gap:8px 24px;padding-top:12px;padding-bottom:12px}
header.site a{color:var(--on-brand);text-decoration:none;font-weight:700}
header.site a:hover,header.site a[aria-current]{text-decoration:underline;text-underline-offset:6px}
.brandname{display:flex;align-items:center;gap:12px;font-family:var(--display);font-size:20px;margin-right:auto}
.brandname img{width:40px;height:40px;border-radius:8px}
nav.main{display:flex;flex-wrap:wrap;gap:4px 20px;font-size:15px}
header.site a.pill,.hero a.pill{display:inline-flex;align-items:center;min-height:44px;padding:0 16px;border:1px solid var(--tint);border-radius:999px;font-weight:400;font-size:15px}
.hero{position:relative;overflow:hidden;background:var(--brand);color:var(--on-brand);padding:48px 0 150px}
.hero.plain{padding-bottom:64px}
.hero h1{color:var(--on-brand)}.hero p{color:var(--tint);max-width:640px}
.hero-art{position:absolute;left:0;right:0;bottom:0;width:100%;height:150px;display:block}
.quick{display:flex;flex-wrap:wrap;gap:8px;margin:16px 0 0;padding:0;list-style:none}
.hero a.pill{color:var(--on-brand);text-decoration:none}.hero a.pill:hover{text-decoration:underline}
.ask{display:flex;flex-wrap:wrap;gap:8px;max-width:760px;margin-top:20px}
.ask input{flex:1 1 320px;min-height:52px;padding:0 16px;border:2px solid var(--on-brand);border-radius:6px;font:17px var(--body)}
.btn{display:inline-flex;align-items:center;justify-content:center;min-height:48px;padding:0 20px;border-radius:6px;border:2px solid var(--brand);background:var(--brand);color:var(--on-brand);font:700 16px var(--body);text-decoration:none;cursor:pointer}
.btn.light{background:var(--surface);color:var(--brand);border-color:var(--surface)}
.btn.outline{background:transparent;color:var(--brand)}
main{padding:40px 0 64px}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:16px;margin:0;padding:0;list-style:none}
.tile{display:flex;flex-direction:column;gap:8px;height:100%;padding:24px;background:var(--raised);border:1px solid var(--line);border-radius:6px;color:var(--ink);text-decoration:none}
.tile:hover{border-color:var(--muted)}.tile strong{display:block;font-family:var(--display);color:var(--brand);font-size:20px}
.tile .icon{color:var(--brand)}
.tile span{color:var(--muted);font-size:15px}
.cols{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr);gap:32px;margin-top:40px}
@media (max-width:820px){.cols{grid-template-columns:1fr}}
.card{background:var(--raised);border:1px solid var(--line);border-radius:6px;padding:20px;margin-bottom:16px}
.callout{background:var(--warm);border-radius:6px;padding:20px;margin-bottom:16px}
.callout .label,.label{font-size:12px;letter-spacing:.08em;text-transform:uppercase;font-weight:700;color:var(--muted);margin:0 0 6px}
.contact{background:var(--tint);border-radius:6px;padding:20px}
.timeline{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:20px;list-style:none;margin:16px 0 0;padding:0}
.timeline li{border-top:3px solid var(--line);padding-top:12px}.timeline b{display:block;font-family:var(--display);font-size:26px;color:var(--brand)}
.timeline small{display:block;color:var(--muted);margin-top:4px}
.prose{max-width:780px}.prose h2{margin-top:1.6em}
.table-wrap{overflow-x:auto;margin:16px 0}
.swatch{display:inline-block;width:1.1em;height:1.1em;border-radius:4px;border:1px solid var(--muted);vertical-align:-.2em;margin-right:.4em}
.paint-key{list-style:none;padding:0;margin:16px 0;display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px}
.paint-key li{display:flex;align-items:center;gap:12px}.paint-key .swatch{width:56px;height:56px;margin:0;border-radius:8px;flex:none}
table{border-collapse:separate;border-spacing:0;width:100%;font-size:15px}
th,td{text-align:left;vertical-align:top;padding:10px 12px 10px 0;border-bottom:1px solid var(--line)}
thead th{font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:var(--muted)}
.chips{display:flex;flex-wrap:wrap;gap:8px;list-style:none;padding:0;margin:0}
.chip{display:inline-flex;align-items:center;min-height:44px;padding:0 16px;border:1px solid var(--brand);border-radius:999px;color:var(--brand);background:var(--raised);text-decoration:none;font-weight:700;font-size:15px}
.chip[aria-current]{background:var(--brand);color:var(--on-brand)}
.seg{display:inline-flex;border:1px solid var(--brand);border-radius:6px;overflow:hidden;list-style:none;margin:0;padding:0}
.seg li+li{border-left:1px solid var(--brand)}
.seg a{display:inline-flex;align-items:center;min-height:44px;padding:0 20px;font-weight:700;font-size:15px;color:var(--brand);background:var(--raised);text-decoration:none}
.seg a[aria-current]{background:var(--brand);color:var(--on-brand)}
.explore{display:grid;grid-template-columns:minmax(0,1.7fr) minmax(0,1fr);gap:24px;align-items:start;margin-top:24px}
@media (max-width:900px){.explore{grid-template-columns:1fr}.explore.picked .detail{order:-1}}
h2.label,h3.label{font-family:var(--body);font-size:12px}
.panel{background:var(--raised);border:1px solid var(--line);border-radius:6px;padding:16px}
.house{display:block;width:100%;height:auto;border-radius:4px}
.house a{cursor:pointer}.house a:hover{opacity:.85}
.house a.on .shape{stroke:var(--surface);stroke-width:6;paint-order:stroke}
.house .pin{fill:#d4aa55;stroke:#22221f;stroke-width:3}
.detail{border-top:6px solid var(--brand)}
.detail h3.label{color:var(--brand);margin-top:16px}
.detail .material{background:var(--surface);border-radius:4px;padding:8px 12px}
.titlebar{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:16px}
.badge{display:inline-block;padding:2px 10px;border-radius:999px;font-size:13px;font-weight:700;background:var(--tint);color:var(--brand)}
.badge.owner{background:var(--warm);color:var(--ink)}.badge.ask{display:inline-block;margin:0;max-width:none;background:transparent;border:1px solid var(--line);color:var(--ink)}
footer.site{background:var(--brand);color:var(--tint);padding:28px 0;font-size:14px}
footer.site a{color:var(--on-brand)}
footer.site .wrap{display:flex;flex-wrap:wrap;gap:8px 32px;justify-content:space-between}
footer.site p{margin:0 0 8px;max-width:760px}
mark{background:var(--warm);color:inherit}
form.stack{display:grid;gap:18px;max-width:720px}
form.stack label{display:block;font-weight:700;margin-bottom:6px}
form.stack .hint{display:block;font-weight:400;color:var(--muted);font-size:15px}
input[type=text],input[type=email],input[type=tel],select,textarea{width:100%;min-height:48px;padding:10px 12px;border:1px solid var(--muted);border-radius:6px;background:var(--raised);color:var(--ink);font:17px/1.4 var(--body)}
textarea{min-height:160px;resize:vertical}
fieldset{border:0;margin:0;padding:0}legend{font-weight:700;margin-bottom:6px}
.radio{display:flex;align-items:center;gap:10px;min-height:44px}.radio input{width:22px;height:22px}
.problems{background:var(--warm);border-left:6px solid var(--accent);border-radius:6px;padding:16px 20px;margin-bottom:20px}
.trap{position:absolute;left:-9999px}
.pre{white-space:pre-wrap;overflow-wrap:anywhere}
.events{list-style:none;margin:0 0 28px;padding:0;display:grid;gap:12px}
.events li{background:var(--raised);border:1px solid var(--line);border-radius:6px;padding:14px 16px}
.events li.note{background:var(--warm)}
.events .meta{font-size:14px;color:var(--muted);margin:0 0 4px}
.facts{display:grid;grid-template-columns:max-content 1fr;gap:6px 16px;margin:0}.facts dt{font-weight:700}.facts dd{margin:0}
.due{font-weight:700}.due.late{color:var(--accent)}
.linkbox{background:var(--raised);border:2px dashed var(--brand);border-radius:6px;padding:14px 16px;font-size:15px;overflow-wrap:anywhere}
.inline-form{display:flex;flex-wrap:wrap;gap:8px;align-items:center}.inline-form select{width:auto}
.meta{font-size:15px;color:var(--muted);margin:0 0 8px}
.hits{list-style:none;margin:16px 0 0;padding:0;display:grid;gap:12px}.hits .card{margin:0}
.hits blockquote{margin:8px 0;padding:0 0 0 14px;border-left:4px solid var(--line)}.hits blockquote p{margin:0}
.doclist{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,340px),1fr));gap:16px;list-style:none;margin:0 0 32px;padding:0}
.doclist .card{margin:0}.doclist h3{margin:0 0 8px}.doclist h3 a{color:var(--brand)}.doclist p{margin:0 0 8px}
.pager{display:flex;flex-wrap:wrap;gap:12px;justify-content:space-between;align-items:center;margin-top:24px}
nav[aria-label="Filter by document"]{margin:12px 0}
.answer{border-top:6px solid var(--brand);max-width:780px}.answer p,.answer li{font-size:18px}.answer .meta{font-size:15px}
a.cite{font-size:.75em;font-weight:700;vertical-align:super;line-height:0;padding:0 2px;text-decoration:none}
.hits li:target{outline:3px solid var(--accent);outline-offset:2px}
details>summary{display:flex;align-items:center;min-height:44px;font-weight:700;color:var(--brand);cursor:pointer}
`;
}

export function layout(pack: Pack, title: string, path: string, body: string): string {
  const c = pack.community;
  const nav: Array<[string, string]> = [['/', 'Home'], ['/request', 'Send a request'], ['/explorer', 'Who fixes this?'], ['/faq', 'Questions']];
  if (pack.library && c.assistant) nav.push(['/ask', `Ask ${c.assistant.name}`]);
  if (pack.library) nav.push(['/library', 'Documents']);
  if (pack.paint) nav.push(['/paint', 'Paint colors']);
  for (const p of c.pages || []) nav.push([`/p/${p.slug}`, p.title]);
  const navHtml = nav
    .map(([href, label]) => `<a href="${href}"${href === path ? ' aria-current="page"' : ''}>${e(label)}</a>`)
    .join('');
  const fonts = pack.theme.fonts.googleFontsCss ? `<link rel="stylesheet" href="${e(pack.theme.fonts.googleFontsCss)}">` : '';
  const portalUrl = c.contacts.portal?.url;
  const portal = portalUrl ? ` Official notices and payments: <a href="${e(portalUrl)}">${e(c.contacts.portal?.name || portalUrl)}</a>.` : '';
  const portalPill = portalUrl ? `<a class="pill" href="${e(portalUrl)}">${e(c.contacts.portal?.name || 'Owner portal')}</a>` : '';
  // A plain link, the same for everyone, so public pages can still be cached.
  const homePill = c.signIn ? `<a class="pill" href="/me"${path === '/me' ? ' aria-current="page"' : ''}>Your home</a>` : '';
  const logo = pack.assets?.logo ? '<img src="/logo.svg" alt="" width="40" height="40">' : '';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${e(title)} · ${e(c.shortName)}</title>
${fonts}
<style>${css(pack)}</style>
</head>
<body>
<a class="skip" href="#content">Skip to content</a>
<header class="site"><div class="wrap"><a class="brandname" href="/">${logo}<span>${e(c.name)}</span></a><nav class="main" aria-label="Main">${navHtml}</nav>${portalPill}${homePill}</div></header>
${body}
<footer class="site"><div class="wrap"><p>${e(c.disclaimer)}${portal}</p><p>Runs on <a href="${SOURCE_URL}">Porchlight</a>, open-source software for neighborhood associations.</p></div></footer>
</body>
</html>`;
}

function contactsAside(pack: Pack): string {
  const m = pack.community.contacts.manager;
  const manager = m
    ? `<section class="contact" aria-labelledby="h-contact"><h2 id="h-contact" style="font-size:21px">Questions?</h2>
<p><strong>${e(m.name || '')}</strong>${m.org ? `, ${e(m.org)}` : ''}</p>
<p>${m.email ? `<a href="mailto:${e(m.email)}">${e(m.email)}</a>` : ''}${m.phone ? `<br><a href="tel:${e(m.phone.replace(/[^0-9+]/g, ''))}">${e(m.phone)}</a>` : ''}</p>
${m.note ? `<p class="label" style="text-transform:none;letter-spacing:0">${e(m.note)}</p>` : ''}</section>`
    : '';
  return `<aside><section class="callout" aria-labelledby="h-emerg"><p class="label">Emergency</p><h2 id="h-emerg" style="font-size:21px;color:var(--ink)">Fire, gas or injury? Call 911 first.</h2><p>${e(pack.community.contacts.emergency)}</p></section>${manager}</aside>`;
}

export function timelineBlock(pack: Pack): string {
  if (!pack.timeline) return '';
  const items = pack.timeline.entries
    .map((t) => `<li><b>${e(t.year)}</b>${inline(t.text)}${t.source ? `<small>Source: ${e(t.source)}</small>` : ''}</li>`)
    .join('');
  return `<section aria-labelledby="h-timeline"><h2 id="h-timeline">${e(pack.timeline.title)}</h2><ol class="timeline">${items}</ol></section>`;
}

export function porch(pack: Pack): string {
  const c = pack.community;
  const tiles: Array<[string, string, string, IconName]> = [
    ['/request', 'Send a request', 'A repair, an exterior change, a records request or a question. You get a private link to follow it.', 'send'],
    ['/explorer', 'Who fixes this?', 'Pick a part of your home to see who looks after it and whether a change needs approval.', 'house'],
    ['/faq', 'Questions and answers', 'Rules, requests, meetings and dues, in plain language with sources.', 'question'],
  ];
  if (pack.library && c.assistant) tiles.push(['/ask', `Ask ${c.assistant.name}`, 'Type a question and get a short answer from the documents, with the page each point comes from.', 'chat']);
  if (pack.library) tiles.push(['/library', 'Documents', 'Search the governing documents, policies and forms. Every result names its page.', 'book']);
  if (pack.paint) tiles.push(['/paint', 'Paint colors', 'The approved colors for each building, with paint codes.', 'brush']);
  for (const p of c.pages || []) tiles.push([`/p/${p.slug}`, p.title, 'More about the neighborhood.', 'book']);
  const portal = c.contacts.portal;
  if (portal?.url) tiles.push([portal.url, portal.name || 'Owner portal', portal.note || 'Dues, statements and official notices.', 'key']);
  const tileHtml = tiles
    .map(([href, t, d, i]) => `<li><a class="tile" href="${e(href)}">${icon(i)}<strong>${e(t)}</strong><span>${e(d)}</span></a></li>`)
    .join('');
  const quick = (c.porch?.quickLinks || [])
    .map((q) => `<li><a class="pill" href="${e(q.href)}">${e(q.label)}</a></li>`)
    .join('');
  const art = pack.assets?.hero ? '<img class="hero-art" src="/hero.svg" alt="">' : '';
  const body = `<section class="hero${art ? '' : ' plain'}"><div class="wrap">
<p class="label" style="color:var(--tint)">${e(c.porch?.tagline || c.place)}</p>
<h1>What do you need today?</h1>
<p>Answers come from the neighborhood's own documents. No sign-in needed.</p>
<form class="ask" action="/faq" method="get" role="search"><label class="sr" for="q">Search the questions</label><input id="q" name="q" type="search" placeholder="Search rules, repairs, meetings or dues"><button class="btn light" type="submit">Search</button></form>
${quick ? `<ul class="quick" aria-label="Common questions">${quick}</ul>` : ''}
</div>${art}</section>
<main id="content"><div class="wrap">
<h2>Start with a task</h2>
<ul class="tiles">${tileHtml}</ul>
<div class="cols"><div>${timelineBlock(pack)}</div>${contactsAside(pack)}</div>
</div></main>`;
  return layout(pack, 'Home', '/', body);
}

function ruleDetail(pack: Pack, part: Part, rule: PartRule, typeLabel: string): string {
  const m = pack.community.contacts.manager;
  const ask = m?.email ? `<p><a href="mailto:${e(m.email)}?subject=${encodeURIComponent(`Question about: ${part.label}`)}">Not sure? Email ${e(m.name || 'the manager')}</a></p>` : '';
  return `<section class="panel detail" aria-labelledby="h-part">
<p class="label">${e(typeLabel)}</p>
<h2 id="h-part">${e(part.label)}</h2>
<p><span class="badge ${rule.who}">${e(WHO_LABEL[rule.who])}</span></p>
<h3 class="label">Who looks after it</h3><p>${inline(rule.what)}</p>
${rule.material ? `<div class="material"><h3 class="label" style="margin-top:4px">Color or material</h3><p style="margin-top:0">${inline(rule.material)}</p></div>` : ''}
<h3 class="label">Does a change need approval?</h3><p>${inline(rule.approval)}</p>
${rule.source ? `<p class="label" style="text-transform:none;letter-spacing:0">Source: ${e(rule.source)}</p>` : ''}
<p><a class="btn" href="/request?kind=maintenance&amp;part=${e(part.id)}">Report a problem with this</a></p>
${ask}
</section>`;
}

export function explorer(pack: Pack, url: URL): string {
  const types = pack.community.homeTypes;
  const parts = pack.maintenance?.parts || [];
  const type = types.find((t) => t.id === url.searchParams.get('type')) || types[0];
  const part = parts.find((p) => p.id === url.searchParams.get('part')) || parts[0];
  const typeLinks = types
    .map((t) => `<li><a href="/explorer?type=${e(t.id)}${part ? `&amp;part=${e(part.id)}` : ''}"${t.id === type.id ? ' aria-current="true"' : ''}>${e(t.label)}</a></li>`)
    .join('');
  const partChips = parts
    .map((p) => `<li><a class="chip" href="/explorer?type=${e(type.id)}&amp;part=${e(p.id)}"${part && p.id === part.id ? ' aria-current="true"' : ''}>${e(p.label)}</a></li>`)
    .join('');
  const rule = part ? part.byHomeType[type.id] : undefined;
  const detail = part && rule
    ? ruleDetail(pack, part, rule, type.label)
    : `<section class="panel detail"><p>No rule is recorded for this part and home type yet. Ask the manager.</p></section>`;
  const body = `<main id="content"><div class="wrap">
<div class="titlebar"><div><h1 style="margin:0">Who fixes this?</h1>
<p style="margin:.4em 0 0;color:var(--muted);max-width:640px">Tap a part of the house to see who looks after it and whether a change needs approval.${pack.maintenance ? ` From ${e(pack.maintenance.source)}.` : ''}</p></div>
<nav aria-label="Home type"><ul class="seg">${typeLinks}</ul></nav></div>
<div class="explore${url.searchParams.has('part') ? ' picked' : ''}"><section class="panel" aria-labelledby="h-parts">
${parts.length ? houseDrawing(pack, type.id, part) : ''}
<h2 class="label" id="h-parts" style="margin-top:16px">${parts.length ? '<span aria-hidden="true">Or pick from the list</span><span class="sr">Parts of the house</span>' : 'Parts of the house'}</h2><ul class="chips">${partChips}</ul>
</section>${detail}</div>
<p class="label" style="text-transform:none;letter-spacing:0;margin-top:24px">${e(pack.community.disclaimer)}</p>
</div></main>`;
  return layout(pack, 'Who fixes this?', '/explorer', body);
}

export function faq(pack: Pack, url: URL): string {
  const q = (url.searchParams.get('q') || '').trim().slice(0, 100);
  if (!pack.faq) return layout(pack, 'Questions', '/faq', `<main id="content"><div class="wrap"><h1>Questions</h1><p>No questions are published yet.</p></div></main>`);
  const { html, sections } = renderMarkdown(pack.faq);
  let content = html;
  let summary = '';
  if (q) {
    const needle = q.toLowerCase();
    const hits = sections.filter((s) => s.text.toLowerCase().includes(needle) || s.title.toLowerCase().includes(needle));
    const docs = pack.library ? ` <a href="/library?q=${encodeURIComponent(q)}">Search the full documents</a>.` : '';
    summary = `<p role="status">${hits.length} ${hits.length === 1 ? 'section mentions' : 'sections mention'} “${e(q)}”. <a href="/faq">Show everything</a>.${docs}</p>`;
    content = hits.map((s) => s.html).join('\n');
  }
  const toc = sections.map((s) => `<li><a href="#${e(s.id)}">${inline(s.title)}</a></li>`).join('');
  const body = `<main id="content"><div class="wrap">
<h1>Questions and answers</h1>
<form class="ask" action="/faq" method="get" role="search"><label class="sr" for="q">Search the questions</label><input id="q" name="q" type="search" value="${e(q)}" placeholder="Search"><button class="btn" type="submit">Search</button></form>
${summary}
<div class="cols"><article class="prose">${content}</article><nav aria-label="Sections" class="card"><p class="label">Sections</p><ul>${toc}</ul></nav></div>
</div></main>`;
  return layout(pack, 'Questions', '/faq', body);
}

/** A small color chip beside a color's name. Decorative: the name and code carry the meaning. */
export function swatch(hex: string | undefined): string {
  return hex && /^#[0-9A-Fa-f]{6}$/.test(hex) ? `<span class="swatch" style="background:${hex}" aria-hidden="true"></span>` : '';
}

export function paint(pack: Pack): string | null {
  if (!pack.paint) return null;
  const partNames = Array.from(new Set(pack.paint.groups.flatMap((g) => Object.keys(g.parts))));
  const hasNotes = pack.paint.groups.some((g) => g.note);
  const colors = new Map(pack.paint.colors.map((c) => [c.name, c]));
  const hasChips = pack.paint.colors.some((c) => c.hex);
  // A cell names a color; show its chip and code so nobody has to cross-reference the key.
  const cell = (value: string) => {
    const color = colors.get(value);
    return `<td>${swatch(color?.hex)}${e(value)}${color ? `<br><small>${e(color.code)}</small>` : ''}</td>`;
  };
  const head = `<tr><th scope="col">Group</th>${partNames.map((p) => `<th scope="col">${e(p)}</th>`).join('')}${hasNotes ? '<th scope="col">Notes</th>' : ''}</tr>`;
  const rows = pack.paint.groups
    .map((g) => `<tr><th scope="row">${e(g.label || g.id)}${g.addresses?.length ? `<br><small>${e(g.addresses.join(', '))}</small>` : ''}</th>${partNames.map((p) => cell(g.parts[p] || '')).join('')}${hasNotes ? `<td>${e(g.note || '')}</td>` : ''}</tr>`)
    .join('');
  const key = pack.paint.colors.map((c) => `<li>${swatch(c.hex)}<span><strong>${e(c.name)}</strong><br>${e(c.code)}</span></li>`).join('');
  const chipNote = hasChips
    ? `<p style="max-width:780px"><small>The chips are approximate screen colors, not paint matches.${pack.paint.chipNote ? ` ${e(pack.paint.chipNote)}` : ''} Always choose from the code and a real paint chip.</small></p>`
    : '';
  const typeNotes = Object.entries(pack.paint.typeNotes || {})
    .map(([type, note]) => `<p class="callout" style="max-width:780px"><strong>${e(pack.community.homeTypes.find((t) => t.id === type)?.label || type)}:</strong> ${e(note)}</p>`)
    .join('');
  const body = `<main id="content"><div class="wrap">
<h1>Paint colors</h1><p>From ${e(pack.paint.source)}. Give the painter or store the code; screen colors are not exact.</p>
<div class="table-wrap"><table><thead>${head}</thead><tbody>${rows}</tbody></table></div>
${typeNotes}
<h2>Color key</h2><ul class="paint-key">${key}</ul>
${chipNote}
</div></main>`;
  return layout(pack, 'Paint colors', '/paint', body);
}

export function customPage(pack: Pack, slug: string): string | null {
  const ref = (pack.community.pages || []).find((p) => p.slug === slug);
  const md = ref ? pack.pages[slug] : undefined;
  if (!ref || md === undefined) return null;
  // A line holding only {{timeline}} drops in the timeline block.
  const parts = md.split(/^\{\{timeline\}\}\s*$/m);
  const html = parts.map((p) => renderMarkdown(p).html).join(timelineBlock(pack));
  return layout(pack, ref.title, `/p/${slug}`, `<main id="content"><div class="wrap"><article class="prose">${html}</article></div></main>`);
}

export function notFound(pack: Pack): string {
  return layout(pack, 'Not found', '', `<main id="content"><div class="wrap"><h1>That page isn't here</h1><p><a href="/">Back to the home page</a></p></div></main>`);
}
