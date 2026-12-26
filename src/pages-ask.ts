// The Ask page: a question box, then the helper's answer with the passages it used.
// The answer HTML comes from ask.ts, already escaped; everything else is escaped here.

import { TURNSTILE_PROBLEM } from './guard.ts';
import type { Pack } from './types.ts';
import { escapeHtml as e } from './markdown.ts';
import { showDate } from './clocks.ts';
import { hasFixes, layout } from './render.ts';
import { CONNECT } from './pages-agents.ts';
import { citation } from './pages-library.ts';
import { QUESTION_MAX, type AskResult, type Source } from './ask.ts';

/** Why there is no answer to show: the helper is off, the question can't be used, or too many came in at once. */
export type AskProblem = 'off' | 'short' | 'long' | 'busy' | 'check';

const main = (inner: string) => `<main id="content"><div class="wrap">${inner}</div></main>`;

export function assistantName(pack: Pack): string {
  return pack.community.assistant?.name || 'the helper';
}

/** A link that opens the request form with the question filled in. */
function requestHref(question: string): string {
  const title = question.length > 120 ? `${question.slice(0, 117)}…` : question;
  return `/request?kind=question&amp;title=${encodeURIComponent(title)}&amp;body=${encodeURIComponent(question)}`;
}

function sourceItem(s: Source, terms: string): string {
  const where = s.fixes
    ? `<a href="/explorer?part=${e(s.fixes)}">${e(s.title)}</a> · Who fixes this?`
    : s.answer
    ? `<a href="/faq/${e(s.answer.id)}">${e(s.title)}</a> · Questions and answers${s.answer.checkedOn ? ` · checked ${e(showDate(s.answer.checkedOn))}` : ''}`
    : citation(s, terms);
  return `<li class="card" id="source-${s.n}"><p class="meta"><span class="badge">${s.n}</span> ${where}</p><blockquote><p>${s.snippet}</p></blockquote></li>`;
}

function sourcesBlock(name: string, result: AskResult): string {
  if (!result.sources.length) return '';
  const used = result.cited.map((n) => result.sources[n - 1]).filter(Boolean);
  const rest = result.sources.filter((s) => !result.cited.includes(s.n));
  const usedHtml = used.length
    ? `<section aria-labelledby="h-used"><h2 id="h-used" style="font-size:24px">${result.status === 'answered' ? 'Where this comes from' : 'Passages the answer mentions'}</h2><ol class="hits">${used.map((s) => sourceItem(s, result.terms)).join('')}</ol></section>`
    : '';
  const restTitle = used.length ? `Other passages ${e(name)} read (${rest.length})` : `Passages that came closest (${rest.length})`;
  const restHtml = rest.length
    ? used.length
      ? `<details style="margin-top:20px"><summary>${restTitle}</summary><ol class="hits">${rest.map((s) => sourceItem(s, result.terms)).join('')}</ol></details>`
      : `<section aria-labelledby="h-rest"><h2 id="h-rest" style="font-size:24px">${restTitle}</h2><ol class="hits">${rest.map((s) => sourceItem(s, result.terms)).join('')}</ol></section>`
    : '';
  return `<div style="margin-top:28px">${usedHtml}${restHtml}</div>`;
}

function resultBlock(pack: Pack, question: string, result: AskResult): string {
  const name = e(assistantName(pack));
  const ask = `<a href="${requestHref(question)}">send your question to the board and manager</a>`;
  const search = `<a href="/library?q=${encodeURIComponent(result.terms)}">search the documents</a>`;
  const suggest = `<a href="/faq/suggest?text=${encodeURIComponent(question)}">suggest it for the questions page</a>`;
  let lead: string;
  switch (result.status) {
    case 'answered':
      lead = `<section class="card answer" aria-labelledby="h-answer"><h2 id="h-answer" class="label">${name}'s answer</h2>${result.html}
${result.cited.length ? '' : `<p class="meta">This answer doesn't point to a passage, so check the passages below before relying on it.</p>`}
<p class="meta">${name} is an AI helper and can be wrong. The documents have the last word. For a decision about your home, ${ask}.</p></section>`;
      break;
    case 'not-found':
      lead = `<section class="card answer" aria-labelledby="h-answer"><h2 id="h-answer" class="label">${name}'s answer</h2><p><strong>The documents don't seem to answer that.</strong></p>${result.html}
<p>You can ${ask}, or ${search} yourself. If neighbors might wonder too, ${suggest}.</p></section>`;
      break;
    case 'no-sources':
      lead = `<section class="card answer" aria-labelledby="h-answer"><h2 id="h-answer" class="label">No match</h2><p><strong>Nothing in the documents matches that question.</strong></p>
<p>Try other words, look in the <a href="/faq">questions and answers</a>, or ${ask}. If neighbors might wonder too, ${suggest}.</p></section>`;
      break;
    case 'unavailable':
      lead = `<section class="card answer" aria-labelledby="h-answer"><h2 id="h-answer" class="label">No answer right now</h2><p><strong>${name} can't write an answer right now.</strong> The passages below came closest to your question. Please try again later, or ${ask}.</p></section>`;
      break;
  }
  return `<div role="status">${lead}</div>${sourcesBlock(assistantName(pack), result)}`;
}

const PROBLEMS: Record<AskProblem, (name: string) => string> = {
  off: (name) => `${name} isn't turned on for this site yet. You can still <a href="/library">search the documents</a> or <a href="/request?kind=question">send a question</a>.`,
  short: () => 'Type a question of a few words, such as “How tall can a fence be?”',
  long: () => `Please keep the question under ${QUESTION_MAX} characters.`,
  busy: (name) => `${name} has had a lot of questions in the last minute. Please wait a moment and ask again.`,
  check: () => e(TURNSTILE_PROBLEM),
};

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

/** The Ask page, with an answer when there is one. `agents` is whether people's own AI agents can connect to the board room. */
export function askPage(pack: Pack, question: string, result: AskResult | null, problem?: AskProblem, check = '', agents = false): string {
  const nameText = assistantName(pack);
  const name = e(nameText);
  const intro = pack.community.assistant?.intro;
  const form =
    problem === 'off'
      ? ''
      : `<form class="stack" method="post" action="/ask" style="margin-top:20px"><div><label for="aq">Your question <span class="hint">Please leave out names, addresses and account details.</span></label><textarea id="aq" name="q" maxlength="${QUESTION_MAX}" required style="min-height:96px">${e(question)}</textarea></div>${check}<div><button class="btn" type="submit">Ask ${name}</button></div></form>`;
  const lead = intro ? e(intro) : `Ask a question about the neighborhood's rules and documents. ${name} writes a short answer from the published answers and documents and shows where each point comes from.`;
  const body = `<p class="meta" style="max-width:720px">${name} is an AI helper. It answers only from the <a href="/faq">published answers</a>${hasFixes(pack) ? ', <a href="/explorer">Who fixes this?</a>' : ''} and <a href="/library">public documents</a>, can be wrong, and doesn't make decisions for the board. Questions aren't saved.</p>
${problem ? `<div class="problems" role="alert"><p style="margin:0">${PROBLEMS[problem](name)}</p></div>` : ''}
${form}
${result ? `<div style="margin-top:32px">${resultBlock(pack, question, result)}</div>` : takeAway(pack, name, agents)}
<p class="label" style="text-transform:none;letter-spacing:0;margin-top:32px">The original documents have the last word. ${e(pack.community.disclaimer)}</p>`;
  return layout(pack, result ? `Answer from ${nameText}` : `Ask ${nameText}`, '/ask', main(body), { title: `Ask ${nameText}`, intro: lead });
}
