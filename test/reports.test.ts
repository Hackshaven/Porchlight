import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sampleFinancials, sampleManagement } from '../demo/reports.ts';
import { handle, type Env } from '../src/index.ts';
import type { DeskUser } from '../src/access.ts';
import { addItem, boardSummary, getItem } from '../src/board.ts';
import { columnChart, lineChart } from '../src/charts.ts';
import { dueDate, today } from '../src/clocks.ts';
import { checkFinancials, lateMonths, maturityOf, monthsOf, operatingCash, reserveCash, versionChanges } from '../src/financial-checks.ts';
import { readFinancials, sumProblems, type FinancialData } from '../src/financials.ts';
import { addMonths } from '../src/findings.ts';
import { checkManagement, matchProjects, openInDone, sameItem } from '../src/management-checks.ts';
import { HELD_TEXT, readManagement } from '../src/management.ts';
import { cleanTexts, mayName } from '../src/private-text.ts';
import { joinPages, pageKind, pageLines, sortPages, splitPages } from '../src/report-text.ts';
import { addReport, decideQuestions, listQuestions, listReports, markAsked, suggestedQuestions } from '../src/reports.ts';
import { timeZoneOf } from '../src/requests.ts';
import type { Pack } from '../src/types.ts';
import { validatePack } from '../src/validate.ts';
import { testDatabase } from './helpers/d1.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const origin = 'http://localhost:8787';
const staff = 'manager@example.org';
const now = today(timeZoneOf(pack));

const env = (): Env => ({ DB: testDatabase(), STAFF_EMAILS: staff, DEV_STAFF_EMAIL: staff });
const get = (e: Env, path: string, p: Pack = pack, as?: DeskUser) => handle(new Request(`${origin}${path}`), e, p, undefined, as);
const post = (e: Env, path: string, fields: Record<string, string> | Array<[string, string]>, as?: DeskUser) =>
  handle(new Request(`${origin}${path}`, { method: 'POST', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) }), e, pack, undefined, as);

const read = (text: string): FinancialData => {
  const { data, problems } = readFinancials(sortPages(splitPages(text), 'financial').kept);
  assert.deepEqual(problems, []);
  return data!;
};
const manage = (text: string, known: string[] = []) => readManagement(sortPages(splitPages(text), 'management').kept, known);
const titles = (list: Array<{ title: string }>) => list.map((f) => f.title);

test('pieces of a PDF page become lines, with columns kept apart', () => {
  const at = (text: string, x: number, y: number, width: number) => ({ text, x, y, width, height: 10 });
  assert.equal(pageLines([at('$1,200.00', 300, 700, 50), at('Snow', 20, 700.5, 25), at('Removal', 48, 700, 40), at('Total', 20, 680, 25)]), 'Snow Removal   $1,200.00\nTotal');
});

test('pages about owners and bank papers are left out, whatever is being added', () => {
  assert.equal(pageKind('Maple Commons\nAged Owner Balances\nCasey Morgan 120.00'), 'private');
  assert.equal(pageKind('Maple Commons\nBank Statement\nPage 1 of 4'), 'private');
  assert.equal(pageKind('Late list\n1/2/2027 Assessment 90.00\n1/2/2027 Late fee 15.00\n1/3/2027 Dues 90.00\n1/4/2027 Payment 90.00'), 'private', 'by the look of its lines');
  assert.equal(pageKind(''), 'empty');
  assert.equal(pageKind('Maple Commons\nBalance Sheet\n1/31/2027'), 'balance');
  const pages = splitPages('=== page 1 ===\nBalance Sheet\nx\n\n=== page 2 ===\nOwner Balances\ny\n\n=== page 3 ===\nA letter');
  assert.deepEqual(sortPages(pages, 'financial').kept.map((p) => p.page), [1]);
  assert.deepEqual(sortPages(pages, 'packet').kept.map((p) => p.page), [1, 3]);
  assert.deepEqual(sortPages(pages, 'financial').left.map((l) => l.why), ['private', 'not needed']);
});

test('pages go into a text box and come back the same', () => {
  const pages = [{ page: 2, doc: 'Bids, final', text: 'One\ntwo' }, { page: 11, doc: 'Bids, final', text: 'Three' }];
  assert.deepEqual(splitPages(joinPages(pages)), pages);
  assert.deepEqual(splitPages('First\fSecond'), [{ page: 1, text: 'First' }, { page: 2, text: 'Second' }]);
});

test('a financial report is read by plain rules, and its own totals agree', () => {
  const data = read(sampleFinancials('2027-03', 2));
  assert.equal(data.period, '2027-03');
  assert.equal(data.asOf, '2027-03-31');
  assert.deepEqual(sumProblems(data), []);
  const snow = data.budget.find((b) => b.code === '6200')!;
  assert.deepEqual([snow.name, snow.group, snow.part, snow.month[0], snow.year[0], snow.annual], ['Snow Removal', 'Grounds', 'expense', 54000, 194000, 390000]);
  assert.equal(data.budget.find((b) => b.code === '4000')!.part, 'income');
  assert.equal(data.budget.length, 12, 'the net at the end is not an account');
  assert.equal(reserveCash(data), 6_430_000 + 520_000 + 4_000_000);
  assert.ok(operatingCash(data) > 0);
});

test('a report that is missing a page says so', () => {
  const text = sampleFinancials('2027-03', 2).split('=== page 2 ===')[0];
  const { data, problems } = readFinancials(sortPages(splitPages(text), 'financial').kept);
  assert.equal(data, null);
  assert.deepEqual(problems, ['No page headed "Budget Comparison" was found.']);
});

test('a line that was not read shows up as totals that do not agree', () => {
  const data = read(sampleFinancials('2027-03', 2).replace(/^6200 - Snow Removal.*\n/m, ''));
  assert.deepEqual(sumProblems(data), ['Grounds (budget comparison)']);
  assert.ok(titles(checkFinancials([data], { day: '2027-04-20' })).includes('Some lines may not have been read'));
});

test('maturity dates come out of a CD account name, and nothing else', () => {
  assert.equal(maturityOf('Reserve CD 0177 02/20/27 3.9%'), '2027-02-20');
  assert.equal(maturityOf('CD 0177 10.13.2027 4.07%'), '2027-10-13');
  assert.equal(maturityOf('Savings 02/20/27'), null);
  assert.equal(maturityOf('CD 0177'), null);
});

test('months past their due day are late, from the first month expected', () => {
  assert.deepEqual(lateMonths(['2027-01', '2027-03'], { due: 15 }, '2027-05-15'), { late: ['2027-02'], next: { period: '2027-04', due: '2027-05-15' } });
  assert.deepEqual(lateMonths(['2027-01', '2027-03'], { due: 15 }, '2027-05-16').late, ['2027-02', '2027-04']);
  assert.deepEqual(lateMonths([], { due: 15, from: '2027-04' }, '2027-05-01').late, []);
});

test('a missing month is worked out from the year-to-date figures around it', () => {
  const all = ['2027-01', '2027-02', '2027-03'].map((p, i) => read(sampleFinancials(p, i)));
  const months = monthsOf([all[0], all[2]], '6200');
  assert.deepEqual(months.map((m) => [m.period, m.cents, Boolean(m.worked)]), [['2027-01', 78000, false], ['2027-02', 62000, true], ['2027-03', 54000, false]]);
});

test('the checks find a CD coming due, money between funds and a budget already spent', () => {
  const reports = ['2027-05', '2027-06', '2027-07', '2027-08', '2027-09', '2027-10'].map((p, i) => read(sampleFinancials(p, i)));
  const found = checkFinancials(reports, { day: '2027-12-22' });
  const asked = titles(found.filter((f) => f.level === 'ask'));
  assert.ok(asked.includes('A CD matures on February 20, 2028'), asked.join('\n'));
  assert.ok(asked.some((t) => /^\$3,200\.00 between funds hasn't moved since May 2027$/.test(t)));
  assert.ok(asked.includes('Tree Care has passed its budget for all of 2027'));
  assert.ok(found.every((f) => f.level === 'note' || f.question), 'everything to ask about has a question');
  assert.equal(new Set(found.map((f) => f.key)).size, found.length, 'each finding has its own key');
  assert.ok(titles(checkFinancials(reports, { day: '2028-03-01' })).includes('A CD matured on February 20, 2028'));
});

test('one account above the insured limit is asked about, and the pack can set the limit', () => {
  const data = read(sampleFinancials('2027-03', 2));
  assert.ok(!titles(checkFinancials([data], { day: '2027-04-01' })).some((t) => t.includes('insurance limit')));
  assert.ok(titles(checkFinancials([data], { day: '2027-04-01', insuredLimit: 5_000_000 })).some((t) => t.includes('insurance limit')));
});

test('a monthly charge that changes for good is noticed, and a single odd month is not', () => {
  const reports = ['2027-01', '2027-02', '2027-03', '2027-04', '2027-05', '2027-06'].map((p, i) => read(sampleFinancials(p, i)));
  assert.ok(!titles(checkFinancials(reports, { day: '2027-07-01' })).some((t) => t.startsWith('Management Fee')));
  reports.slice(4).forEach((r) => (r.budget.find((b) => b.code === '5000')!.month[0] = 93600));
  assert.ok(titles(checkFinancials(reports, { day: '2027-07-01' })).includes('Management Fee went from $900.00 to $936.00 a month'));
  assert.ok(!titles(checkFinancials(reports.slice(0, 5), { day: '2027-06-01' })).some((t) => t.startsWith('Management Fee')), 'one month at the new amount could be a one-time bill');
  reports[5].budget.find((b) => b.code === '5000')!.month[0] = 90000;
  assert.ok(!titles(checkFinancials(reports, { day: '2027-07-01' })).some((t) => t.startsWith('Management Fee')));
});

test('two versions of a month are compared line by line', () => {
  const first = read(sampleFinancials('2027-03', 2));
  const second = structuredClone(first);
  second.budget.find((b) => b.code === '6200')!.year[0] += 5000;
  assert.deepEqual(versionChanges(first, second), ['Snow Removal (year to date): $1,940.00 became $1,990.00']);
  Object.assign(second.budget.find((b) => b.code === '6200')!, { month: [54000, 40000, -14000], annual: 400000 });
  second.budget.find((b) => b.code === '5000')!.month[2] = 100;
  second.budget.push({ ...second.budget.find((b) => b.code === '6200')!, code: '6250', name: 'Path Lights', month: [0, 1000, 1000], year: [0, 3000, 3000], annual: 12000 });
  assert.deepEqual(versionChanges(first, second), [
    'Snow Removal (budget, month): $325.00 became $400.00', 'Path Lights (budget, month): $0.00 became $10.00',
    'Snow Removal (year to date): $1,940.00 became $1,990.00', 'Path Lights (budget, year to date): $0.00 became $30.00',
    "Snow Removal (year's budget): $3,900.00 became $4,000.00", "Path Lights (year's budget): $0.00 became $120.00",
    'Management Fee (variance, month): $0.00 became $1.00',
  ], 'every column counts, and a variance only when it changed on its own');
  assert.deepEqual(versionChanges(first, first), []);
});

test("owners' names, addresses and contact details are taken out, and vendors and directors stay", () => {
  const clean = (text: string, known: string[] = []) => cleanTexts([text], { known })[0].text;
  assert.equal(clean('Met Dana Reed at 12 Orchard Lane about the fence.'), 'Met [name removed] at [address removed] about the fence.');
  assert.equal(clean('Asked Example Tree Care for a bid.'), 'Asked Example Tree Care for a bid.');
  assert.equal(clean('Dana Reed Plumbing fixed the leak.'), 'Dana Reed Plumbing fixed the leak.', 'a business keeps its name');
  assert.equal(clean('Spoke to Riley Stone about the budget.', ['Riley Stone']), 'Spoke to Riley Stone about the budget.');
  assert.equal(clean('Dana Reed and the crew met Dana Brooks by the gate, and then Riley Stone spoke to Riley Brooks about it.', ['Dana Reed', 'Riley Stone']), 'Dana Reed and the crew met [name removed] by the gate, and then Riley Stone spoke to [name removed] about it.', 'only the whole known name stays');
  assert.equal(clean("Dana Brooks called. Dana's gate is stuck. Riley Stone will look.", ['Dana Reed', 'Riley Stone']), "[name removed] called. [name removed]'s gate is stuck. Riley Stone will look.");
  assert.equal(clean('Juniper wrote. Met Dana Juniper about the fence.', ['Juniper']), 'Juniper wrote. Met [name removed] about the fence.', "a one-word company isn't part of a person's name");
  assert.equal(clean('Harbor Blackwood sent a price, and so did Alder Finch.', ['Harbor Blackwood, LLC', 'Pine Marsh / Alder Finch (gates)']), 'Harbor Blackwood sent a price, and so did Alder Finch.', 'a company is known without its ending or note');
  assert.equal(clean('Call 555-0142 or write to dana@example.org by 6:00 PM on May 3, 2027.'), 'Call [contact removed] or write to [contact removed] by 6:00 PM on May 3, 2027.');
  assert.equal(clean('The 2027 Budget passed. Owners have 30 days. It costs $1,200.00.'), 'The 2027 Budget passed. Owners have 30 days. It costs $1,200.00.');
  const both = cleanTexts(['Dana Reed asked about the gate.', "Fixed Dana's gate."]);
  assert.equal(both[1].text, "Fixed [name removed]'s gate.", 'a name found in one item is taken out of the others');
  assert.equal(cleanTexts(['Sent Dana Reed a payment plan.'])[0].hold, true, "an owner's money is held back whole");
  assert.equal(clean("I'm sure. Don't ask Dana Reed, I'm told she's away. I'm sorry."), "I'm sure. Don't ask [name removed], I'm told she's away. I'm sorry.");
  assert.equal(clean('Hi Dana, thanks. Okay Riley, over to you.', ['Riley Stone']), 'Hi [name removed], thanks. Okay Riley, over to you.', 'a greeting and an owner');
  assert.equal(clean('Riley called. Met Riley Brooks, and Riley paid.', ['Riley Stone']), '[name removed] called. Met [name removed], and [name removed] paid.', "a director's first name isn't kept when an owner has it, too");
  assert.equal(clean('Got a bid from Otter River.'), 'Got a bid from Otter River.');
  assert.equal(mayName('The gate code went to Dana today.'), true);
  assert.equal(mayName('The gate code went to the crew today.'), false);
});

test('a management report is read into items, contracts and dates', () => {
  const { data, problems, removed } = manage(sampleManagement('2027-04-07', 1), ['Juniper']);
  assert.deepEqual(problems, []);
  assert.equal(removed, 0);
  assert.equal(data!.date, '2027-04-07');
  assert.equal(data!.notice, undefined);
  assert.deepEqual(data!.items.map((i) => `${i.section} ${i.mark}`), ['done A', 'done B', 'done C', 'done D', 'process A', 'process B', 'board A', 'board B']);
  assert.deepEqual(data!.contracts.map((c) => [c.type, c.endsOn, c.cost]), [['Management', '2027-05-31', '$900/month'], ['Landscape', '2028-03-31', '$1,400/month'], ['Trees', null, 'Hourly']]);
  assert.deepEqual(manage('Hello').problems.length, 2);
});

test('a wrong weekday in the notice is noticed', () => {
  const { data } = manage(sampleManagement('2027-04-07', 0).replace('Wednesday', 'Thursday'));
  assert.deepEqual(data!.notice, { date: '2027-04-07', weekday: 'Thursday' });
  assert.ok(titles(checkManagement([data!], { day: '2027-04-01' })).includes('The notice says Thursday, but April 7, 2027 is a Wednesday'));
});

test("one owner's account is left out of a management report whole", () => {
  const { data } = manage(sampleManagement('2027-04-07', 0).replace('Replaced two broken sprinkler heads by the green.', 'Set up a payment plan with Dana Reed for the past due balance.'));
  const held = data!.items.find((i) => i.held)!;
  assert.equal(held.text, HELD_TEXT);
  assert.ok(!JSON.stringify(data).includes('Reed'));
});

test('stalled work, dropped work and contracts past their dates are asked about', () => {
  const reports = ['2027-01-06', '2027-04-07', '2027-07-07'].map((d, i) => manage(sampleManagement(d, i)).data!);
  const asked = titles(checkManagement(reports, { day: '2027-07-01' }).filter((f) => f.level === 'ask'));
  assert.ok(asked.includes('"Scan the old meeting minutes for the website" has been in process since January 6, 2027'), asked.join('\n'));
  assert.ok(asked.includes('Juniper Property Services (sample) (management) is listed with an end date of May 31, 2027'));
  assert.ok(asked.includes('"Price new signs for the guest spaces" is no longer mentioned'));
  assert.deepEqual(openInDone(reports[1]).map((i) => i.mark), ['B', 'C']);
  assert.equal(sameItem('Painting the Orchard Lane fences', 'The Orchard Lane fence was painted'), true);
  assert.equal(sameItem('Trim the trees by the pond', 'Replace the pond pump'), false);
});

test('report items are matched to the projects they are about', () => {
  const report = manage(sampleManagement('2027-07-07', 2)).data!;
  const found = matchProjects(report, [
    { id: 'G-1', title: 'Replace the pond fountain pump', vendor: 'Pondside Pumps (sample)' },
    { id: 'E-1', title: 'Repaint the Orchard Lane fences' },
    { id: 'A-1', title: 'Fix the pool gate lock' },
  ]);
  assert.deepEqual(found.map((m) => m.id), ['G-1', 'E-1']);
});

test('a report goes from the text box to a preview to the database, without its owner pages', async () => {
  const e = env();
  const period = addMonths(now, -2);
  const text = `${sampleFinancials(period, 0)}\n\n=== page 3 ===\nOwner Balances\nCasey Morgan 21 Maple Court 412.00`;
  const preview = await post(e, '/desk/board/reports/add?kind=financial', { text, source: 'https://example.org/files', step: 'preview' });
  assert.equal(preview.status, 200);
  const page = await preview.text();
  assert.match(page, /Save/);
  assert.ok(!page.includes('Casey Morgan') && !page.includes('412.00'), 'the owner page is gone from the preview and its hidden form');
  assert.equal((await listReports(e.DB!)).financials.length, 0, 'a preview saves nothing');
  const saved = await post(e, '/desk/board/reports/add?kind=financial', { text, source: '', step: 'save' });
  assert.equal(saved.status, 303);
  assert.match(saved.headers.get('location')!, /^\/desk\/board\/reports\/1\?saved=1$/);
  const [report] = (await listReports(e.DB!)).financials;
  assert.equal(report.period, period);
  assert.ok(!JSON.stringify(report).includes('Morgan'));
  for (const path of ['/desk/board/reports', '/desk/board/reports/1', '/desk/board/reports/money', '/desk/board/reports/questions']) assert.equal((await get(e, path)).status, 200, path);
});

test('text that is not a report, and a link that is not https, go back with what was typed', async () => {
  const e = env();
  const owners = await post(e, '/desk/board/reports/add', { text: 'Owner Balances\nCasey Morgan 12.00', step: 'preview' });
  assert.equal(owners.status, 422);
  assert.match(await owners.text(), /Only pages with owners(&#39;|') or bank details were found/);
  const link = await post(e, '/desk/board/reports/add', { text: sampleFinancials(addMonths(now, -2), 0), source: 'javascript:alert(1)', step: 'save' });
  assert.equal(link.status, 422);
  assert.match(await link.text(), /has to start with https/);
  assert.equal((await listReports(e.DB!)).financials.length, 0);
});

test("a management report is saved with the reviewer's own wording", async () => {
  const e = env();
  const text = sampleManagement(now, 1).replace('Sent the parking rules draft to the board.', 'Met Dana Reed about the parking rules.');
  const preview = await (await post(e, '/desk/board/reports/add?kind=management', { text, step: 'preview' })).text();
  assert.match(preview, /\[name removed\]/);
  const boxes = [...preview.matchAll(/name="(item-\d+)"/g)].map((m) => m[1]);
  assert.equal(boxes.length, 8);
  const saved = await post(e, '/desk/board/reports/add?kind=management', { text, step: 'save', ...Object.fromEntries(boxes.map((b) => [b, b === 'item-1' ? 'My own words' : b === 'item-2' ? '' : `About ${b}`])) });
  assert.equal(saved.status, 303);
  const [report] = (await listReports(e.DB!)).management;
  assert.equal(report.data.items.length, 7, 'an emptied item is left out');
  assert.equal(report.data.items[1].text, 'My own words');
});

test('a second report for a month replaces the first, which is kept, and one can be taken off', async () => {
  const e = env();
  const data = read(sampleFinancials('2027-03', 2));
  const first = await addReport(e.DB!, { kind: 'financial', data }, null, staff);
  const changed = structuredClone(data);
  changed.budget.find((b) => b.code === '6200')!.year[0] += 5000;
  const second = await addReport(e.DB!, { kind: 'financial', data: changed }, null, staff);
  const reports = await listReports(e.DB!);
  assert.deepEqual([reports.financials.map((r) => r.id), reports.earlier.map((r) => r.id)], [[second], [first]]);
  assert.match(await (await get(e, `/desk/board/reports/${second}`)).text(), /\$1,940\.00 became \$1,990\.00/);
  assert.equal((await post(e, `/desk/board/reports/${second}`, { 'form-action': 'remove' })).status, 303);
  assert.deepEqual((await listReports(e.DB!)).financials.map((r) => r.id), [first]);
  assert.equal((await get(e, `/desk/board/reports/${second}`)).status, 404);
});

test('suggested questions wait for a person, and are never suggested twice', async () => {
  const e = env();
  for (const [i, back] of [[0, 3], [1, 2]]) await addReport(e.DB!, { kind: 'financial', data: read(sampleFinancials(addMonths(now, -back), i + 4)) }, null, staff);
  const reports = ['2027-01-06', '2027-04-07', '2027-07-07'].map((d, i) => manage(sampleManagement(d, i)).data!);
  for (const data of reports) await addReport(e.DB!, { kind: 'management', data }, null, staff);
  const page = await (await get(e, '/desk/board/reports/questions')).text();
  const keys = [...page.matchAll(/name="key-(\d+)" value="([^"]+)"/g)].map((m) => [m[1], m[2].replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'")]);
  assert.ok(keys.length >= 3, `${keys.length} suggestions`);
  assert.equal((await listQuestions(e.DB!)).length, 0, 'looking saves nothing');
  const fields = Object.fromEntries(keys.flatMap(([n, key]) => [[`key-${n}`, key], [`text-${n}`, `Question ${n}`]]));
  await post(e, '/desk/board/reports/questions', { 'form-action': 'decide', ...fields, 'keep-0': '1', 'key-99': 'made:up', 'text-99': 'Not a finding', 'keep-99': '1' });
  const saved = await listQuestions(e.DB!);
  assert.equal(saved.length, keys.length, 'a made-up key is ignored');
  assert.equal(saved.filter((q) => q.status === 'kept').length, 1);
  assert.doesNotMatch(await (await get(e, '/desk/board/reports/questions')).text(), /name="key-0"/);
  const kept = saved.find((q) => q.status === 'kept')!;
  await post(e, '/desk/board/reports/questions', { 'form-action': 'asked', ids: String(kept.id) });
  await post(e, '/desk/board/reports/questions', { 'form-action': 'answer', id: String(kept.id), answer: 'It was renewed.' });
  const after = (await listQuestions(e.DB!)).find((q) => q.id === kept.id)!;
  assert.deepEqual([after.status, after.asked_on, after.answer], ['answered', now, 'It was renewed.']);
});

test("a report's item can fill in a project's next step, and nothing changes until it's saved", async () => {
  const e = env();
  await addItem(e.DB!, 'project', { id: 'G-1', title: 'Replace the pond fountain pump', next: 'Get three bids.' }, staff);
  const id = await addReport(e.DB!, { kind: 'management', data: manage(sampleManagement(now, 2)).data! }, null, staff);
  const report = await (await get(e, `/desk/board/reports/${id}`)).text();
  const link = /\/desk\/board\/projects\/G-1\?suggest=\d+\.\d+/.exec(report)?.[0];
  assert.ok(link, 'the report page suggests an update');
  const project = await (await get(e, link!)).text();
  assert.match(project, /Get three bids\.\n[^<]*management report: Received a second fountain pump bid/);
  assert.equal((await getItem(e.DB!, 'project', 'G-1'))!.fields.next, 'Get three bids.');
  assert.equal((await get(e, '/desk/board/projects/G-1?suggest=999.1')).status, 200, 'an old link still opens the project');
});

test('open questions are never lost behind newer ones, and a decided one never comes back', async () => {
  const e = env();
  await decideQuestions(e.DB!, [{ key: 'old:kept', text: 'Still waiting to be sent.', keep: true }, { key: 'old:dropped', text: 'Left out long ago.', keep: false }], staff);
  const more = Array.from({ length: 320 }, (_, i) => ({ key: `new:${i}`, text: `Question ${i}`, keep: false }));
  await decideQuestions(e.DB!, more, staff);
  const listed = await listQuestions(e.DB!);
  assert.equal(listed[0].key, 'old:kept', 'the oldest open question is listed');
  assert.equal(listed.length, 301);
  const finding = (key: string) => ({ key, level: 'ask' as const, title: key, text: key, question: `${key}?` });
  assert.deepEqual((await suggestedQuestions(e.DB!, [finding('old:dropped'), finding('old:kept'), finding('fresh')])).map((f) => f.key), ['fresh']);
  await decideQuestions(e.DB!, Array.from({ length: 120 }, (_, i) => ({ key: `ready:${i}`, text: `Ready ${i}`, keep: true })), staff);
  const ready = (await listQuestions(e.DB!)).filter((q) => q.status === 'kept').map((q) => q.id);
  await markAsked(e.DB!, ready, now, staff);
  assert.equal((await listQuestions(e.DB!)).filter((q) => q.status === 'asked').length, 121, 'a long list is marked whole');
});

test('every item of a management report is on its saved page, whatever its heading', async () => {
  const e = env();
  const { data } = manage(sampleManagement(now, 1).replace('IV. Contacts and contracts', 'IV. Neighborhood events\nA. The spring picnic is on the green.\nV. Contacts and contracts'));
  assert.equal(data!.items.find((i) => i.text.includes('picnic'))!.section, 'other');
  const id = await addReport(e.DB!, { kind: 'management', data: data! }, null, staff);
  const html = await (await get(e, `/desk/board/reports/${id}`)).text();
  assert.match(html, /Also in the report<\/h2><ul class="ritems"><li>The spring picnic is on the green\./);
  assert.match(await (await get(e, '/desk/board/reports')).text(), /Expected /, 'the next month is expected, not owed');
});

test('a chart of zeros has a scale, and a missing month breaks the line', () => {
  const points = (values: Array<number | null>) => values.map((value, i) => ({ label: `M${i}`, name: `Month ${i}`, value }));
  for (const svg of [lineChart(points([0, 0, 0]), 'Zeros.'), columnChart(points([0, 0]), 'Zeros.')]) assert.doesNotMatch(svg, /NaN|Infinity/);
  const line = (values: Array<number | null>) => /class="line" d="([^"]*)"/.exec(lineChart(points(values), 'Balance.'))![1].replace(/[\d. ]+/g, '');
  assert.equal(line([1, 2, 3]), 'MLL');
  assert.equal(line([null, 1, 2, null, null, 3, 4]), 'MLML');
  assert.equal(line([1, null, 2]), 'MM');
});

test('the front page says when a report is late, new or has questions ready', async () => {
  const e = env();
  const cards = async () => titles((await boardSummary(e.DB!, pack, now)).needs).join('\n');
  assert.doesNotMatch(await cards(), /report/i, 'a board that never added one is not behind');
  await addReport(e.DB!, { kind: 'financial', data: read(sampleFinancials(addMonths(now, -4), 0)) }, null, staff);
  assert.match(await cards(), /report/i);
  assert.equal((await get(e, '/desk/board')).status, 200);
});

test('reports are only for staff, only when the pack turns them on, and viewers get no forms', async () => {
  const e = env();
  const off = { ...pack, board: { ...pack.board!, reports: undefined } } as Pack;
  assert.equal((await get(e, '/desk/board/reports', off)).status, 404);
  assert.ok(!(await (await get(e, '/desk/board', off)).text()).includes('/desk/board/reports'));
  const viewer: DeskUser = { who: 'viewer', canAct: false };
  assert.doesNotMatch(await (await get(e, '/desk/board/reports', pack, viewer)).text(), /reports\/add/);
  assert.equal((await post(e, '/desk/board/reports/add', { text: 'x' }, viewer)).status, 403);
  assert.notEqual((await get({ DB: e.DB, STAFF_EMAILS: staff }, '/desk/board/reports')).status, 200);
});

test('only the pages that read files may run a script', async () => {
  const e = env();
  const csp = async (path: string) => (await get(e, path)).headers.get('content-security-policy') || '';
  assert.match(await csp('/desk/board/reports'), /script-src 'none'/);
  const reader = await csp('/desk/board/reports/add');
  assert.match(reader, /script-src 'self'/);
  assert.doesNotMatch(reader, /script-src[^;]*unsafe/);
  assert.match(await (await get(e, '/desk/board/reports/add')).text(), /<script type="module" src="\/reader\/reader-[a-z0-9]+\.js"/i);
  assert.ok(readFileSync(new URL(`../src/generated/public/reader/${pack.reader!.js}`, import.meta.url)).length > 1000, 'the script the page names was built');
});

test('the pack check catches report settings that cannot work', () => {
  const errors = (reports: unknown) => validatePack({ ...pack, board: { ...pack.board, reports } } as Pack).join('\n');
  assert.equal(errors({}), '');
  assert.match(errors([]), /board\.reports must be a group of settings/);
  assert.match(errors({ financials: { due: 31 } }), /financials\.due/);
  assert.match(errors({ management: { due: 5, from: 'January' } }), /management\.from/);
  assert.match(errors({ known: 'Casey' }), /known must be a list/);
  assert.match(errors({ insuredLimit: -1 }), /insuredLimit/);
  assert.ok(dueDate(now, 1, 'calendar') > now);
});
