// The pages neighbors see: the cards, Lend a hand and messages (docs/neighbors.md). There is no script,
// so a button that adds a word or shows a preview sends the form and draws the page again, unsaved.

import type { Pack } from './types.ts';
import type { Circle, Card, CardText, Face, Line, Message, Post, PostKind, PostText, Talk, TalkLine } from './neighbors.ts';
import { anyWords, CARD_MAX, faceOf, LINE_NAMES, mayWrite, MESSAGE_MAX, otherOf, POST_MAX, SPANS, WHYS } from './neighbors.ts';
import { capital, listed, OWN_MAX, OWN_MOST } from './neighbor-words.ts';
import { escapeHtml as e } from './markdown.ts';
import { QUILT_PATH, QUILTS, quiltColors, quiltName, QUILT_SETS, quiltSpot } from './quilts.ts';
import { layout, type PageHead } from './render.ts';

export const NEIGHBORS = '/neighbors';
const INTRO = 'Say hello to the people next door. Everything here is optional.';

/** For the pages neighbors see and the page for whoever checks reports. */
export const NEIGHBORS_STYLE = `
.link{display:inline-block;min-height:44px;padding:10px 0;border:0;background:none;color:var(--accent);font:700 16px/1.4 var(--body);text-decoration:underline;cursor:pointer;text-align:left}
.link:hover{color:var(--ink)}
.topbar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px 24px;margin-bottom:20px}
.tabs .count{margin-left:8px}
.notice{background:var(--tint);border-radius:6px;padding:14px 20px;margin-bottom:24px}.notice p{margin:0;overflow-wrap:anywhere}.notice p+p,.notice form{margin-top:8px}
.safe{margin:0 0 24px;border-bottom:1px solid var(--line);padding-bottom:4px}
.safe ul{margin:0 0 12px;padding-left:20px;max-width:760px}.safe li{margin:0 0 6px}
.start{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px 32px;align-items:center;background:var(--warm);border-radius:6px;padding:20px 24px;margin-bottom:28px}
.start h2{font-size:22px;margin:0 0 6px;color:var(--ink)}.start p{margin:0;max-width:620px}
.narrow{margin:0 0 20px}
.quilt{display:block;flex:none;width:92px;height:92px;border:1px solid var(--line);border-radius:4px;background:#fff url(${QUILT_PATH}) 0 0/${QUILTS.length * 100}% ${QUILT_SETS * 100}%}
.quilt.s{width:48px;height:48px;border-radius:3px}
.quilt.l{width:132px;height:132px;border-radius:6px}
.people{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,330px),1fr));gap:20px;margin:0;padding:0;list-style:none}
.person{display:flex;flex-direction:column;box-sizing:border-box;height:100%;background:var(--raised);border:1px solid var(--line);border-radius:8px;padding:20px;overflow-wrap:anywhere}
.person.mine{border:2px solid var(--brand);padding:19px}
.person .top{display:flex;gap:16px;align-items:center;padding-bottom:16px}
.person h2,.person h3{font-size:26px;margin:0}
.person .where{margin:2px 0 0;color:var(--muted);font-size:15px}
.person .rail{height:8px;border-top:2px solid var(--line);border-bottom:2px solid var(--line);margin:0 0 16px;opacity:.75}
.person .about{margin:0 0 12px;font-size:18px;line-height:1.45}
.person .about b,.person dt{display:block;font-size:13px;font-weight:700;color:var(--muted);margin:0 0 2px}
.person dl{margin:0 0 8px;display:grid;gap:10px}.person dd{margin:0}
.person .foot{margin-top:auto;padding-top:4px}
.person.big{height:auto;padding:24px}.person.big .top{gap:22px}.person.big h2{font-size:34px}.person.big .about{font-size:20px}
.pair{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:32px;align-items:start}
.pair.form{grid-template-columns:minmax(0,1.45fr) minmax(0,1fr);gap:48px}
.stick{position:sticky;top:24px}.stick h2,.pair .card h2{font-size:22px}
.part{padding:0 0 24px;margin:0 0 24px;border-bottom:1px solid var(--line)}
.fhead{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:0 16px;min-height:44px}
.fhead .q,.q{font-weight:700;font-size:18px}
.part .hint,.ahead .hint{display:block;color:var(--muted);font-size:15px;margin:0 0 10px}
.blank{display:none;color:var(--muted);font-size:15px}
.show{display:inline-flex;align-items:center;gap:10px;min-height:44px;font-weight:700;font-size:15px;cursor:pointer}
.show input{appearance:none;flex:none;position:relative;width:46px;height:26px;margin:0;border:2px solid var(--muted);border-radius:999px;background:var(--raised);cursor:pointer}
.show input::after{content:"";position:absolute;left:3px;top:3px;width:16px;height:16px;border-radius:50%;background:var(--muted)}
.show input:checked{background:var(--brand);border-color:var(--brand)}
.show input:checked::after{left:23px;background:var(--on-brand)}
.show .yes,.show input:checked~.no{display:none}.show input:checked~.yes{display:inline}
.part:has(input[type=text]:placeholder-shown) .show,.enjoy:not(:has(.pick input:checked)) .show{display:none}
.part:has(input[type=text]:placeholder-shown) .blank,.enjoy:not(:has(.pick input:checked)) .blank{display:inline}
.enjoy:has(.pick input:checked) .show{display:inline-flex}.enjoy:has(.pick input:checked) .blank{display:none}
.warn{background:var(--warm);border-radius:6px;padding:10px 14px;margin:10px 0 0;font-size:15px}
.picks{display:flex;flex-wrap:wrap;gap:8px}
.pick,.quilts label{position:relative;cursor:pointer}
.pick input,.quilts input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer}
.pick span{display:inline-flex;align-items:center;min-height:44px;box-sizing:border-box;padding:0 16px;border:1px solid var(--muted);border-radius:999px;background:var(--raised);color:var(--ink)}
a.pick{color:var(--ink);text-decoration:none}a.pick:hover{text-decoration:underline}
.pick input:checked+span{background:var(--brand);border-color:var(--brand);color:var(--on-brand);font-weight:700}
.pick span i{margin-left:8px;color:var(--muted);font-size:14px;font-style:normal}.pick input:checked+span i{color:inherit}
.quilts{display:grid;grid-template-columns:repeat(8,minmax(0,1fr));gap:10px 8px;align-items:start;margin-bottom:14px}
.quilts label{display:block;font-size:13px;line-height:1.25;text-align:center}
.quilts .quilt{width:100%;height:auto;aspect-ratio:1;margin-bottom:6px;background-position-y:var(--set)}
${Array.from({ length: QUILT_SETS }, (_, i) => `.quiltpart:has(#set-${i}:checked) .quilts{--set:${((i / (QUILT_SETS - 1)) * 100).toFixed(3)}%}`).join('\n')}
.quilts input:checked+.quilt{outline:3px solid var(--brand);outline-offset:2px}.quilts input:checked~b{font-weight:700}.quilts b{font-weight:400}
.pick input:focus-visible+span,.quilts input:focus-visible+.quilt{outline:3px solid var(--highlight);outline-offset:2px}
@media (forced-colors:active){.pick input:checked+span,.show input:checked{outline:3px solid}}
.acts{display:flex;flex-wrap:wrap;gap:10px 16px;align-items:center;margin:0 0 12px}.acts.loose{gap:0 28px;margin:0}
.hands{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px 32px;align-items:start}
.hands h2{font-size:24px;margin:0 0 14px}
.hands ul{display:grid;gap:14px;list-style:none;margin:0;padding:0}
.hand{background:var(--raised);border:1px solid var(--line);border-radius:8px;padding:18px 20px 12px;overflow-wrap:anywhere}
.hand.mine{border:2px solid var(--brand);padding:17px 19px 11px}
.hand h2,.hand h3{font-size:21px;margin:0 0 6px}.hand p{margin:0 0 12px}
.hand .by{display:flex;align-items:center;gap:12px;font-size:15px;color:var(--muted);padding-bottom:8px}
.hand .by b{color:var(--ink);font-size:16px}.hand .by span:last-child{line-height:1.35}
.hand .foot{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:4px 16px}.hand .foot .by{padding:0}
.small{font-size:15px;color:var(--muted)}
.talk{list-style:none;margin:0 0 24px;padding:0;display:grid;gap:14px;max-width:720px}
.talk li{display:flex;gap:12px;align-items:flex-start}
.talk .say{min-width:0;background:var(--raised);border:1px solid var(--line);border-radius:8px;padding:12px 16px}
.talk .say p{margin:0}.talk .say .meta{font-size:14px;margin:0 0 4px}
.talk li.me{flex-direction:row-reverse}.talk li.me .say{background:var(--tint);border-color:transparent}
.talks{list-style:none;margin:0;padding:0;display:grid;gap:12px;max-width:760px}
.talks a{display:flex;gap:16px;align-items:center;padding:16px;background:var(--raised);border:1px solid var(--line);border-radius:8px;color:var(--ink);text-decoration:none}
.talks a:hover{border-color:var(--muted)}.talks a>span:last-child{min-width:0;overflow-wrap:anywhere}
.talks b{display:block;font:600 19px var(--display);color:var(--brand)}
.quiet{border-top:1px solid var(--line);margin-top:20px;padding-top:8px}
.write{max-width:720px}.write label,.ahead{display:block;font-weight:700;margin-bottom:6px}.write .btn{margin-top:4px}
.write .big{font:600 24px/1.2 var(--display);color:var(--brand);margin-bottom:10px}
.search{margin:0 0 20px;max-width:560px}
.search label{display:block;font-weight:700;font-size:18px;margin:0 0 4px}
.search .hint{display:block;color:var(--muted);font-size:15px;margin:0 0 8px}
.line{display:flex;gap:10px;align-items:stretch}.line input{flex:1 1 auto;min-width:0;width:auto}.line .btn{flex:none}
input[type=search]{min-height:48px;box-sizing:border-box;padding:10px 14px;border:1px solid var(--muted);border-radius:6px;background:var(--raised);color:var(--ink);font:400 17px var(--body)}
.found{display:flex;flex-wrap:wrap;align-items:center;gap:0 20px;min-height:44px;margin:0 0 12px;color:var(--muted)}
.nobody{max-width:760px;margin-bottom:24px}.nobody p{margin:0 0 14px}
.further{margin-top:24px}
.own{margin-top:20px}.own>label{display:block;font-weight:700;margin:0 0 2px}.own .line{max-width:440px}
.used{display:flex;flex-wrap:wrap;gap:8px 10px;align-items:center;margin-top:12px}
fieldset.why{margin:16px 0 0}fieldset.why legend{margin-bottom:8px}
@media (max-width:820px){.search{max-width:none}.further .btn,.nobody .btn,.topbar .btn{width:100%;box-sizing:border-box}
.pair,.pair.form,.hands,.start{grid-template-columns:minmax(0,1fr)}.pair.form{gap:28px}.stick{position:static}
.topbar nav{width:100%}.tabs{display:flex}.tabs li{flex:1 1 auto}.tabs a{justify-content:center;width:100%;box-sizing:border-box;padding:0 8px;min-height:48px;text-align:center}
.quilts{grid-template-columns:repeat(4,minmax(0,1fr))}}
@media (max-width:420px){.person.big .top{gap:16px}.quilt.l{width:104px;height:104px}.person.big h2{font-size:30px}}
`;

const page = (pack: Pack, head: PageHead, inner: string) =>
  layout(pack, head.title, NEIGHBORS, `<main id="content"><div class="wrap">${tryingOut(pack)}${inner}</div></main>`, head, NEIGHBORS_STYLE);

/** On a tester's pages, who else can see them. No menu has the page where reports are read, so this links it. */
const tryingOut = (pack: Pack) =>
  pack.community.neighborsTrial ? `<p class="callout"><strong>You're trying this out.</strong> Only people whose role opens Neighbor cards can see it. <a href="/desk/neighbors">See what was reported</a></p>` : '';

const UP: Array<[string, string]> = [[NEIGHBORS, 'Neighbors']];
const UP_HANDS: Array<[string, string]> = [...UP, [`${NEIGHBORS}/hands`, 'Lend a hand']];
const UP_MESSAGES: Array<[string, string]> = [...UP, [`${NEIGHBORS}/messages`, 'Messages']];

/** What a page says about something that was just done. */
const said = (notice: string) => (notice ? `<div class="notice" role="status"><p>${e(notice)}</p></div>` : '');
const problem = (text: string) => (text ? `<div class="problems" role="alert"><p style="margin:0">${e(text)}</p></div>` : '');
const warn = (text: string | undefined, id = '') => (text ? `<p class="warn"${id ? ` id="${id}"` : ''}>${e(text)}</p>` : '');

/** Someone's quilt. It has a name where it stands for the person, and none beside their name in a list. */
const quilt = (pack: Pack, f: Pick<Face, 'block' | 'color'>, size = '', named = false) =>
  `<span class="quilt${size && ` ${size}`}" style="${quiltSpot(f.block, f.color)}"${named ? ` role="img" aria-label="Barn quilt: ${e(quiltName(pack, f.block, f.color))}"` : ''}></span>`;

const shortDay = (day: string) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' }).format(new Date(`${day}T00:00:00Z`));

/** The words on a card. */
function person(pack: Pack, f: Face, o: { tag?: 'h2' | 'h3'; big?: boolean; mine?: boolean; foot?: string } = {}): string {
  const { tag = 'h2', big, mine, foot = '' } = o;
  const facts = ([['likes', f.likes.length ? listed(f.likes) : ''], ['pets', f.pets], ['langs', f.langs]] as Array<[Line, string]>).filter(([, text]) => text);
  return `<article class="person${big ? ' big' : ''}${mine ? ' mine' : ''}"><div class="top">${quilt(pack, f, big ? 'l' : '', true)}<div><${tag}>${e(f.name)}</${tag}><p class="where">${e(f.where || (mine ? 'You' : 'A neighbor'))}</p></div></div><div class="rail"></div>
${f.ask ? `<p class="about"><b>${LINE_NAMES.ask}</b>${e(f.ask)}</p>` : ''}
${facts.length ? `<dl>${facts.map(([line, text]) => `<div><dt>${LINE_NAMES[line]}</dt><dd>${e(text)}</dd></div>`).join('')}</dl>` : ''}
${foot ? `<div class="foot">${foot}</div>` : ''}</article>`;
}

function tabs(here: string, unread: number, beside = ''): string {
  const all: Array<[string, string]> = [['', 'Neighbor cards'], ['/hands', 'Lend a hand'], ['/messages', 'Messages']];
  return `<div class="topbar"><nav aria-label="Neighbors"><ul class="seg tabs">${all
    .map(([href, name]) => `<li><a href="${NEIGHBORS}${href}"${href === here ? ' aria-current="page"' : ''}>${name}${href === '/messages' && unread ? `<span class="count" aria-label="${unread} new">${unread}</span>` : ''}</a></li>`)
    .join('')}</ul></nav>${beside}</div>`;
}

// ---- The cards

export interface CardsView {
  circle: Circle;
  unread: number;
  notice: string;
  /** What was searched for, and the group picked. */
  q: string;
  like: string;
  groups: Array<{ id: string; name: string }>;
  found: Face[];
  /** How many cards there are in all, before searching. */
  all: number;
  /** How many to show. */
  most: number;
}

export const STEP = 6;

/** Once there are more cards than fit in two rows, there's a way to search them. */
const WORTH_SEARCHING = 4;

const cardsHref = (q: string, like: string, n = 0) => {
  const query = new URLSearchParams({ ...(q ? { q } : {}), ...(like ? { like } : {}), ...(n ? { n: String(n) } : {}) }).toString();
  return `${NEIGHBORS}${query ? `?${query}` : ''}`;
};

/** What came down, for its owner, until they say they've read it. */
const noteBox = (card: Card | null) =>
  card?.note
    ? `<section class="callout" aria-label="A note about your card">${card.note.split('\n').map((n) => `<p>${e(n)}</p>`).join('')}<form method="post" action="${NEIGHBORS}/card"><button class="btn outline" type="submit" name="action" value="read">Got it</button></form></section>`
    : '';

function yourCard(c: Circle): string {
  const box = (title: string, text: string, link = '') => `<div class="start"><div><h2>${title}</h2><p>${text}</p></div>${link && `<a class="btn" href="${NEIGHBORS}/card">${link}</a>`}</div>`;
  if (c.stopped.has(c.me)) return box("You can't share a card or write to neighbors right now", 'Someone who checks reports turned that off for you. You can still look around, and change or delete what you wrote.', c.mine ? 'Open your card' : '');
  if (!c.mine) return box("You don't have a card, and that's fine", 'Look around as long as you like. If you make a card, a first name is enough, and you choose everything else it shows.', 'Make a card');
  if (c.held.some((h) => !h.field)) return box('Your card is hidden for now', "A neighbor reported it, and nobody sees it until someone has looked. You don't need to do anything.", 'Open your card');
  if (!c.mine.shared_at) return box('Only you can see your card', 'Share it whenever you like, or keep it to yourself.', 'Open your card');
  return '';
}

export function cardsPage(pack: Pack, v: CardsView): string {
  const narrowed = Boolean(v.q || v.like);
  const group = v.groups.find((g) => g.id === v.like)?.name;
  const n = v.found.length;
  const under = group ? ` under ${group}` : '';
  const count = v.q
    ? `${n || 'No'} ${n === 1 ? 'card' : 'cards'}${under} ${n === 1 ? 'matches' : 'match'} "${v.q}".`
    : `${n || 'No'} ${n === 1 ? 'neighbor' : 'neighbors'}${under || ' with a card'}.`;
  const chip = (id: string, name: string) => `<li><a class="chip" href="${e(cardsHref(v.q, id))}"${id === v.like ? ' aria-current="true"' : ''}>${e(name)}</a></li>`;
  const search = v.all > WORTH_SEARCHING || narrowed
    ? `<form class="search" method="get" action="${NEIGHBORS}" role="search"><label for="q">Find a neighbor</label><span class="hint" id="q-hint">Try a name, a street, a language or something they enjoy.</span>
<div class="line"><input id="q" name="q" type="search" maxlength="40" autocomplete="off" aria-describedby="q-hint" value="${e(v.q)}"><button class="btn" type="submit">Find</button></div>${v.like ? `<input type="hidden" name="like" value="${e(v.like)}">` : ''}</form>
${v.groups.length ? `<nav class="narrow" aria-label="Show neighbors who enjoy"><ul class="chips">${chip('', 'Everyone')}${v.groups.map((g) => chip(g.id, g.name)).join('')}</ul></nav>` : ''}`
    : '';
  const shown = v.found.slice(0, v.most);
  const left = n - shown.length;
  const next = v.found[v.most];
  const cards = shown.map((f) => {
    const mine = f.person === v.circle.me;
    const foot = mine
      ? `<a class="link" href="${NEIGHBORS}/card">Change your card</a>`
      : `<a class="link" href="${NEIGHBORS}/c/${f.id}">${v.circle.hid.has(f.person) ? 'Open' : 'Say hello to'} ${e(f.name)}${v.circle.hid.has(f.person) ? "'s card" : ''}</a>`;
    return `<li id="card-${f.id}">${person(pack, f, { mine, foot })}</li>`;
  });
  const nobody = narrowed
    ? `<div class="card nobody"><p>Someone may still know. You could ask everyone at once in Lend a hand.</p><a class="btn outline" href="${NEIGHBORS}/hands/new">Ask the neighborhood</a></div>`
    : '<div class="card nobody"><p style="margin:0">Yours could be the first.</p></div>';
  return page(pack, { title: 'Neighbors', intro: e(pack.community.neighbors?.intro || INTRO) }, `${tabs('', v.unread)}
${said(v.notice)}${noteBox(v.circle.mine)}${yourCard(v.circle)}
<details class="safe"><summary>Who can see these cards?</summary>
<ul><li>Only neighbors who are signed in and linked to a home here. The public, search engines and AI helpers can't.</li>
<li>A card never shows an email, a phone number or a house number. Messages go through this site.</li>
<li>Nothing here is used for rules, violations or dues.</li>
<li>You can report a card or one line on it, hide yours from one person, or delete yours at any time.</li>
<li>Search finds only what a card shows. A line you've hidden never turns up.</li></ul></details>
${search}
<p class="found" role="status">${e(count)}${narrowed ? `<a class="link" href="${NEIGHBORS}">Show everyone</a>` : ''}</p>
${n ? `<ul class="people">${cards.join('')}</ul>` : nobody}
${left > 0 ? `<div class="further"><a class="btn outline" href="${e(cardsHref(v.q, v.like, v.most + STEP))}#card-${next.id}">Show ${Math.min(STEP, left)} more</a></div>` : ''}`);
}

// ---- Your own card

export interface EditView {
  card: Card | null;
  text: CardText;
  places: Array<{ value: string; label: string }>;
  /** What the card would look like to others. */
  preview: Face;
  problem: string;
  problems: Partial<Record<'name' | Line, string>>;
  own: { typed: string; problem: string; note: string };
  /** Words the app offers as someone types. */
  offers: string[];
  /** The words to pick from: the app's own, without any that aren't allowed here. */
  enjoy: string[];
  /** Words other cards have, with how many. */
  used: Array<{ word: string; cards: number }>;
  held: Circle['held'];
  stopped: boolean;
}

const CARD = `${NEIGHBORS}/card`;

/** The switch beside a line, and what stands in its place while the line is blank. */
const showSwitch = (t: CardText, line: Line) =>
  `<input type="hidden" name="has_${line}" value="1"><label class="show"><input type="checkbox" name="show_${line}" value="1"${t.off.includes(line) ? '' : ' checked'}><span class="sr">${LINE_NAMES[line]}:</span><span class="yes">Showing</span><span class="no">Hidden</span></label><span class="blank">Blank, so it won't show</span>`;

/** A row of choices where one or more can be on. */
const pick = (type: 'radio' | 'checkbox', name: string, value: string, label: string, on: boolean, id = '', more = '') =>
  `<label class="pick"><input type="${type}" name="${name}" value="${e(value)}"${id ? ` id="${id}"` : ''}${on ? ' checked' : ''}><span>${e(label)}${more}</span></label>`;

export function editPage(pack: Pack, v: EditView): string {
  const t = v.text;
  const shared = Boolean(v.card?.shared_at);
  const heldNote = (line: Line) => v.held.filter((h) => h.field === line).map((h) => warn(line === 'likes' ? `"${capital(h.text)}" is hidden from everyone while someone checks a report about it.` : t[line] === h.text ? 'This line is hidden from everyone while someone checks a report about it.' : '')).join('');
  const textLine = (line: 'ask' | 'pets' | 'langs', label: string, hint: string) => {
    const described = [hint && `${line}-hint`, v.problems[line] && `${line}-problem`].filter(Boolean).join(' ');
    return `<div class="part"><div class="fhead"><label class="q" for="${line}">${label}</label>${showSwitch(t, line)}</div>${hint ? `<span class="hint" id="${line}-hint">${hint}</span>` : ''}
<input id="${line}" name="${line}" type="text" maxlength="${CARD_MAX[line]}" autocomplete="off" placeholder=" "${described ? ` aria-describedby="${described}"` : ''} value="${e(t[line])}">${warn(v.problems[line], `${line}-problem`)}${heldNote(line)}</div>`;
  };
  const own = t.likes.filter((l) => !v.enjoy.includes(l));
  const used = v.used.filter((u) => !t.likes.some((l) => l.toLowerCase() === u.word.toLowerCase()));
  const canShare = !v.stopped;
  const buttons = shared
    ? '<button class="btn" type="submit" name="action" value="share">Save changes</button><button class="btn outline" type="submit" name="action" value="hide">Hide my card</button>'
    : `${canShare ? '<button class="btn" type="submit" name="action" value="share">Share my card</button>' : ''}<button class="btn outline" type="submit" name="action" value="hide">Save it, but keep it hidden</button>`;
  return page(pack, { title: 'Your card', intro: 'Every line starts blank. Fill in what you like, and nothing shows until you share it.', up: UP }, `${noteBox(v.card)}${problem(v.problem)}${v.held.some((h) => !h.field) ? '<p class="callout">A neighbor reported this card, and nobody sees it until someone has looked.</p>' : ''}
<form class="pair form" method="post" action="${CARD}"><div>
<div class="part"><div class="fhead"><label class="q" for="name">What should neighbors call you?</label></div><span class="hint" id="name-hint">A first name or a nickname. Leave out your last name.</span>
<input id="name" name="name" type="text" maxlength="${CARD_MAX.name}" autocomplete="off" aria-describedby="name-hint${v.problems.name ? ' name-problem' : ''}" value="${e(t.name)}">${warn(v.problems.name, 'name-problem')}</div>

<fieldset class="part quiltpart" style="--set:${((t.color / (QUILT_SETS - 1)) * 100).toFixed(3)}%"><legend class="q">Pick a barn quilt</legend><span class="hint">It stands in for a photo, so nobody needs one.</span>
<div class="quilts">${QUILTS.map((name, i) => `<label><input type="radio" name="block" value="${i}"${t.block === i ? ' checked' : ''}><span class="quilt" style="background-position-x:${((i / (QUILTS.length - 1)) * 100).toFixed(3)}%"></span><b>${e(name)}</b></label>`).join('')}</div>
<div class="picks" role="group" aria-label="Its colors">${quiltColors(pack).map((c, i) => pick('radio', 'color', String(i), c.name, t.color === i, `set-${i}`)).join('')}</div></fieldset>

<fieldset class="part"><legend class="q">Where in the neighborhood?</legend><span class="hint">Your house number never shows.</span>
<div class="picks">${pick('radio', 'place', '', 'Leave it out', !t.place)}${v.places.map((p) => pick('radio', 'place', p.value, p.value.startsWith('type:') ? `Just "${p.label.toLowerCase()}"` : p.label, t.place === p.value)).join('')}</div></fieldset>

${textLine('ask', 'Ask me about…', "Something you'd happily talk about over a fence.")}

<div class="part enjoy" id="enjoy" role="group" aria-labelledby="enjoy-name"><div class="fhead"><span class="q" id="enjoy-name">Things you enjoy</span>${showSwitch(t, 'likes')}</div>
<div class="picks" style="padding-top:6px">${v.enjoy.map((l) => pick('checkbox', 'likes', l, l, t.likes.includes(l))).join('')}${own.map((l) => pick('checkbox', 'likes', l, capital(l), true)).join('')}</div>${warn(v.problems.likes)}${heldNote('likes')}
<div class="own" id="own-words"><label for="own">Add your own</label><span class="hint" id="own-hint">A word or two, up to ${OWN_MOST} of them.</span>
<div class="line"><input id="own" name="own" type="text" list="offers" maxlength="${OWN_MAX}" autocomplete="off" autocapitalize="none" aria-describedby="own-hint${v.own.problem ? ' own-problem' : ''}" value="${e(v.own.typed)}"><button class="btn outline" type="submit" name="action" value="add" formaction="${CARD}#own-words">Add</button></div>
<datalist id="offers">${v.offers.map((o) => `<option value="${e(capital(o))}"></option>`).join('')}</datalist>${warn(v.own.problem, 'own-problem')}${v.own.note ? `<p class="small" role="status" style="margin:10px 0 0">${e(v.own.note)}</p>` : ''}
${used.length ? `<div class="used" role="group" aria-label="Words neighbors already use"><span class="small">Neighbors already use</span>${used.map((u) => pick('checkbox', 'likes', u.word, capital(u.word), false, '', `<i>${u.cards}</i>`)).join('')}</div>` : ''}</div></div>

${textLine('pets', 'Pets', 'Handy when one turns up on the wrong porch.')}
${textLine('langs', 'Languages you speak', '')}
<p class="small">Please leave out children's names and dates when you'll be away.</p>
</div>
<div class="stick" id="preview"><h2>What neighbors will see</h2>
${anyWords(t) ? `<div style="margin-bottom:12px">${person(pack, v.preview, { tag: 'h3' })}</div>` : '<div class="card"><p style="margin:0">Nothing yet. Your card is blank, and nobody can see it.</p></div>'}
<p><button class="link" type="submit" name="action" value="preview" formaction="${CARD}#preview">Show my latest changes here</button></p>
<div class="acts">${buttons}</div>
<p class="small">Only signed-in neighbors can see a shared card. It never says what you left out.</p>
${v.card ? `<a class="link" href="${CARD}/delete">Delete my card</a>` : ''}</div></form>`);
}

export function deletePage(pack: Pack, card: Card): string {
  return page(pack, { title: 'Delete your card?', intro: 'You can also hide it and come back later.', up: [...UP, [CARD, 'Your card']] }, `<div class="prose">
<p>These come off the site right away:</p>
<ul><li>your card and everything on it</li><li>your offers and asks in Lend a hand</li><li>your messages with neighbors, for them too</li></ul>
<p>Your sign-in, your home page and your requests to the association stay as they are. You can make a new card whenever you like.</p>
<div class="acts" style="margin-top:24px"><form method="post" action="${CARD}/delete"><button class="btn" type="submit">Delete my card</button></form>${card.shared_at ? `<form method="post" action="${CARD}"><button class="btn outline" type="submit" name="action" value="just-hide">Hide it instead</button></form>` : ''}</div>
<p class="small">Hiding keeps what you wrote, where only you can see it. If a neighbor has reported something you wrote, whoever checks it keeps a copy until they've looked. A backup of the site can hold what you deleted until that backup is deleted too.</p>
<a class="link" href="${CARD}">Go back to my card</a></div>`);
}

// ---- Writing to someone

export interface Draft {
  text: string;
  /** A first name, for someone who has none here yet. */
  name: string;
  problem: string;
  /** A reminder about what the message says. They can send it anyway. */
  doubt: string;
}
export const EMPTY: Draft = { text: '', name: '', problem: '', doubt: '' };

/** The question about a name, for someone who has no card and wants to write or post. */
const nameField = (c: Circle, name: string) =>
  c.mine?.name
    ? ''
    : `<div class="part"><div class="fhead"><label class="q" for="name">What should neighbors call you?</label></div><span class="hint" id="name-hint">A first name or a nickname. This doesn't put up a card.</span><input id="name" name="name" type="text" maxlength="${CARD_MAX.name}" autocomplete="off" required aria-describedby="name-hint" value="${e(name)}"></div>`;

/** The box for a message, or why there isn't one. */
function writeBox(c: Circle, to: Face, action: string, d: Draft, label: string, send: string, after: string, closed = false, big = false): string {
  const can = mayWrite(c, to.person, closed);
  if (can === 'hid') return `<div class="card"><p>You've hidden your card from ${e(to.name)}, so neither of you can write to the other.</p><form method="post" action="${action}"><button class="btn outline" type="submit" name="action" value="unhide">Take that back</button></form></div>`;
  if (c.stopped.has(c.me)) return `<div class="card"><p style="margin:0">You can't write to neighbors right now.</p></div>`;
  if (can === 'no') return `<div class="card"><p style="margin:0">${e(to.name)} isn't taking messages right now.</p></div>`;
  return `${problem(d.problem)}<form class="write" method="post" action="${action}">${nameField(c, d.name)}
<label for="text"${big ? ' class="big"' : ''}>${label}</label><textarea id="text" name="text" maxlength="${MESSAGE_MAX}" required${d.doubt ? ' aria-describedby="doubt"' : ''}>${e(d.text)}</textarea>
${warn(d.doubt, 'doubt')}
<p class="small" style="margin:10px 0 16px">${after}</p>
<div class="acts"><button class="btn" type="submit" name="action" value="send">${send}</button>${d.doubt ? '<button class="btn outline" type="submit" name="action" value="send-anyway">Send it anyway</button>' : ''}</div></form>`;
}

/** Ways to start a message, for someone who isn't sure how. */
const you = (text: string) => text.replace(/\bI['’]m\b/g, "you're").replace(/\bI am\b/g, 'you are').replace(/\bmy\b/gi, 'your').replace(/\bI\b/g, 'you').replace(/[.!?]+$/, '');
export const OPENERS: Record<string, { name: string; text: (f: Face) => string; when?: (f: Face) => boolean }> = {
  hi: { name: 'Just saying hi', text: (f) => `Hi ${f.name}! I live nearby and wanted to say hello.` },
  about: { name: 'Ask about it', text: (f) => `Hi ${f.name}! I saw your card. Could I ask you about ${you(f.ask)}?`, when: (f) => Boolean(f.ask) },
  new: { name: "I'm new here", text: (f) => `Hi ${f.name}! I just moved in and I'm getting to know the neighborhood.` },
};

export function personPage(pack: Pack, c: Circle, f: Face, d: Draft, notice: string, talk: Talk | null): string {
  const here = `${NEIGHBORS}/c/${f.id}`;
  const ways = Object.entries(OPENERS).filter(([, o]) => !o.when || o.when(f));
  const can = mayWrite(c, f.person, Boolean(talk?.closed_at)) === 'ok';
  return page(pack, { title: `Say hello to ${f.name}`, intro: 'A short note is plenty.', up: UP }, `${said(notice)}<div class="pair"><div>${person(pack, f, { big: true })}</div><div>
${can && !talk ? `<p id="ways" class="ahead">Not sure how to start?</p><div class="picks" role="group" aria-labelledby="ways" style="margin-bottom:20px">${ways.map(([id, o]) => `<a class="pick" href="${here}?say=${id}#text"><span>${e(o.name)}</span></a>`).join('')}</div>` : ''}
${talk ? `<p><a href="${NEIGHBORS}/messages/${talk.id}">You and ${e(f.name)} have written before</a></p>` : ''}
${writeBox(c, f, here, d, `Your message to ${e(f.name)}`, 'Send hello', `${e(f.name)} sees your first name and this message, not your email address. You won't see theirs either.`, Boolean(talk?.closed_at))}
<div class="quiet"><div class="acts loose">${c.hid.has(f.person) ? '' : `<form method="post" action="${here}"><button class="link" type="submit" name="action" value="hide">Hide my card from ${e(f.name)}</button></form>`}<a class="link" href="${here}/report">Report this card</a></div></div>
</div></div>`);
}

// ---- Reporting something

export interface ReportView {
  title: string;
  up: Array<[string, string]>;
  action: string;
  back: string;
  /** The parts to choose from, or none when there is one thing. */
  parts: Array<{ value: string; label: string }>;
  /** What happens to it. */
  what: string;
  problem: string;
  /** For a conversation: a name for the box that stops messages too. */
  stop: string;
  /** What is being reported, drawn as it is on its page. */
  shown: string;
}

export function reportPage(pack: Pack, v: ReportView): string {
  const form = `${problem(v.problem)}<form method="post" action="${v.action}" class="card">
${v.parts.length ? `<fieldset class="why"><legend>Which part?</legend><div class="picks">${v.parts.map((p, i) => pick('radio', 'part', p.value, p.label, !i)).join('')}</div></fieldset>` : ''}
<fieldset class="why"><legend>What's wrong with it?</legend><div class="picks">${WHYS.map((w, i) => pick('radio', 'why', String(i), w, !i)).join('')}</div></fieldset>
<p style="margin:20px 0 16px">${e(v.what)}</p>
${v.stop ? `<label class="radio" style="margin-bottom:12px"><input type="checkbox" name="stop" value="1" checked> <span>${e(v.stop)}</span></label>` : ''}
<div class="acts" style="margin:0"><button class="btn" type="submit">Send report</button><a class="btn outline" href="${v.back}">Never mind</a></div></form>`;
  return page(pack, { title: v.title, intro: "Something not right? Tell us and we'll look.", up: v.up }, v.shown ? `<div class="pair"><div>${v.shown}</div><div>${form}</div></div>` : `<div style="max-width:720px">${form}</div>`);
}

export const cardShown = (pack: Pack, f: Face): string => person(pack, f, { big: true });

// ---- Lend a hand

const KIND_WORDS: Record<PostKind, string> = { ask: 'Could use a hand', offer: 'Can lend a hand' };

const by = (pack: Pack, f: Face, until: string) =>
  `<div class="by">${quilt(pack, f, 's')}<span><b>${e(f.name)}</b><br>${e([f.where, until && `until ${shortDay(until)}`].filter(Boolean).join(' · '))}</span></div>`;

const postText = (p: PostText, tag: 'h2' | 'h3') => `<${tag}>${e(p.title)}</${tag}>${p.more ? `<p class="pre">${e(p.more)}</p>` : ''}`;
export const postShown = (pack: Pack, c: Circle, p: Post): string => `<div class="hand"><p class="label">${KIND_WORDS[p.kind]}</p>${postText(p, 'h2')}${by(pack, faceOf(c, p.person_id), p.until)}</div>`;

export function handsPage(pack: Pack, c: Circle, v: { posts: Post[]; all: number; q: string; unread: number; notice: string }): string {
  const row = (p: Post) => {
    const f = faceOf(c, p.person_id);
    const mine = p.person_id === c.me;
    const act = mine
      ? `<form method="post" action="${NEIGHBORS}/hands/${p.id}"><button class="link" type="submit" name="action" value="down">Take it down<span class="sr">: ${e(p.title)}</span></button></form>`
      : `<a class="link" href="${NEIGHBORS}/hands/${p.id}">${p.kind === 'ask' ? 'Offer to help' : `Ask ${e(f.name)}`}<span class="sr">: ${e(p.title)}</span></a>`;
    return `<li class="hand${mine ? ' mine' : ''}">${postText(p, 'h3')}<div class="foot">${by(pack, f, p.until)}${act}</div></li>`;
  };
  const side = (kind: PostKind) => {
    const some = v.posts.filter((p) => p.kind === kind);
    return some.length ? `<section aria-labelledby="h-${kind}"><h2 id="h-${kind}">${KIND_WORDS[kind]}</h2><ul>${some.map(row).join('')}</ul></section>` : '';
  };
  const n = v.posts.length;
  const search = v.all > WORTH_SEARCHING || v.q
    ? `<form class="search" method="get" action="${NEIGHBORS}/hands" role="search"><label for="q">Find an offer or an ask</label><div class="line"><input id="q" name="q" type="search" maxlength="40" autocomplete="off" value="${e(v.q)}"><button class="btn" type="submit">Find</button></div></form>`
    : '';
  return page(pack, { title: 'Lend a hand', intro: 'Ladders, rides, snow shovels and good advice, from one neighbor to another.', up: UP }, `${tabs('/hands', v.unread, c.stopped.has(c.me) ? '' : `<a class="btn" href="${NEIGHBORS}/hands/new">Post an offer or an ask</a>`)}
${said(v.notice)}${search}
${v.q ? `<p class="found" role="status">${n || 'No'} ${n === 1 ? 'post matches' : 'posts match'} "${e(v.q)}".<a class="link" href="${NEIGHBORS}/hands">Show everything</a></p>` : ''}
${n ? `<div class="hands">${side('ask')}${side('offer')}</div>` : `<div class="card nobody"><p>${v.q ? 'You could be the first to ask.' : 'Nothing is up right now. You could be the first.'}</p><a class="btn outline" href="${NEIGHBORS}/hands/new">Ask the neighborhood</a></div>`}
<div class="contact" style="margin-top:32px"><p style="margin:0;max-width:820px"><strong>Neighbor to neighbor, and always free.</strong> The association doesn't arrange, check or insure any of this, so please use your own judgment. Each post comes down by itself after its last day.</p></div>`);
}

export interface PostView {
  text: PostText;
  span: number;
  until: string;
  name: string;
  problem: string;
  warn: string;
  /** The association may look after what it's about. */
  ours: boolean;
}

export function postPage(pack: Pack, c: Circle, v: PostView): string {
  const me: Face = { ...faceOf(c, c.me), name: c.mine?.name || v.name || 'You' };
  const here = `${NEIGHBORS}/hands/new`;
  return page(pack, { title: 'Post an offer or an ask', intro: 'Small things are the best things to ask for.', up: UP_HANDS }, `${problem(v.problem)}<form class="pair form" method="post" action="${here}"><div>
<fieldset class="part"><legend class="sr">Offer or ask</legend><div class="picks">${pick('radio', 'kind', 'ask', 'I could use a hand', v.text.kind === 'ask')}${pick('radio', 'kind', 'offer', 'I can lend a hand', v.text.kind === 'offer')}</div></fieldset>
<div class="part"><div class="fhead"><label class="q" for="title">What is it?</label></div><span class="hint" id="title-hint">A few words, such as "Borrow a tile saw" or "Dog walks at lunchtime."</span><input id="title" name="title" type="text" maxlength="${POST_MAX.title}" autocomplete="off" required aria-describedby="title-hint" value="${e(v.text.title)}"></div>
<div class="part"><div class="fhead"><label class="q" for="more">Anything that helps</label></div><span class="hint" id="more-hint">How big a job, or when you'd want it back.</span><textarea id="more" name="more" maxlength="${POST_MAX.more}" style="min-height:110px" aria-describedby="more-hint">${e(v.text.more)}</textarea>
${warn(v.warn)}${v.ours ? '<p class="warn">The association may look after that. Check <a href="/explorer">Who fixes this?</a> before a neighbor gets the ladder out.</p>' : ''}</div>
<fieldset class="part"><legend class="q">How long should it stay up?</legend><div class="picks">${Object.entries(SPANS).map(([days, name]) => pick('radio', 'span', days, name, Number(days) === v.span)).join('')}</div></fieldset>
${nameField(c, v.name)}</div>
<div class="stick" id="preview"><h2>How it will look</h2><div class="hand" style="margin-bottom:12px"><h3>${e(v.text.title || 'Your title goes here')}</h3>${v.text.more ? `<p class="pre">${e(v.text.more)}</p>` : ''}${by(pack, me, v.until)}</div>
<p><button class="link" type="submit" name="action" value="preview" formaction="${here}#preview" formnovalidate>Show my latest changes here</button></p>
<div class="acts"><button class="btn" type="submit" name="action" value="${v.ours ? 'post-anyway' : 'post'}">${v.ours ? 'Post it anyway' : 'Post it'}</button><a class="btn outline" href="${NEIGHBORS}/hands">Never mind</a></div>
<p class="small">Neighbors answer through this site. You can take it down whenever you like.</p></div></form>`);
}

export function handPage(pack: Pack, c: Circle, p: Post, d: Draft, closed: boolean): string {
  const f = faceOf(c, p.person_id);
  const here = `${NEIGHBORS}/hands/${p.id}`;
  const ask = p.kind === 'ask';
  if (p.person_id === c.me) {
    return page(pack, { title: 'Your post', up: UP_HANDS }, `<div class="pair"><div>${postShown(pack, c, p)}</div><div><form method="post" action="${here}"><button class="btn outline" type="submit" name="action" value="down">Take it down</button></form></div></div>`);
  }
  return page(pack, { title: ask ? 'Offer to help' : `Ask ${f.name}`, intro: e(ask ? `${f.name} could use a hand.` : `${f.name} can lend a hand.`), up: UP_HANDS }, `<div class="pair"><div>${postShown(pack, c, p)}</div><div>
${writeBox(c, f, here, d, `Write to ${e(f.name)}`, 'Send', `${e(f.name)} sees your first name and this message, not your email address.`, closed, true)}
<div class="quiet"><a class="link" href="${here}/report">Report this post</a></div></div></div>`);
}

// ---- Messages

export function messagesPage(pack: Pack, c: Circle, talks: TalkLine[], notice: string): string {
  const row = (t: TalkLine) => {
    const f = faceOf(c, otherOf(t, c.me));
    return `<li><a href="${NEIGHBORS}/messages/${t.id}">${quilt(pack, f, 's')}<span><b>${e(f.name)}${t.unread ? ` <span class="count">${t.unread} new</span>` : ''}</b>${e(t.last.length > 140 ? `${t.last.slice(0, 139).trimEnd()}…` : t.last)}</span></a></li>`;
  };
  const hid = [...c.hid].map((p) => faceOf(c, p)).filter((f) => f.id);
  return page(pack, { title: 'Messages', intro: "Only you and the neighbor you're writing to can read these, unless one of you reports them.", up: UP }, `${tabs('/messages', talks.reduce((n, t) => n + t.unread, 0))}
${said(notice)}
${talks.length ? `<ul class="talks">${talks.map(row).join('')}</ul>` : '<div class="card" style="max-width:760px"><p style="margin:0">No messages yet. When you say hello or answer a post, the conversation shows up here.</p></div>'}
${hid.length ? `<section style="margin-top:32px;max-width:760px" aria-labelledby="h-hid"><h2 id="h-hid" style="font-size:22px">People you've hidden your card from</h2><p class="small">They can't see your card or write to you. We don't tell them.</p><ul style="list-style:none;padding:0;margin:0">${hid.map((f) => `<li><form class="inline-form" method="post" action="${NEIGHBORS}/messages"><input type="hidden" name="who" value="${f.id}"><strong>${e(f.name)}</strong><button class="link" type="submit" name="action" value="unhide">Take that back<span class="sr"> for ${e(f.name)}</span></button></form></li>`).join('')}</ul></section>` : ''}`);
}

export function talkPage(pack: Pack, c: Circle, talk: Talk, messages: Message[], d: Draft, notice: string, when: (at: string) => string, more: { earlier: boolean; later: boolean }): string {
  const f = faceOf(c, otherOf(talk, c.me));
  const here = `${NEIGHBORS}/messages/${talk.id}`;
  const line = (m: Message) => {
    const mine = m.from_id === c.me;
    return `<li class="${mine ? 'me' : 'them'}" id="m-${m.id}">${quilt(pack, faceOf(c, m.from_id), 's')}<div class="say"><p class="meta">${mine ? 'You' : e(f.name)}, ${e(when(m.at))}${m.about ? `<br>About "${e(m.about)}"` : ''}</p><p class="pre">${e(m.body)}</p></div></li>`;
  };
  const names = e(f.name);
  return page(pack, { title: `You and ${f.name}`, up: UP_MESSAGES }, `${said(notice)}${more.earlier ? `<p><a class="link" href="${here}?before=${messages[0].id}">Earlier messages</a></p>` : ''}<ul class="talk">${messages.map(line).join('')}</ul>${more.later ? `<p><a class="link" href="${here}">Newest messages</a></p>` : ''}
<div style="max-width:720px">${writeBox(c, f, here, d, 'Write back', 'Send', `${names} gets an email with a link to this page, not what you wrote. Neither of you sees the other's address.`, Boolean(talk.closed_at))}
<div class="quiet"><div class="acts loose">${c.hid.has(f.person) ? '' : `<form method="post" action="${here}"><button class="link" type="submit" name="action" value="hide">Stop messages from ${names}</button></form>`}<a class="link" href="${here}/report">Report this conversation</a></div></div></div>`);
}

// ---- Not for this person yet

/** For someone signed in whose home nobody has linked. */
export function noHomePage(pack: Pack, hasCard: boolean): string {
  return page(pack, { title: 'Neighbors', intro: e(pack.community.neighbors?.intro || INTRO) }, `<div class="card" style="max-width:760px"><h2 style="font-size:22px">This opens once your home is linked</h2><p>Neighbor cards are only for people who live here or own a home here. The manager links your sign-in to your home, and then you can look around.</p><p style="margin:0"><a class="btn" href="/me">Go to your home page</a></p></div>${hasCard ? `<p>You have a card from before. Nobody can see it. <a href="${CARD}/delete">Delete it</a></p>` : ''}`);
}

/** The box on "Your home". */
export const homeBox = (pack: Pack, unread: number): string =>
  `<section class="card" aria-labelledby="h-neighbors"><h2 id="h-neighbors" style="font-size:24px">Neighbors</h2><p>${unread ? `You have ${unread} new ${unread === 1 ? 'message' : 'messages'} from neighbors.` : 'Say hello to the people next door, or ask for a hand. All of it is optional.'}${pack.community.neighborsTrial ? " You're trying this out, and your neighbors can't see it yet." : ''}</p><p style="margin:0"><a href="${NEIGHBORS}${unread ? '/messages' : ''}">${unread ? 'Read your messages' : 'See neighbor cards'}</a></p></section>`;

