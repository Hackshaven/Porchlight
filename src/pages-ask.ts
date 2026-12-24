// The Ask page: a question box, then the helper's answer with the passages it used.
// The answer HTML comes from ask.ts, already escaped; everything else is escaped here.

import { TURNSTILE_PROBLEM } from './guard.ts';
import type { Pack } from './types.ts';
import { escapeHtml as e } from './markdown.ts';
import { showDate } from './clocks.ts';
import { hasFixes, layout } from './render.ts';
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
<p class="meta">${name} is an AI helper and can be wrong. The documents control. For a decision about your home, ${ask}.</p></section>`;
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

/** The Ask page, with an answer when there is one. */
export function askPage(pack: Pack, question: string, result: AskResult | null, problem?: AskProblem, check = ''): string {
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
${result ? `<div style="margin-top:32px">${resultBlock(pack, question, result)}</div>` : ''}
<p class="label" style="text-transform:none;letter-spacing:0;margin-top:32px">The original documents control. ${e(pack.community.disclaimer)}</p>`;
  return layout(pack, result ? `Answer from ${nameText}` : `Ask ${nameText}`, '/ask', main(body), { title: `Ask ${nameText}`, intro: lead });
}
