// /emergency: who to call, what is going on now, and what to set up before anything happens
// (docs/safety.md). The numbers and links come from the pack's safety.json.

import type { Pack } from './types.ts';
import { escapeHtml as e, inline, linkAddresses } from './markdown.ts';
import { NEWS_STYLE, outsideCards, type Outside } from './pages-news.ts';
import { emergencySection, layout, managerSection } from './render.ts';

const STYLE = `${NEWS_STYLE}
.calls{list-style:none;margin:0;padding:0}
.calls li{display:flex;flex-wrap:wrap;gap:4px 24px;align-items:center;justify-content:space-between;padding:12px 0;border-bottom:1px solid var(--line)}
.calls div{flex:1 1 260px;min-width:0}.calls span{display:block}
.calls li>a{display:inline-flex;align-items:center;min-height:44px;font-size:20px;font-weight:700;white-space:nowrap}
.prepare{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(260px,100%),1fr));gap:16px}
.prepare li{margin:0;display:flex;flex-direction:column}
.prepare h3{margin:0 0 6px}.prepare p{margin:0 0 8px}
.prepare .go{margin:auto 0 0}.prepare .go a{display:inline-flex;align-items:center;min-height:44px;font-weight:700}
.safety>*+*{margin-top:40px}
`;

export function emergencyPage(pack: Pack, outside: Outside, now: Date): string {
  const s = pack.safety!;
  const cards = outsideCards(pack, outside, now);
  const happening = cards.length ? `<section aria-labelledby="h-now"><h2 id="h-now">Happening now</h2><div class="newslist">${cards.join('')}</div></section>` : '';
  const call = s.call?.length
    ? `<section aria-labelledby="h-call"><h2 id="h-call">Who else to call</h2><ul class="calls">${s.call.map((c) => `<li><div><strong>${e(c.name)}</strong><span>${inline(c.when)}</span></div><a href="tel:${e(c.phone.replace(/[^\d+]/g, ''))}" aria-label="Call ${e(c.name)}, ${e(c.phone)}">${e(c.phone)}</a></li>`).join('')}</ul></section>`
    : '';
  const ready = s.ready?.length
    ? `<section aria-labelledby="h-ready"><h2 id="h-ready">Before anything happens</h2><ul class="prepare">${s.ready.map((r) => `<li class="card"><h3>${e(r.title)}</h3><p>${inline(linkAddresses(r.text))}</p><p class="go"><a href="${e(r.href)}">${e(r.link)}</a></p></li>`).join('')}</ul></section>`
    : '';
  const office = s.official;
  const about = `<p class="meta">Alerts on your phone come first. This page can be several minutes behind, and nobody watches it around the clock.${office ? ` More from <a href="${e(office.page)}">${e(office.name)}</a>.` : ''}</p>`;
  const body = `<main id="content"><div class="wrap safety">${emergencySection(pack)}${happening}${call}${ready}${managerSection(pack)}${about}</div></main>`;
  return layout(pack, 'Emergencies', '/emergency', body, { title: 'Emergencies', intro: s.intro ? inline(linkAddresses(s.intro)) : 'Who to call, and how to hear about trouble nearby.' }, STYLE);
}
