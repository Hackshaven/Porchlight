// Compares a management report with the ones before it, with the board's own projects and with the
// financial reports: what's new, what has stalled, which contracts have run out, what isn't mentioned.

import { daysBetween } from './clocks.ts';
import type { FinancialData } from './financials.ts';
import { dayLabel, listWords, money, monthLabel, type Finding } from './findings.ts';
import { weekdayOf, type Contract, type ManagementData, type ManagementItem } from './management.ts';

const CONTRACT_NOTICE_DAYS = 60;

const COMMON = new Set('about after again against already also another any are back because been before being board both but can could did does done down each for from had has have her him his how include included into its itself just list made make management manager may more most need needs new next not now off once one only other our out over per regarding review same see sent she should some such than that the their them then there these they this those through too under until update updates was were what when where which while who will with would year years your association community hoa homeowner homeowners owner owners'.split(' '));

/** A word cut to its stem, so "painting", "painted" and "paint" match. */
function stem(word: string): string {
  const w = word.replace(/['’]s?$/, '').replace(/(?<=[^s])s$/, '');
  return w.replace(/(?:ment|ing|ed|e|ion|er|al)$/, (end) => (w.length - end.length >= 4 ? '' : end)).replace(/([^aeiouls])\1$/, '$1');
}

function wordsOf(text: string): Set<string> {
  // Short words count only in capitals, such as CD.
  const found = [...(text.toLowerCase().match(/[\p{L}'’]{3,}/gu) || []), ...(text.match(/\b[A-Z]{2}s?\b/g) || []).map((w) => w.slice(0, 2).toLowerCase())];
  return new Set(found.filter((w) => !COMMON.has(w)).map(stem));
}

/** An item's text without the status some managers put at its end, and that status. */
export function splitStatus(text: string): { text: string; status: string } {
  const m = /^(.*\S)\s+[–—-]\s+((?:still |now )?(?:ongoing|on going|underway|pending|in process|in progress|scheduled|on hold|complete|completed|tbd|waiting\b.*))\.?$/i.exec(text);
  return m ? { text: m[1], status: m[2] } : { text, status: '' };
}

// Every item is compared with every item of the reports before it, so each one's words are kept.
const topics = new Map<string, Set<string>>();
function topicOf(text: string): Set<string> {
  let found = topics.get(text);
  if (!found) {
    if (topics.size > 2000) topics.clear();
    topics.set(text, (found = wordsOf(splitStatus(text).text)));
  }
  return found;
}

/** Whether two items are about the same thing: most of the shorter one's words are in the other. */
export function sameItem(a: string, b: string): boolean {
  const [x, y] = [topicOf(a), topicOf(b)];
  const [small, large] = x.size <= y.size ? [x, y] : [y, x];
  if (!small.size) return false;
  let shared = 0;
  for (const w of small) if (large.has(w)) shared += 1;
  // A few shared words in a long item say little, so the two must also be of a similar size.
  return shared >= Math.min(2, small.size) && shared / small.size >= 0.7 && small.size / large.size >= 0.34;
}

const of = (r: ManagementData, section: ManagementItem['section']) => r.items.filter((i) => i.section === section && !i.held);

export interface StalledItem {
  item: ManagementItem;
  /** The date of the first report in a row that listed it as in process. */
  since: string;
  reports: number;
}

/** In-process items and how long each has been listed. */
export function inProcess(reports: ManagementData[]): StalledItem[] {
  const latest = reports[reports.length - 1];
  return of(latest, 'process').map((item) => {
    let i = reports.length - 1;
    while (i > 0 && of(reports[i - 1], 'process').some((x) => sameItem(x.text, item.text))) i--;
    return { item, since: reports[i].date, reports: reports.length - i };
  });
}

/** Finished items that aren't in the last few reports, and the routine ones that are. */
export function newlyDone(reports: ManagementData[]): { fresh: ManagementItem[]; routine: ManagementItem[] } {
  const latest = reports[reports.length - 1];
  const before = reports.slice(-4, -1);
  const fresh: ManagementItem[] = [];
  const routine: ManagementItem[] = [];
  for (const item of latest.items.filter((i) => i.section === 'done')) {
    const times = item.held ? 0 : before.filter((r) => of(r, 'done').some((x) => sameItem(x.text, item.text))).length;
    (times >= Math.min(2, before.length) && before.length ? routine : fresh).push(item);
  }
  return { fresh, routine };
}

const STILL_OPEN = /\b(waiting (?:on|for|to)|awaiting|unable to|has not|have not|hasn['’]t|haven['’]t|yet to|not yet|pending|has begun|have begun|will (?:include|provide|follow|expedite|discuss)|requested (?:that|a |an )|asked for|under review|working with|as (?:to )?when we can expect|determine)\b/i;

/** Items listed as finished whose own words say something is still to come. */
export function openInDone(report: ManagementData): ManagementItem[] {
  return of(report, 'done').filter((i) => STILL_OPEN.test(i.text));
}

const contractKey = (c: Contract) => `${c.type}|${c.vendor}`.toLowerCase().replace(/[^\p{L}\d|]+/gu, ' ').trim();

export interface CheckOptions {
  /** Today, YYYY-MM-DD. */
  day: string;
  /** Financial reports, one per month, to compare the totals the manager wrote with. */
  financials?: FinancialData[];
}

/** What stands out in the latest management report. `reports` is oldest first. */
export function checkManagement(reports: ManagementData[], { day, financials = [] }: CheckOptions): Finding[] {
  const latest = reports[reports.length - 1];
  if (!latest) return [];
  const before = reports[reports.length - 2];
  const said = dayLabel(latest.date);
  const out: Finding[] = [];

  for (const s of inProcess(reports)) {
    if (s.reports < 3) continue;
    const { text, status } = splitStatus(s.item.text);
    out.push({
      key: `stalled:${[...wordsOf(text)].sort().join('-').slice(0, 80)}`,
      level: 'ask',
      title: `"${text}" has been in process since ${dayLabel(s.since)}`,
      text: `It's in all ${s.reports} reports from then to ${said}${status ? `, listed as "${status}"` : ''}, with no detail on what is left.`,
      question: `"${text}" has been listed as ${status ? status.toLowerCase() : 'in process'} since ${dayLabel(s.since)}. What is left to do, and when will it be finished?`,
    });
  }

  for (const c of latest.contracts) {
    if (!c.endsOn) continue;
    const left = daysBetween(day, c.endsOn);
    if (left > CONTRACT_NOTICE_DAYS) continue;
    const past = left < 0;
    out.push({
      key: `contract:${contractKey(c)}:${c.endsOn}`,
      level: 'ask',
      title: `${c.vendor} (${c.type.toLowerCase()}) ${past ? 'is listed with an end date of' : 'ends on'} ${dayLabel(c.endsOn)}`,
      text: past ? `The ${said} report still gives that date, which has passed. It may have been renewed without the list being updated.` : `That is ${left} days away, going by the ${said} report.`,
      question: past
        ? `The contact list in the ${said} report shows ${c.vendor} (${c.type.toLowerCase()}) ending ${dayLabel(c.endsOn)}. Was it renewed, until when and at what price? Please send the board the current agreement and update the list.`
        : `${c.vendor} (${c.type.toLowerCase()}) ends on ${dayLabel(c.endsOn)}. What are the renewal terms, how much notice does it take to change, and should the board get other bids?`,
    });
  }

  if (before) {
    for (const c of latest.contracts) {
      const then = before.contracts.find((b) => b.type.toLowerCase() === c.type.toLowerCase() && (contractKey(b) === contractKey(c) || before.contracts.filter((x) => x.type === b.type).length === 1));
      if (!then) continue;
      const changes = [
        contractKey(then) !== contractKey(c) && !sameItem(then.vendor, c.vendor) ? `vendor from ${then.vendor} to ${c.vendor}` : '',
        then.ends !== c.ends && then.ends && c.ends ? `end date from ${then.ends} to ${c.ends}` : '',
        then.cost !== c.cost && then.cost && c.cost ? `price from ${then.cost} to ${c.cost}` : '',
      ].filter(Boolean);
      if (changes.length) out.push({ key: `contract-changed:${contractKey(c)}:${latest.date}`, level: 'note', title: `${c.type}: the ${listWords(changes)}`, text: `Changed between the ${dayLabel(before.date)} and ${said} reports.` });
    }
    for (const gone of of(before, 'process')) {
      if (latest.items.some((i) => sameItem(i.text, gone.text))) continue;
      const { text } = splitStatus(gone.text);
      out.push({
        key: `gone:${[...wordsOf(text)].sort().join('-').slice(0, 80)}`,
        level: 'ask',
        title: `"${text}" is no longer mentioned`,
        text: `It was in process in the ${dayLabel(before.date)} report. The ${said} report doesn't list it as finished or in process.`,
        question: `"${text}" was in process in the ${dayLabel(before.date)} report and isn't in the ${said} one. Was it finished?`,
      });
    }
  }

  const books = latest.totalsFor ? financials.find((f) => f.period === latest.totalsFor) : undefined;
  if (books) {
    const off = latest.totals.flatMap((t) => {
      const total = books.budgetTotals.find((b) => b.name.toLowerCase() === t.name.toLowerCase());
      return total && Math.abs(total.cents[3] - t.cents) > 2 ? [`${t.name}: ${money(t.cents)} in the report, ${money(total.cents[3])} in the financials`] : [];
    });
    if (off.length) {
      out.push({
        key: `totals:${latest.date}`,
        level: 'ask',
        title: `Totals in the report don't match the ${monthLabel(latest.totalsFor!)} financials`,
        text: `${off.join('; ')}.`,
        question: `Some year-to-date totals in the ${said} report don't match the ${monthLabel(latest.totalsFor!)} financial report: ${off.join('; ')}. Which is right?`,
      });
    }
  }

  if (latest.notice) {
    const { date, weekday } = latest.notice;
    const real = weekdayOf(date);
    out.push({
      key: `notice:${latest.date}`,
      level: latest.date >= day ? 'ask' : 'note',
      title: date === latest.date ? `The notice says ${weekday}, but ${dayLabel(date)} is a ${real}` : `The notice gives two dates: ${said} and ${dayLabel(date)}`,
      text: 'Someone reading only one of them could miss the meeting.',
      question: date === latest.date ? `The report calls the meeting on ${weekday}, ${dayLabel(date)}, but that day is a ${real}. Which is right?` : `The report is dated for ${said}, but the notice in it says ${weekday}, ${dayLabel(date)}. Which is right?`,
    });
  }
  return [...out.filter((f) => f.level === 'ask'), ...out.filter((f) => f.level === 'note')];
}

/** The parts of a project that say what it's about. */
export interface ProjectText {
  id: string;
  title: string;
  vendor?: string;
}

export interface ProjectMatch {
  id: string;
  items: ManagementItem[];
}

/**
 * Which items of a report are about which projects, by the words they share. A word in one project's
 * title counts for more than one in several. An item can be about two projects.
 */
export function matchProjects(report: ManagementData, projects: ProjectText[]): ProjectMatch[] {
  const titles = projects.map((p) => wordsOf(p.title));
  const sets = projects.map((p, i) => new Set([...titles[i], ...wordsOf((p.vendor || '').replace(/\(.*?\)/g, ''))]));
  const uses = new Map<string, number>();
  for (const s of sets) for (const w of s) uses.set(w, (uses.get(w) || 0) + 1);
  const found = new Map<string, ManagementItem[]>();
  for (const item of report.items) {
    if (item.held) continue;
    const said = wordsOf(item.text);
    const scores = sets.map((s, i) => {
      const shared = [...s].filter((w) => said.has(w));
      const inTitle = shared.filter((w) => titles[i].has(w)).length;
      // Two words in common, or the only word there is. A vendor's name alone isn't enough: one
      // vendor can be on several jobs.
      const enough = inTitle >= 1 && (shared.length >= 2 || inTitle === titles[i].size);
      return enough ? shared.reduce((sum, w) => sum + 1 / uses.get(w)!, 0) : 0;
    });
    const top = Math.max(0, ...scores);
    if (top < 1) continue;
    scores.forEach((score, i) => {
      if (score >= Math.max(1, top * 0.6)) found.set(projects[i].id, [...(found.get(projects[i].id) || []), item]);
    });
  }
  return projects.filter((p) => found.has(p.id)).map((p) => ({ id: p.id, items: found.get(p.id)! }));
}
