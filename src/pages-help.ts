// The two Help pages: /help for anyone, and /desk/help for the staff desk. Both offer the tours again and
// give short steps for what people come to do. The words are in src/help-words.ts.

import { escapeHtml as e, inline } from './markdown.ts';
import { divider, emergencySection, layout, managerSection, staffDoor } from './render.ts';
import { icon, type IconName } from './icons.ts';
import { guidePicture, tourLength, tourStart } from './help.ts';
import { deskHowTos, homeTour, siteHowTos, siteTour, type DeskFacts, type HowToGroup, type SiteFacts, type Stop, type TourId } from './help-words.ts';
import { deskParts } from './pages-requests.ts';
import { opens, type DeskUser } from './roles.ts';
import type { Pack } from './types.ts';

const STYLE = `
.tours{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,400px),1fr));gap:20px;list-style:none;margin:0;padding:0}
.tours a{display:flex;align-items:center;gap:20px;height:100%;padding:20px 24px;background:var(--raised);border:1px solid var(--line);border-top:6px solid var(--highlight);border-radius:8px;color:var(--ink);text-decoration:none}
.tours a:hover{border-color:var(--muted);border-top-color:var(--highlight)}
.tours .tour-guide,.tours .icon{flex:none;width:84px;height:84px;object-fit:contain}.tours .icon{padding:14px;border-radius:50%;background:var(--tint);color:var(--brand)}
.tours strong{display:block;font-family:var(--display);font-size:22px;line-height:1.2;color:var(--brand)}
.tours span span{display:block;color:var(--muted);font-size:15px;margin-top:4px}.tours .start{color:var(--accent);font-weight:700}
@media (max-width:520px){.tours a{padding:16px;gap:14px}.tours .tour-guide,.tours .icon{width:60px;height:60px}.tours .icon{padding:10px}}
.howtos{columns:2 420px;column-gap:40px;margin-top:20px}
.howtos section{break-inside:avoid;margin:0 0 32px;scroll-margin-top:24px}
.howtos h3{margin:0 0 6px}
.howto{border-bottom:1px solid var(--line)}.howto:first-of-type{border-top:1px solid var(--line)}
.howto summary{padding:6px 0;line-height:1.3}
.howto ol{list-style:none;counter-reset:step;margin:4px 0 0;padding:0 0 4px}
.howto li{position:relative;counter-increment:step;min-height:30px;margin:0 0 10px;padding:2px 0 0 42px}
.howto li::before{content:counter(step);position:absolute;left:0;top:0;width:30px;height:30px;border-radius:50%;background:var(--brand);color:var(--on-brand);font-weight:700;font-size:15px;line-height:30px;text-align:center}
.howto .note{margin:0 0 16px 42px;padding:8px 14px;border-left:4px solid var(--highlight);background:var(--tint);border-radius:0 6px 6px 0;font-size:16px}
@media print{.howtos{columns:1}}`;

const card = (tour: TourId, stops: Stop[], title: string, text: string, media: string): string =>
  `<li><a href="${e(tourStart(tour, stops))}">${media}<span><strong>${e(title)}</strong><span>${e(text)}</span><span class="start">Start the tour<span class="sr">: ${e(title)}</span></span></span></a></li>`;
const drawn = (name: IconName) => icon(name, 56);

const howTos = (groups: HowToGroup[]): string => `<div class="howtos">${groups
  .map((g) => `<section id="${e(g.id)}" aria-labelledby="h-${e(g.id)}"><h3 id="h-${e(g.id)}">${e(g.name)}</h3>${g.items
    .map((h) => `<details class="howto"><summary>${e(h.title)}</summary><ol>${h.steps.map((s) => `<li>${inline(s)}</li>`).join('')}</ol>${h.note ? `<p class="note">${inline(h.note)}</p>` : ''}</details>`)
    .join('')}</section>`)
  .join('')}</div>`;

/** Help for anyone, with no sign-in. */
export function helpPage(pack: Pack, facts: SiteFacts): string {
  const c = pack.community;
  const site = siteTour(pack, facts);
  const home = homeTour(pack);
  const name = pack.library ? c.assistant?.name : undefined;
  const tours = [
    card('site', site, 'Look around the site', `For anyone. ${tourLength(site)}.`, guidePicture(pack) || drawn('map')),
    c.signIn ? card('home', home, 'See your own page', `For people who live or own a home here. Sign in first. ${tourLength(home)}.`, drawn('house')) : '',
  ].join('');
  const body = `<main id="content"><div class="wrap">
<section aria-labelledby="h-tours"><h2 id="h-tours">${name ? `Let ${e(name)} show you around` : 'Take a tour'}</h2><ul class="tours">${tours}</ul></section>
${divider(pack)}
<section aria-labelledby="h-howto"><h2 id="h-howto">How do I…</h2><p>Pick one to see the steps.</p>${howTos(siteHowTos(pack, facts))}</section>
${divider(pack)}
<section aria-labelledby="h-stuck"><h2 id="h-stuck">Still stuck?</h2><p>That’s all right. <a href="/request">Send us a question</a>${name && facts.ai ? `, or <a href="/ask">ask ${e(name)}</a>` : ''}. You don’t need an account.</p>
<div class="below" style="margin-top:20px">${emergencySection(pack)}${managerSection(pack)}</div></section>
<p style="margin-top:32px">${staffDoor(pack)}: <a href="/desk/help">the staff desk has its own help</a>.</p>
</div></main>`;
  return layout(pack, 'Help', '/help', body, { title: 'Help', intro: 'Take a short tour, or see the steps for one thing.' }, STYLE);
}

/** Help on the staff desk: the tour again, then steps for each part this person's role opens. */
export function deskHelpPage(pack: Pack, user: DeskUser, stops: Stop[], facts: DeskFacts): string {
  const board = Boolean(pack.board) && opens(user, 'board');
  // The menu's order. A part inside the board room is a part of its own here.
  const areas = [...new Set(deskParts(pack, user).flatMap(([, , area]) => (area === 'board' ? (['board', 'meetings', 'reports', 'money', 'contracts'] as const) : [area])))]
    .filter((a) => pack.board?.reports || (a !== 'reports' && a !== 'money'));
  const body = `<main id="content"><div class="wrap"><h1>Help</h1>
<p>Steps for each part of the staff desk that you can open.</p>
<ul class="tours">${card('desk', stops, 'Take the tour', `See what you can open and where to start. ${tourLength(stops)}.`, guidePicture(pack) || drawn('map'))}</ul>
${divider(pack)}
<section aria-labelledby="h-howto"><h2 id="h-howto">How do I…</h2><p>Pick one to see the steps.</p>${howTos(deskHowTos(pack, user, areas, facts))}</section>
${divider(pack)}
${pack.community.visits ? `<section aria-labelledby="h-visits"><h2 id="h-visits">Your visits are counted</h2><p>The site counts the days you sign in, the pages you open and how often you save something. An administrator can see that by name, and it’s kept for two years. It shows who uses the site. It isn’t a score, and it can’t see what you do by email, by phone or in person.</p></section>` : ''}
<section aria-labelledby="h-stuck"><h2 id="h-stuck">Still stuck?</h2>
<p>If you need a page you can’t open, ask the person who gave you access.${board ? ' If something is hard to use, <a href="/desk/board/feedback">tell us what would help</a>.' : ''}</p>
<p>Residents have <a href="/help">a Help page of their own</a>. You can send them there.</p></section>
</div></main>`;
  return layout(pack, 'Help · Staff desk', '/desk/help', body, undefined, STYLE);
}
