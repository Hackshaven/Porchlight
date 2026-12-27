// The pages for working on a dues plan in a spreadsheet: downloading it and choosing the file to bring
// back, and what that file would change, to tick and save. Nothing is saved before that. Pages run no
// script. dues-sheet.ts writes the file and dues-import.ts reads it. See docs/dues.md#in-a-spreadsheet.

import type { Pack } from './types.ts';
import { escapeHtml as e } from './markdown.ts';
import { EACH_TIME } from './dues-checks.ts';
import type { Rules } from './dues.ts';
import type { Compared, CostFile } from './dues-import.ts';
import { money } from './findings.ts';
import type { Line, Plan } from './money-records.ts';
import { problemsBox, type BoardContext } from './pages-board.ts';
import { DUES_STYLE, planHref, planTitle, sheetHref } from './pages-dues.ts';
import { moneyShell, saidOf } from './pages-money.ts';

const STYLE = `${DUES_STYLE}
.picks{list-style:none;margin:0;padding:0}
.picks li{border-top:1px solid var(--line);padding:6px 0}
.picks .radio.tall{align-items:flex-start;padding:8px 0}.picks .radio.tall input{margin-top:2px}
.picks .radio.tall>span{min-width:0;overflow-wrap:anywhere}
.picks small{display:block;font-size:16px;color:var(--ink);white-space:pre-line}.picks small b{font-weight:700}
.picks del{color:var(--muted)}
.picks small.over{color:var(--accent);font-weight:700}
.steps{padding-left:22px}.steps li{margin:0 0 14px}
`;

const page = (pack: Pack, ctx: BoardContext, plan: Plan, title: string, inner: string) =>
  moneyShell(pack, ctx, 'dues', title, `<p class="label"><a href="${planHref(plan.id)}">${e(planTitle(plan))}</a></p><h1>${e(title)}</h1>${inner}`, STYLE);

export function sheetPage(pack: Pack, ctx: BoardContext, plan: Plan, problems: string[] = []): string {
  return page(pack, ctx, plan, 'Work in a spreadsheet', `${problemsBox(problems)}
<p>Excel, Google Sheets, LibreOffice and Numbers can all open this plan. The formulas come with it, so the dues change as you type.</p>
<ol class="steps"><li><a class="btn outline" href="${planHref(plan.id)}.xlsx">Download the spreadsheet</a></li>
<li>Change the yellow cells on the <strong>Costs</strong> sheet. A new cost goes on an empty yellow row.</li>
<li>Save it as an Excel workbook (.xlsx), and choose it here. You'll see what's different before anything is saved.</li></ol>
<form method="post" action="${sheetHref(plan.id)}" enctype="multipart/form-data" class="card stack"><input type="hidden" name="step" value="read">
<div><label for="s-file">The file to bring back</label><input id="s-file" name="file" type="file" required accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"></div>
<div><button class="btn" type="submit">See what would change</button></div></form>
<section aria-labelledby="h-own"><h2 id="h-own">A spreadsheet of your own</h2><p>You can bring one of those too, as an Excel workbook or a CSV file. It needs a row of headings with <strong>Cost</strong> and <strong>${plan.year}</strong> in it, and a cost on each row below. Costs are matched by name. An empty cell changes nothing.</p></section>`);
}

/** What someone ticked: a cost to change, a new one by its row in the file, or one to take off. */
export const pickOf = { edit: (l: Line) => `edit-${l.id}`, add: (row: number) => `add-${row}`, drop: (l: Line) => `drop-${l.id}` };

/** What only a person ticks: a change that would write over a newer one here, and a new cost with the name of an archived one. */
export const askFirst = (c: Compared) => [...c.edits.filter((x) => x.over.length).map((x) => pickOf.edit(x.line)), ...c.adds.filter((a) => a.gone).map((a) => pickOf.add(a.at))];

/** What's ticked when a file is first read: everything in it, but not what a person has to tick, and nothing that takes a cost off. */
export function firstPicks(c: Compared): Set<string> {
  const picks = new Set([...c.edits.map((x) => pickOf.edit(x.line)), ...c.adds.map((a) => pickOf.add(a.at))]);
  askFirst(c).forEach((pick) => picks.delete(pick));
  return picks;
}

export interface ReviewPage {
  plan: Plan;
  rules: Rules;
  file: CostFile;
  compared: Compared;
  picked: Set<string>;
  /** What the plan was read as, so a change in between stops the save (voteSeen in pages-dues.ts). */
  from: string;
  /** What one home of each kind pays: in the plan now, and with what's ticked. */
  now: number[];
  next: number[];
}

export function reviewPage(pack: Pack, ctx: BoardContext, p: ReviewPage, problems: string[] = []): string {
  const { plan, rules, file, compared: c, picked } = p;
  const box = (pick: string, title: string, inside: string) => `<li><label class="radio tall"><input type="checkbox" name="pick" value="${pick}"${picked.has(pick) ? ' checked' : ''}><span><strong>${e(title)}</strong>${inside}</span></label></li>`;
  const list = (id: string, title: string, intro: string, items: string[]) => (items.length ? `<section aria-labelledby="${id}"><h2 id="${id}">${title}</h2>${intro}<ul class="picks">${items.join('')}</ul></section>` : '');
  const edits = c.edits.map((x) => box(pickOf.edit(x.line), x.line.name, `${x.changes.map((h) => `<small><b>${e(h.label)}:</b> ${h.old ? `<del>${e(h.old)}</del> ` : ''}→ ${h.now ? e(h.now) : 'cleared'}</small>`).join('')}${x.over.length ? `<small class="over">Newer here than in this file: ${e(x.over.join(', '))}. Tick it to use the file's.</small>` : ''}`));
  const adds = c.adds.map((a) => box(pickOf.add(a.at), String(a.row.name), `${a.facts.map((f) => `<small><b>${e(f.label)}:</b> ${e(f.value)}</small>`).join('')}${a.gone ? '<small class="over">A cost by this name was archived here. Tick it only to add a new one.</small>' : ''}`));
  const drops = c.missing.map((l) => box(pickOf.drop(l), l.name, ''));
  const notes = [...c.problems, ...file.notes];
  const about = `<p>From <strong>${e(file.name)}</strong>${file.sheet ? `, the "${e(file.sheet)}" sheet` : ''}. ${c.same ? `${saidOf(c.same, 'cost is', 'costs are')} the same as in the plan.` : ''}</p>${notes.length ? `<div class="note-box"><p><strong>About this file</strong></p><ul>${notes.map((n) => `<li>${e(n)}</li>`).join('')}</ul></div>` : ''}`;
  const another = `<p class="after"><a href="${sheetHref(plan.id)}">Choose another file</a></p>`;
  if (!edits.length && !adds.length && !drops.length) return page(pack, ctx, plan, 'What the file would change', `${problemsBox(problems)}<p class="callout">There is nothing in this file to save.</p>${about}${another}`);
  const dues = rules.homes.map((h, i) => {
    const off = p.next[i] - p.now[i];
    return `<tr><th scope="row">${e(h.name)}</th><td class="amount">${e(money(p.now[i]))}</td><td class="amount"><strong>${e(money(p.next[i]))}</strong></td><td class="amount">${off ? e(`${off > 0 ? '+' : '-'}${money(Math.abs(off))}`) : 'Same'}</td></tr>`;
  }).join('');
  return page(pack, ctx, plan, 'What the file would change', `${problemsBox(problems)}<p class="callout">Nothing is saved yet. Tick what to save.</p>${about}
<form method="post" action="${sheetHref(plan.id)}" enctype="multipart/form-data"><textarea name="kept" hidden aria-hidden="true">
${e(JSON.stringify(file))}</textarea><input type="hidden" name="from" value="${e(p.from)}">
${list('h-edits', `Changed (${edits.length})`, '', edits)}
${list('h-adds', `New (${adds.length})`, '', adds)}
${list('h-drops', `In the plan but not in the file (${drops.length})`, `<p>These stay as they are. Tick one only to take it off the plan, which takes it out of ${plan.year - 1}'s total too.</p>`, drops)}
<section aria-labelledby="h-would"><h2 id="h-would">What each home would pay ${EACH_TIME[plan.every]}</h2><div class="table-wrap"><table class="who"><caption class="sr">Dues now, and with what is ticked</caption><thead><tr><th scope="col">Kind of home</th><th scope="col" class="amount">In the plan now</th><th scope="col" class="amount">With what's ticked</th><th scope="col" class="amount">Change</th></tr></thead><tbody>${dues}</tbody></table></div></section>
<div class="actions"><button class="btn" type="submit" name="step" value="save">Save what's ticked</button><button class="btn outline" type="submit" name="step" value="again">Work out the dues again</button></div></form>${another}`);
}
