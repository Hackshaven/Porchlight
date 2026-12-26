// The Ask page: one box, what a search finds, and the helper's answer above it when someone asked a question.
// The answer HTML comes from ask.ts, already escaped; everything else is escaped here.

import type { Pack } from './types.ts';
import { escapeHtml as e, phoneLinks } from './markdown.ts';
import { showDate } from './clocks.ts';
import { icon } from './icons.ts';
import { formForKind } from './forms.ts';
import type { Kind } from './requests.ts';
import { askBox, ASK_STYLE, emergencyFirst, hasFixes, layout, picture } from './render.ts';
import { CONNECT } from './pages-agents.ts';
import { pageHref } from './pages-library.ts';
import { askable, QUESTION_MAX, type AskResult, type Matches, type Report, type Source } from './ask.ts';

/** Why there is no answer to show: the helper is off, the question can't be used, or it can't be asked just now. */
export type AskProblem = 'off' | 'short' | 'long' | 'busy' | 'check';

/** What the page is about to show. */
export interface AskView {
  question: string;
  /** What the words found with no AI, until there is an answer. */
  matches?: Matches;
  /** The question is for the helper: it starts by itself (`now`), or when someone presses the button. */
  asking?: 'now' | 'press';
  result?: AskResult;
  problem?: AskProblem;
  /** The check that a visitor is a person, for the form that asks the helper. */
  check?: string;
  /** Whether a request can go to only the board, for a concern about the manager. */
  boardOnly?: boolean;
  /** Whether people's own AI agents can connect to the board room. */
  agents?: boolean;
}

const main = (inner: string) => `<main id="content"><div class="wrap">${inner}</div></main>`;

const STYLE = `${ASK_STYLE}main .one{max-width:780px;margin-top:0}
.say{position:relative;display:grid;grid-template-columns:52px minmax(0,1fr);gap:4px 14px;align-items:center;max-width:780px;margin:20px 0 0;scroll-margin-top:16px}.say .avatar{width:52px;height:52px;display:grid;place-items:center;color:var(--brand)}
.say h2{margin:0;font-size:21px}.say>.full{grid-column:1/-1}.say .sub{margin:2px 0 0;color:var(--muted);font-size:16px}.say form .btn{margin-top:10px}
.m>.say{margin-top:14px}.say .sub .btn{margin:6px 0 2px}.say.slim{background:var(--warm);border-color:transparent}.say.slim .sub{color:var(--ink)}
.dots{display:inline-flex;gap:5px;margin-left:8px;vertical-align:middle}.dots i{width:8px;height:8px;border-radius:50%;background:var(--brand)}.dots i:nth-child(2){opacity:.6}.dots i:nth-child(3){opacity:.3}
@media (prefers-reduced-motion:no-preference){.dots i{animation:dot 1.2s 3}.dots i:nth-child(2){animation-delay:.2s}.dots i:nth-child(3){animation-delay:.4s}@keyframes dot{0%,60%,100%{opacity:.25}30%{opacity:1}}}
.m{max-width:780px;margin:28px 0 0}.m>h2{font-size:23px;margin:0 0 2px}.m>p{margin:0;color:var(--muted);font-size:16px}
.m .hits{margin-top:12px}.m .hits .card{padding:16px 18px}.m h3{font-size:19px;margin:0 0 6px;overflow-wrap:anywhere}.m li p{margin:0 0 6px}.m li p:last-child{margin:0}
.kind{font-size:12px;letter-spacing:.08em;text-transform:uppercase;font-weight:700;color:var(--muted)}
.more{margin-top:28px}.more h2{font-size:22px}
.ready{white-space:nowrap;position:fixed;left:50%;bottom:20px;transform:translateX(-50%);z-index:6;box-shadow:0 6px 18px rgba(0,0,0,.35)}
#found:focus{outline:0}`;

export function assistantName(pack: Pack): string {
  return pack.community.assistant?.name || 'the helper';
}

/** A link that opens the request form with the question filled in. */
function requestHref(question: string, kind: Kind = 'question'): string {
  const title = question.length > 120 ? `${question.slice(0, 117)}…` : question;
  return `/request?kind=${kind}&amp;title=${encodeURIComponent(title)}&amp;body=${encodeURIComponent(question)}`;
}

/** The address that has the helper answer these words, even one or two. */
export const askHref = (words: string): string => `/ask?q=${encodeURIComponent(words)}&amp;ask=1`;

/** One place to read: a part of a home, a published answer or a passage. The number is the one the answer cites it by. */
function sourceItem(s: Source, terms: string, numbered: boolean): string {
  const [kind, href, title, more] = s.fixes
    ? ['Who fixes this?', `/explorer?part=${e(s.fixes)}`, s.title, '']
    : s.call
    ? ['Who to call', '/emergency', s.title, '']
    : s.answer
      ? ['Questions and answers', `/faq/${e(s.answer.id)}`, s.title, s.answer.checkedOn ? `Checked ${showDate(s.answer.checkedOn)}` : '']
      : ['Documents', pageHref(s.documentId, s.page, terms, s.passageId), s.page === null ? s.title : `${s.title}, page ${s.page}`, [s.section, s.part].filter(Boolean).join(' · ')];
  return `<li class="card" id="source-${s.n}"><p class="kind">${kind}</p><h3>${numbered ? `<span class="badge">${s.n}</span> ` : ''}<a href="${href}">${e(title)}</a></h3><p>${s.snippet}</p>${more ? `<p class="meta">${e(more)}</p>` : ''}</li>`;
}

const hits = (sources: Source[], terms: string, numbered = false) => `<ol class="hits">${sources.map((s) => sourceItem(s, terms, numbered)).join('')}</ol>`;

/** The helper's card: its picture, a heading and a line, then whatever else it has to show. */
function say(pack: Pack, heading: string, sub: string, rest = '', cls = '', attrs = ''): string {
  const face = picture(pack, pack.community.assistant?.avatar, '', 'class="avatar"') || `<span class="avatar">${icon('chat')}</span>`;
  return `<section class="card say${cls}" aria-labelledby="h-say"${attrs}>${face}<div><h2 id="h-say">${heading}</h2>${sub ? `<p class="sub">${sub}</p>` : ''}</div>${rest}</section>`;
}

/** The card with the button that asks. answer/ presses it by itself when `how` is "now", and shows the answer here. */
function askCard(pack: Pack, v: AskView, how: 'now' | 'press', heading: string, sub: string, button: string, cls = ''): string {
  const form = `<form class="full" method="post" action="/ask"><input type="hidden" name="q" value="${e(v.question)}">${v.check ?? ''}<button class="btn" type="submit">${button}</button></form>`;
  return say(pack, heading, sub, form, cls, ` data-answer="${how}" data-helper="${e(assistantName(pack))}"`);
}

/** What to do about a problem someone told the helper: the helper can't pass it on, so the button does. */
function nextStep(pack: Pack, question: string, report: Report, boardOnly = false): string {
  const form = report === 'concern' ? undefined : formForKind(pack, 'maintenance');
  const href = form ? `/forms/${e(form.id)}?words=${encodeURIComponent(question)}` : requestHref(question, report === 'concern' ? 'concern' : 'maintenance');
  const more = pack.safety ? ' <a href="/emergency">Other numbers</a>.' : '';
  return `<p><strong>Nothing has been sent yet.</strong> ${report === 'danger' ? 'Once everyone is safe, this' : 'This'} opens a form for the board and manager, with your words in it.</p>
<p><a class="btn" href="${href}">${report === 'concern' ? 'Send your concern' : 'Send a repair request'}</a></p>
${report === 'concern' && boardOnly ? `<p class="meta">Is it about the manager or the management company? <a href="${href}&amp;to=board">Send it to only the board</a>.</p>` : ''}${report === 'repair' ? `<p class="meta"><strong>Fire, gas or injury? Call 911 first.</strong> ${phoneLinks(pack.community.contacts.emergency)}${more}</p>` : ''}`;
}

/** The helper's answer, and where to check it. */
function answered(pack: Pack, question: string, result: AskResult, boardOnly?: boolean): string {
  const name = e(assistantName(pack));
  const ask = `<a href="${requestHref(question)}">send your question to the board and manager</a>`;
  const suggest = `<a href="/faq/suggest?text=${encodeURIComponent(question)}">suggest it for the questions page</a>`;
  const { report } = result;
  if (result.status === 'about') {
    return say(pack, `${name} says`, '', `<div class="full">${result.html}<p class="meta">To reach a person, <a href="/request?kind=question">send a note to the board and manager</a>.</p></div>`, ' answer');
  }
  if (result.status === 'no-sources' && !report) {
    return say(pack, 'No match', 'Nothing in the documents matches that question.', `<div class="full"><p>Try other words, look in the <a href="/faq">questions and answers</a>, or ${ask}. If neighbors might wonder too, ${suggest}.</p></div>`, ' answer');
  }
  const used = result.cited.map((n) => result.sources[n - 1]).filter(Boolean);
  const rest = result.sources.filter((s) => !result.cited.includes(s.n));
  const words = report
    ? `${result.html || '<p>The board and manager should hear about that.</p>'}
${nextStep(pack, question, report, boardOnly)}`
    : result.status === 'answered'
    ? `${result.html}
${used.length ? '' : '<p class="meta">This answer doesn’t point to a passage, so check the ones below before you rely on it.</p>'}
<p class="meta">${name} is an AI helper and can be wrong. The documents have the last word. For a decision about your home, ${ask}.</p>`
    : `<p><strong>I didn't find that in the rules or the published answers.</strong></p>${result.html}
<p>You can ${ask}, or <a href="/library?q=${encodeURIComponent(result.terms)}">search the documents</a> yourself. If neighbors might wonder too, ${suggest}.</p>`;
  const others = `Other passages ${name} read (${rest.length})`;
  return `${report === 'danger' ? `<div class="m">${emergencyFirst(pack)}</div>` : ''}${say(pack, `${name}'s answer`, '', `<div class="full">${words}</div>`, ' answer')}
${used.length ? `<section class="m" aria-labelledby="h-used"><h2 id="h-used">Check it here</h2><p>The numbers match the ones in ${name}’s answer.</p>${hits(used, result.terms, true)}</section>` : ''}
${!rest.length ? '' : used.length || report ? `<details class="m"><summary>${others}</summary>${hits(rest, result.terms, true)}</details>` : `<section class="m" aria-labelledby="h-rest"><h2 id="h-rest">Passages that came closest</h2>${hits(rest, result.terms)}</section>`}`;
}

/** What the words found with no AI. `card` goes between the heading and the list. */
function found(v: AskView, { sources, terms, corrected }: Matches, card = ''): string {
  if (!sources.length) return v.asking || v.problem ? card : `<section class="m" aria-labelledby="h-found"><h2 id="h-found">Nothing matches “${e(v.question)}”</h2><p>Try another word for it.</p>${card}</section>`;
  const fixed = corrected.map((c) => `Nothing has “${e(c.from)}”, so this is for <strong>${e(c.to)}</strong>.`).join(' ');
  const [heading, sub] = v.asking ? ['Found so far', 'These are the closest rules and answers.'] : v.problem ? ['Closest matches', ''] : [`Matches for “${e(corrected.length ? terms : v.question)}”`, ''];
  return `<section class="m" aria-labelledby="h-found"><h2 id="h-found">${heading}</h2>${fixed || sub ? `<p>${[fixed, sub].filter(Boolean).join(' ')}</p>` : ''}${card}${hits(sources, terms)}</section>`;
}

const PROBLEMS: Record<AskProblem, (name: string) => string> = {
  off: (name) => `${name} isn't turned on for this site yet. You can still search here, or <a href="/request?kind=question">send a question</a>.`,
  short: () => 'Type a question of a few words, such as “How tall can a fence be?”',
  long: () => `Please keep the question under ${QUESTION_MAX} characters.`,
  busy: () => "There have been a lot of questions in the last minute. Wait a moment, then try again. Search still works, and here's what it found.",
  check: () => "The check that you're a person didn't finish. Search still works, and here's what it found.",
};

/** The part of the page that is about one question or search. The helper's answer takes its place. */
function results(pack: Pack, v: AskView): string {
  const name = e(assistantName(pack));
  const { result, problem, matches } = v;
  const cant = `${name} can't answer right now`;
  if (result && (result.status !== 'unavailable' || result.report)) return answered(pack, v.question, result, v.boardOnly);
  if (result) {
    const lead = result.sources.length ? "Search still works. Here's what the rules and answers say." : 'Please try again in a while.';
    return askCard(pack, v, 'press', cant, lead, 'Try again', ' slim') + found({ ...v, problem: 'busy' }, { sources: result.sources, terms: result.terms, corrected: [] });
  }
  if (!matches) return '';
  if (problem === 'busy' || problem === 'check') return askCard(pack, v, 'press', cant, PROBLEMS[problem](name), 'Try again', ' slim') + found(v, matches);
  if (v.asking) return askCard(pack, v, v.asking, `Ask ${name}`, `${name} is an AI helper. It reads the rules and answers, then writes you a short answer.`, `Ask ${name}`) + found(v, matches);
  if (problem) return found(v, matches);
  const { terms } = matches;
  if (!askable(terms)) return found(v, matches);
  return found(v, matches, say(pack, matches.sources.length ? 'Want it in a few sentences?' : 'Want some help?', `<a class="btn" href="${askHref(terms)}" rel="nofollow">Ask ${name} about ${terms.length > 40 ? 'this' : e(terms)}</a>`, '', ' slim'));
}

/** Where else to look, below what was found. */
function lookFurther(question: string): string {
  const q = encodeURIComponent(question);
  return `<nav class="more" aria-labelledby="h-more"><h2 id="h-more">Not what you were looking for?</h2><ul class="chips"><li><a class="chip" href="/faq?q=${q}">Search the questions</a></li><li><a class="chip" href="/library?q=${q}">Search the documents</a></li><li><a class="chip" href="${requestHref(question)}">Ask the board and manager</a></li></ul></nav>`;
}

// How to add a skill in each app, from their own help pages (checked Dec 24, 2026):
// support.claude.com/en/articles/12512180, help.openai.com/en/articles/20001066, support.google.com/gemini/answer/17094296.
const APPS: Array<[app: string, steps: string[], note: string]> = [
  ['Claude', ['Go to <a href="https://claude.ai/plugins">claude.ai/plugins</a> in a web browser, or open <strong>Plugins</strong> in the desktop app\'s sidebar.', 'Choose <strong>Add</strong>, then <strong>Upload plugin</strong>, and pick the zip.'], 'After that, it\'s in Claude on your phone too. The <strong>+</strong> in the phone app only adds connectors, which is why it asks for a link. If your sidebar says <strong>Customize</strong> instead of Plugins, open that, then <strong>Skills</strong>, <strong>+</strong> and <strong>Upload a skill</strong>. Code execution has to be on: look under Settings, then Capabilities.'],
  ['ChatGPT', ['Go to chatgpt.com in a web browser and open <strong>Plugins</strong> in the sidebar, then the <strong>Skills</strong> tab.', 'Choose <strong>Add</strong>, then <strong>Upload from your computer</strong>, and pick the zip.'], 'If you don\'t see Skills, your plan may not have it. Use the text file instead.'],
  ['Gemini', ['Go to gemini.google.com in a web browser and open <strong>Customize</strong>, then <strong>Skills</strong>.', 'Choose <strong>Create</strong>, then <strong>Upload</strong>, and pick the zip.', 'Look it over and choose <strong>Create</strong>.'], 'Google asks that you be 18 or older.'],
];

/** The helper for someone's own AI app: the download, how to add it, and how to replace an older copy. */
function takeAway(pack: Pack, name: string, agents: boolean): string {
  if (!pack.skill) return '';
  const { name: file, version } = pack.skill;
  const app = ([title, steps, note]: (typeof APPS)[number]) => `<details><summary>${title}</summary><ol style="margin-top:0">${steps.map((s) => `<li>${s}</li>`).join('')}</ol><p class="meta">${note}</p></details>`;
  return `<section class="card" id="add" aria-labelledby="h-add" style="margin-top:40px;max-width:780px"><h2 id="h-add" style="font-size:24px">Add ${name} to your own AI app</h2>
<p>If you already use Claude, ChatGPT or Gemini, ${name} can answer there too. One download works in all three. Add it on a computer, because the phone apps may not let you upload the file.</p>
<p><a class="btn" href="/ask/helper.zip" download>Download ${name}</a></p>
<p class="meta">Version ${e(version)}. The file is ${e(file)}.zip. Don't unzip it. If your computer does that by itself, compress the folder again.</p>
${APPS.map(app).join('\n')}
<details><summary>Another AI app</summary><p style="margin-top:0">Download <a href="/ask/helper.txt" download>${name} as one text file</a> and add it to a new project or chat.</p></details>
${agents ? `<details><summary>For board members</summary><p style="margin-top:0">You don't need this download for board work. <a href="${CONNECT}">Connect your AI to the board room</a> instead. That brings the board's records and its own guide, and works for people the board has let in.</p></details>\n` : ''}<details><summary>Update an older copy</summary><p style="margin-top:0">When your app can open web pages, ${name} reads this site's current answers, so most changes reach you by themselves. It also checks for a newer version of itself and tells you when there is one. To update, delete the old ${name} from your app, then download it here and add it again.</p></details>
<p class="meta" style="margin-top:12px">Those chats are in your own account with that company, under its privacy terms. The board can't see them.</p></section>`;
}

/** The Ask page: the box, then what was found or answered. With nothing asked yet, it offers the helper for people's own AI apps. */
export function askPage(pack: Pack, v: AskView): string {
  const nameText = assistantName(pack);
  const name = e(nameText);
  const { question, result, problem } = v;
  const intro = pack.community.assistant?.intro;
  const lead = intro ? e(intro) : `Ask a question about the neighborhood's rules and documents, or type a word to search. ${name} writes a short answer and shows where each point comes from.`;
  const about = `<p class="meta" style="max-width:780px;margin-top:20px">${name} is an AI helper. It answers only from the <a href="/faq">published answers</a>${hasFixes(pack) ? ', <a href="/explorer">Who fixes this?</a>' : ''} and <a href="/library">public documents</a>, can be wrong, and doesn't make decisions for the board. Questions aren't saved. Please leave out names, addresses and account details. A search for a word or two doesn't use AI.</p>`;
  const wrong = problem === 'off' || problem === 'short' || problem === 'long' ? `<div class="problems" role="alert" style="margin-top:20px"><p style="margin:0">${PROBLEMS[problem](name)}</p></div>` : '';
  const shown = results(pack, v);
  const body = `${askBox(pack, question)}
${wrong}${shown ? `<div id="found" tabindex="-1">${shown}${result?.status === 'about' ? '' : lookFurther(question)}</div><p class="sr" role="status" id="said"></p>${about}` : `${about}${takeAway(pack, name, Boolean(v.agents))}`}
<p class="label" style="text-transform:none;letter-spacing:0;margin-top:32px">The original documents have the last word. ${e(pack.community.disclaimer)}</p>`;
  const title = result ? `Answer from ${nameText}` : question && shown ? `“${question}” · Ask ${nameText}` : `Ask ${nameText}`;
  return layout(pack, title, '/ask', main(body), { title: `Ask ${nameText}`, ...(shown ? {} : { intro: lead }) }, STYLE);
}
