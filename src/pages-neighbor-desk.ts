// "Cards to check": the page for whoever looks at what neighbors report (docs/neighbors.md).

import type { Pack } from './types.ts';
import type { Case, Stop, Words } from './neighbors.ts';
import { LINE_NAMES, saidIn } from './neighbors.ts';
import { capital } from './neighbor-words.ts';
import { escapeHtml as e } from './markdown.ts';
import { deskHead } from './pages-forms.ts';
import { layout } from './render.ts';

export const DESK_NEIGHBORS = '/desk/neighbors';

const STYLE = `
.link{display:inline-block;min-height:44px;padding:10px 0;border:0;background:none;color:var(--accent);font:700 16px/1.4 var(--body);text-decoration:underline;cursor:pointer;text-align:left}
.link:hover{color:var(--ink)}
.checks{display:grid;gap:36px;max-width:860px;margin-top:24px}.checks h2{font-size:24px;margin:0 0 12px}
.cases,.words{list-style:none;margin:0;padding:0;display:grid;gap:14px}
.cases>li{background:var(--raised);border:1px solid var(--line);border-radius:8px;padding:18px 20px 12px;overflow-wrap:anywhere}
.cases h3{font-size:21px;margin:0 0 6px}.cases p{margin:0 0 12px}
.cases ul{list-style:none;margin:0 0 12px;padding:0 0 0 14px;border-left:4px solid var(--line);max-height:420px;overflow-y:auto}.cases ul p{margin:0 0 10px}
.small{font-size:15px;color:var(--muted)}
.acts{display:flex;flex-wrap:wrap;gap:4px 16px;align-items:center;margin:0}
.words{gap:0;border-top:1px solid var(--line)}
.words li{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:0 24px;padding:8px 0;border-bottom:1px solid var(--line);overflow-wrap:anywhere}
.words .w{color:var(--muted)}.words .w b{margin-right:10px;font-size:18px;color:var(--ink)}.words .acts{gap:0 24px}
`;

export interface DeskView {
  cases: Case[];
  /** New words on cards, and the names on those cards. */
  fresh: Array<{ word: string; names: string[] }>;
  words: Words;
  stopped: Stop[];
  notice: string;
  canAct: boolean;
  /** Who is checking, when they have a card of their own. */
  me: string;
  /** Whether anyone gets an email when something is reported. */
  someoneHears: boolean;
  when: (at: string) => string;
}

const heading = (c: Case): string => {
  const whose = `${e(c.about[0].name)}'s`;
  if (c.kind === 'card') return `${whose} whole card`;
  if (c.kind === 'line') return `On ${whose} card, under ${c.field ? LINE_NAMES[c.field] : ''}`;
  return c.kind === 'post' ? `${whose} post in Lend a hand` : `A conversation with ${c.about.map((p) => e(p.name)).join(' and ')}`;
};

function words(c: Case, when: DeskView['when']): string {
  if (c.kind === 'line') return `<h3>${e(capital(c.text))}</h3>`;
  const [first, ...rest] = c.kind === 'talk' ? [] : c.text.split('\n');
  if (c.kind !== 'talk') return `<h3>${e(first || '')}</h3>${rest.length ? `<p class="pre">${e(rest.join('\n'))}</p>` : ''}`;
  return `<h3>What they wrote</h3><ul tabindex="0" aria-label="The conversation">${saidIn(c.text).map((s) => `<li><p class="meta" style="margin:0">${e(s.who)}, ${e(when(s.at))}</p><p class="pre">${e(s.text)}</p></li>`).join('')}</ul>`;
}

const OFF: Record<Case['kind'], string> = { card: 'Take the card down', line: 'Take it off the card', post: 'Take the post down', talk: 'Close the conversation' };

function caseRow(c: Case, v: DeskView): string {
  const why = [...new Set(c.whys)].map((w) => `"${e(w)}."`).join(' and ');
  const who = c.whys.length === 1 ? 'A neighbor' : `${c.whys.length} reports`;
  const state = c.kind === 'talk'
    ? "It's as they left it. Closing it means neither can write to the other. They read only that the other isn't taking messages."
    : c.hidden
      ? 'Hidden from everyone while it waits for you.'
      : 'Still showing. Someone looked at this before and put it back, or one person reported a lot in a day.';
  const send = (value: string, label: string, cls: string) => `<button class="${cls}" type="submit" name="action" value="${value}">${label}</button>`;
  const canStop = c.about.map((p, i) => ({ ...p, action: i ? 'stop-other' : 'stop' })).filter((p) => !v.stopped.some((s) => s.person_id === p.person));
  const acts = c.about.some((p) => p.person === v.me)
    ? '<p><strong>This one is about you, so someone else has to settle it.</strong></p>'
    : v.canAct
    ? `<form class="acts" method="post" action="${DESK_NEIGHBORS}"><input type="hidden" name="report" value="${c.id}">${send('off', OFF[c.kind], 'btn')}${send('back', c.kind === 'talk' ? 'Leave it open' : c.hidden ? 'Put it back' : 'Leave it up', 'btn outline')}${c.kind === 'line' && c.field === 'likes' ? send('ban', "Take it off and don't allow it again", 'link') : ''}${canStop.map((p) => send(p.action, `Stop ${e(p.name)} from sharing or writing`, 'link')).join('')}</form>`
    : '';
  return `<li><p class="label">${heading(c)}</p>${words(c, v.when)}<p>${who} said: ${why}</p><p class="small">${state} Whoever reported it isn't named here. Reported ${e(v.when(c.at))}.</p>${acts}</li>`;
}

export function neighborDesk(pack: Pack, v: DeskView): string {
  const wordForm = (word: string, buttons: Array<[value: string, label: string, spoken: string]>) =>
    v.canAct
      ? `<form class="acts" method="post" action="${DESK_NEIGHBORS}"><input type="hidden" name="word" value="${e(word)}">${buttons.map(([value, label, spoken]) => `<button class="link" type="submit" name="action" value="${value}" aria-label="${e(spoken)}">${label}</button>`).join('')}</form>`
      : '';
  const on = (names: string[]) => (names.length === 1 ? `on ${names[0]}'s card` : `on ${names.length} cards`);
  const fresh = v.fresh.map((w) => `<li><span class="w"><b>${e(capital(w.word))}</b>${e(on(w.names))}</span>${wordForm(w.word, [['list', 'Add to the list', `Add to the list: ${w.word}`], ['leave', 'Leave it on the card', `Leave it on the card: ${w.word}`], ['block', "Don't allow it", `Don't allow it: ${w.word}`]])}</li>`);
  const blocked = v.words.blocked.map((w) => `<li><span class="w"><b>${e(capital(w))}</b></span>${wordForm(w, [['allow', 'Allow it again', `Allow it again: ${w}`]])}</li>`);
  const stopped = v.stopped.map((s) => `<li><span class="w"><b>${e(s.name)}</b>since ${e(v.when(s.at))}</span>${v.canAct ? `<form class="acts" method="post" action="${DESK_NEIGHBORS}"><input type="hidden" name="person" value="${e(s.person_id)}"><button class="link" type="submit" name="action" value="let-back" aria-label="Let ${e(s.name)} share and write again">Let them share and write again</button></form>` : ''}</li>`);
  return layout(pack, 'Cards to check · Staff desk', '/desk', `<main id="content"><div class="wrap">${deskHead('Cards to check')}
<p style="max-width:780px">For whoever looks at what neighbors report. Other neighbors never see this page. What you read here is for keeping the cards friendly, not for rules, violations or dues.</p>
${pack.community.neighborsTrial ? `<p class="callout"><strong>This is a trial.</strong> Only people whose role opens Neighbor cards can see the cards or this page. <a href="/neighbors">Back to the cards</a></p>` : ''}
${v.notice ? `<p role="status" class="callout">${e(v.notice)}</p>` : ''}
<div class="checks">
<section aria-labelledby="h-reported"><h2 id="h-reported">Reported</h2>
${v.someoneHears ? '' : '<p class="small">Nobody gets an email when something is reported, so look in here now and then. On <strong>Accounts</strong>, a role that opens Neighbor cards and the box for emails turn that on.</p>'}
${v.cases.length ? `<ul class="cases">${v.cases.map((c) => caseRow(c, v)).join('')}</ul>` : '<div class="card"><p style="margin:0">Nothing to check. When a neighbor reports something, it shows up here.</p></div>'}</section>
<section aria-labelledby="h-words"><h2 id="h-words">New words on cards</h2>
<p class="small">Neighbors typed these themselves, and they show on those cards now. Add one to the list, and the app offers it to everyone who starts typing it.</p>
${fresh.length ? `<ul class="words">${fresh.join('')}</ul>` : '<div class="card"><p style="margin:0">No new words.</p></div>'}</section>
${stopped.length ? `<section aria-labelledby="h-stopped"><h2 id="h-stopped">People who can't share or write for now</h2><ul class="words">${stopped.join('')}</ul></section>` : ''}
<section aria-labelledby="h-stops"><h2 id="h-stops">What the app stops by itself</h2>
<p>On cards and posts, the app turns away phone numbers, email addresses, street addresses, dates away, links, selling, and a list of unkind words. A list can't catch everything, so neighbors can report the rest.</p>
${blocked.length ? `<p><strong>Added here:</strong></p><ul class="words">${blocked.join('')}</ul>` : ''}</section>
</div></div></main>`, undefined, STYLE);
}
