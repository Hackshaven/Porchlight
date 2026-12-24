// The board room's meeting packet pages: choosing the pages to summarize, checking the draft, and
// the summary itself, which also shows on its meeting's page. See docs/reports.md.

import type { Pack } from './types.ts';
import { escapeHtml as e } from './markdown.ts';
import { showDate } from './clocks.ts';
import { draftedBy } from './drafting.ts';
import { meetingHref, type BoardItem } from './board.ts';
import { clip, problemsBox, shell, type BoardContext } from './pages-board.ts';
import { stampText } from './pages-requests.ts';
import { leftOut, readerBox, takenOut } from './pages-reports.ts';
import { mayName } from './private-text.ts';
import { managementPages, type ReportPage, type Sorted } from './report-text.ts';
import { pageRanges, summaryBlocks, SUMMARY_MAX, type CleanPage, type PacketDoc, type PacketRow } from './packets.ts';

export const packetHref = (id: number) => `/desk/board/packets/${id}`;
export const newPacketHref = (m: BoardItem, by = '') => `/desk/board/packets/new?meeting=${encodeURIComponent(m.id)}${by ? `&by=${by}` : ''}`;

export const PACKET_STYLE = `
.summary{background:var(--raised);border:1px solid var(--line);border-radius:6px;padding:6px 22px 14px;margin:0 0 20px}
.summary h3{font-size:19px;margin:18px 0 6px}
.summary ul{margin:0;padding-left:20px}
.summary li{margin:6px 0}
.summary .decide{list-style:none;margin-left:-20px;background:var(--warm);border-radius:6px;padding:10px 14px}
.summary mark{border:1px solid var(--accent);color:var(--ink);font-weight:700;padding:0 4px;border-radius:4px}
.pages{list-style:none;margin:0 0 16px;padding:0}
.pages li{border-bottom:1px solid var(--line);padding:6px 0}
.pages details{margin:0 0 8px 32px}
.pages summary::before{content:'+';flex:none;width:18px;font-weight:700}
.pages details[open]>summary::before{content:'\\2212'}
.check{display:flex;align-items:center;gap:10px;min-height:44px;font-weight:700}
.check input{width:22px;height:22px;flex:none}
#reader-status:empty{display:none}
input[type=file]{min-height:48px;width:100%;font:17px/1.4 var(--body)}
`;

const docsText = (docs: PacketDoc[]) => docs.map((d) => `${d.name ? `${d.name}, ` : ''}p. ${pageRanges(d.pages)}`).join('; ');

/** The summary as a reader sees it, with its [check: …] notes marked. */
export function summaryHtml(text: string): string {
  const line = (t: string) => e(t).replace(/\[check: ([^\]]*)\]/g, '<mark>check: $1</mark>');
  return `<div class="summary">${summaryBlocks(text)
    .map((b) => {
      const title = b.title ? `<h3>${line(b.title)}</h3>` : '';
      return `${title}<ul>${b.lines.map((l) => `<li${l.kind === 'decide' ? ' class="decide"' : ''}>${line(l.text)}</li>`).join('')}</ul>`;
    })
    .join('')}</div>`;
}

/** The part of a meeting's page about its packet. */
export function packetSection(pack: Pack, ctx: BoardContext, meeting: BoardItem, packets: PacketRow[]): string {
  const checked = packets.find((p) => p.status === 'checked');
  const drafts = packets.filter((p) => p.status === 'draft' && (!checked || p.id > checked.id));
  const about = checked
    ? `${summaryHtml(checked.summary)}<p class="meta">Checked by ${e(checked.checked_by || '')} ${e(stampText(pack, checked.checked_at || checked.updated_at))}.${checked.docs.length ? ` From ${e(docsText(checked.docs))}.` : ''}${checked.source ? ` <a href="${e(checked.source)}" rel="noreferrer">Open the packet</a>.` : ''} <a href="${packetHref(checked.id)}">Change the summary</a></p>`
    : '';
  const waiting = drafts.map((p) => `<p class="callout"><strong>A ${p.drafted_by === 'ai' ? 'draft written by an AI' : 'draft'} is waiting to be checked.</strong> <a href="${packetHref(p.id)}">Check it against the packet</a></p>`).join('');
  const make = ctx.canAct ? `<p><a class="btn outline" href="${newPacketHref(meeting)}">${packets.length ? 'Summarize a newer packet' : 'Summarize the packet'}</a></p>` : '';
  if (!about && !waiting && !make) return '';
  return `<section aria-labelledby="h-packet"><h2 id="h-packet">The packet on one page</h2>${about}${waiting}${!packets.length ? '<p>Once the packet is out, add it here for a one-page summary that says which page each point came from.</p>' : ''}${make}</section>`;
}

const crumb = (m: BoardItem) => `<p class="label"><a href="${meetingHref(m)}">${e(m.title)}, ${e(showDate(m.on_date!))}</a></p>`;

const sourceField = (value: string) => `<div><label for="p-source">Where the packet is kept<span class="hint">Optional. A link to the file, such as in the board's shared drive.</span></label><input id="p-source" name="source" type="text" maxlength="400" value="${e(value)}"></div>`;

const FORMAT_HINT = '<span data-plain>Start a topic with #, something to decide with ! and a point with a dash.</span><span data-visual hidden>Use the buttons to say what each line is: a topic, a point or something to decide.</span> End each line with its page, such as (p. 3).';

export function newPacketPage(pack: Pack, ctx: BoardContext, m: BoardItem, aiOn: boolean, byHand: boolean, values: { text?: string; summary?: string; source?: string } = {}, problems: string[] = []): string {
  if (byHand || !aiOn) {
    const inner = `${crumb(m)}<h1>Write a summary of the packet</h1>${problemsBox(problems)}
<form method="post" action="${e(newPacketHref(m, 'hand'))}" class="stack"><input type="hidden" name="step" value="hand">
<div><label for="p-summary">Summary<span class="hint">${FORMAT_HINT} Leave out owners' names.</span></label><textarea id="p-summary" name="summary" maxlength="${SUMMARY_MAX}" required data-editor="summary" style="min-height:320px">${e(values.summary || '')}</textarea></div>
${sourceField(values.source || '')}<div><button class="btn" type="submit">Save the draft</button></div></form>`;
    return shell(pack, ctx, '/desk/board/calendar', 'Write a summary', inner, PACKET_STYLE);
  }
  const reader = readerBox(pack, 'packet', true);
  const inner = `${crumb(m)}<h1>Summarize the packet</h1>${problemsBox(problems)}
<p>Choose the packet's files. Their text is read on your own computer, and pages that list owners or bank details are left out there and never sent. Next you see each page and choose what the AI reads. The files aren't uploaded.</p>
<form method="post" action="${e(newPacketHref(m))}" class="stack"><input type="hidden" name="step" value="preview">
${reader.box}
<div><label for="r-text">Text of the packet<span class="hint">Filled in when you choose files. You can also paste text here.</span></label><textarea id="r-text" name="text" required style="min-height:200px">${e(values.text || '')}</textarea></div>
${sourceField(values.source || '')}
<div><button class="btn" type="submit">Look at the pages</button></div></form>
<p><a href="${e(newPacketHref(m, 'hand'))}">Write the summary yourself instead</a></p>${reader.script}`;
  return shell(pack, ctx, '/desk/board/calendar', 'Summarize the packet', inner, PACKET_STYLE);
}

const pageName = (p: ReportPage) => `${p.doc ? `${p.doc}, page` : 'Page'} ${p.page}`;

export interface PageChoice extends CleanPage {
  use: boolean;
}

export function choosePagesPage(pack: Pack, ctx: BoardContext, m: BoardItem, pages: PageChoice[], figures: ReportPage[], left: Sorted['left'], known: string[], source: string, reader: string, problems: string[] = []): string {
  const removed = pages.reduce((n, p) => n + p.removed, 0);
  const reports = managementPages(pages);
  const list = pages
    .map((p, i) => `<li><input type="hidden" name="doc-${i}" value="${e(p.doc || '')}"><input type="hidden" name="page-${i}" value="${p.page}"><label class="check"><input type="checkbox" name="use-${i}" value="1"${p.use ? ' checked' : ''}> ${e(pageName(p))}${p.removed ? ` <span class="badge waiting">${p.removed} taken out</span>` : ''}${reports.has(p) ? ' <span class="badge cat">Manager\'s report</span>' : ''}${mayName(`${p.doc || ''}\n${p.text}`, known) ? ' <span class="badge waiting">May name someone</span>' : ''}</label>
<details><summary>${e(clip(p.text.replace(/\s+/g, ' '), 90) || 'No text')}</summary><label for="t-${i}" class="sr">Text of ${e(pageName(p))}</label><textarea id="t-${i}" name="text-${i}" style="min-height:260px">${e(p.text)}</textarea></details></li>`)
    .join('');
  const figs = figures.length
    ? `<p class="callout">${figures.length} page${figures.length === 1 ? ' of figures is' : 's of figures are'} set aside (${e(figures.map(pageName).join(', '))}). The AI doesn't read balances or budgets.${pack.board?.reports ? ' <a href="/desk/board/reports/add">Add the financial report</a> under Reports, where plain rules read the numbers.' : ''}</p>`
    : '';
  const report = reports.size
    ? `<p class="callout">${reports.size === 1 ? "One page is the manager's report, so it starts" : `${reports.size} pages are the manager's report, so they start`} unticked. The AI reads ${reports.size === 1 ? 'it' : 'them'} only if you tick ${reports.size === 1 ? 'it' : 'them'}.${pack.board?.reports ? ' <a href="/desk/board/reports/add?kind=management">Add the management report</a> under Reports, where plain rules read it.' : ''}</p>`
    : '';
  const inner = `${crumb(m)}<h1>Choose the pages</h1>${problemsBox(problems)}
<p>${pages.length} page${pages.length === 1 ? '' : 's'} to choose from. ${takenOut(removed)} ${e(leftOut(left))}</p>
<p class="callout"><strong>The AI reads the text of the pages you tick, as it's shown here.</strong> ${reader ? `${e(reader)} ` : ''}Open each one and look for an owner's name the app missed. You can change the text, or untick the page.</p>
${figs}${report}
<form method="post" action="${e(newPacketHref(m))}"><input type="hidden" name="step" value="draft"><input type="hidden" name="source" value="${e(source)}"><ul class="pages">${list}</ul>
<p>It can take up to ${reader ? 'three minutes' : 'a minute and a half'}. The draft stays a draft until someone has checked it.</p>
<div class="actions"><button class="btn" type="submit">Write the draft</button><a class="btn outline" href="${e(newPacketHref(m))}">Start over</a></div></form>`;
  return shell(pack, ctx, '/desk/board/calendar', 'Choose the pages', inner, PACKET_STYLE);
}

export function packetPage(pack: Pack, ctx: BoardContext, m: BoardItem | null, p: PacketRow, problems: string[] = [], typed?: string, notice = ''): string {
  const draft = p.status === 'draft';
  const text = typed ?? p.summary;
  const state = draft
    ? `<p class="callout"><strong>${p.drafted_by === 'ai' ? 'An AI wrote this draft, and it can be wrong.' : 'This is a draft.'}</strong> Check each line against the packet, fix what's off, then mark it checked. Until then the meeting's page only says a draft is waiting.</p>`
    : `<p class="callout">Checked by ${e(p.checked_by || '')} ${e(stampText(pack, p.checked_at || p.updated_at))}. It shows on the meeting's page.</p>`;
  const edit = ctx.canAct
    ? `<form method="post" action="${packetHref(p.id)}" class="stack"><input type="hidden" name="seen" value="${p.revision}">
<div><label for="p-summary">${draft ? 'Fix the draft' : 'Change the summary'}<span class="hint">${FORMAT_HINT} Take out each <span data-plain>[check: …]</span><span data-visual hidden>"check"</span> note once you've looked it up.</span></label><textarea id="p-summary" name="summary" maxlength="${SUMMARY_MAX}" required data-editor="summary" style="min-height:360px">${e(text)}</textarea></div>
<div class="actions"><button class="btn" type="submit" name="form-action" value="check">${draft ? "I've checked it" : 'Save, still checked'}</button><button class="btn outline" type="submit" name="form-action" value="save">Save as a draft</button></div></form>
<details><summary>Delete this summary</summary><form method="post" action="${packetHref(p.id)}"><input type="hidden" name="form-action" value="remove"><p>The packet itself isn't touched.</p><button class="btn outline" type="submit">Delete it</button></form></details>`
    : '';
  const inner = `${m ? crumb(m) : '<p class="label"><a href="/desk/board/calendar">Calendar</a></p>'}<h1>The packet on one page</h1>${notice ? `<p role="status" class="callout">${e(notice)}</p>` : ''}${problemsBox(problems)}
${state}<h2 class="sr">The summary</h2>${summaryHtml(p.summary)}
<p class="meta">${draftedBy(p)} ${e(stampText(pack, p.created_at))} for ${e(p.created_by)}.${p.docs.length ? ` From ${e(docsText(p.docs))}.` : ''}${p.source ? ` <a href="${e(p.source)}" rel="noreferrer">Open the packet</a>.` : ''}</p>
${edit}`;
  return shell(pack, ctx, '/desk/board/calendar', 'The packet on one page', inner, PACKET_STYLE);
}
