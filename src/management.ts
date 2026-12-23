// Reads a manager's written report: what was finished, what is in process, what needs the board, and
// the list of contracts. Plain rules, no AI. docs/reports.md shows the layout it reads.

import type { ReportPage } from './report-text.ts';
import { cleanTexts } from './private-text.ts';

export type ItemSection = 'done' | 'process' | 'board' | 'other';

export interface ManagementItem {
  section: ItemSection;
  /** Its letter or number in the report, such as "C". */
  mark: string;
  text: string;
  page: number;
  /** Set when the text was left out because it's about one owner's account. */
  held?: boolean;
}

export interface Contract {
  type: string;
  vendor: string;
  /** As written: a date, "Season", "N/A" or nothing. */
  ends: string;
  /** The date in `ends`, when it is one. */
  endsOn: string | null;
  cost: string;
}

/** A total the report gives in words, such as "Utilities – Totaled $120.00, which was favorable to budget by $5.00". */
export interface StatedTotal {
  name: string;
  cents: number;
  /** Over budget is negative. */
  against: number;
}

export interface ManagementData {
  /** The meeting or report date at the top, YYYY-MM-DD. */
  date: string;
  /** The date and weekday the notice gives for the meeting, when it differs from the top or from the calendar. */
  notice?: { date: string; weekday: string };
  items: ManagementItem[];
  contracts: Contract[];
  totals: StatedTotal[];
  /** The month the totals are for, YYYY-MM. */
  totalsFor: string | null;
}

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
const MONTH_DAY = /\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),?\s+(\d{4})\b/;
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
// Word's own bullets come out of a PDF as characters from the private range.
const BULLET = /^[•·▪◦‣\ue000-\uf8ff*-]\s+/;
export const HELD_TEXT = "Left out: it's about one owner's account.";

function readLongDate(text: string): string | null {
  const m = MONTH_DAY.exec(text);
  if (m) return `${m[3]}-${String(MONTHS.indexOf(m[1].toLowerCase()) + 1).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  const n = /\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/.exec(text);
  return n ? `${n[3]}-${n[1].padStart(2, '0')}-${n[2].padStart(2, '0')}` : null;
}

export function weekdayOf(date: string): string {
  return WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()];
}

function sectionKind(title: string): ItemSection | 'finance' | 'members' | 'contracts' {
  if (/\b(completed|accomplished|finished|done)\b/i.test(title)) return 'done';
  if (/\b(in process|in progress|ongoing|pending|open items|underway)\b/i.test(title)) return 'process';
  if (/\bboard (members|of directors &|roster|and terms)|\bterms\b/i.test(title)) return 'members';
  if (/\b(contacts?|contracts?|vendors?)\b/i.test(title)) return 'contracts';
  if (/\b(financial|finances)\b/i.test(title)) return 'finance';
  if (/\b(review|discussion|decision|approval|board action|new business|action required)\b/i.test(title)) return 'board';
  return 'other';
}

function readContracts(lines: string[]): Contract[] {
  const out: Contract[] = [];
  let withEnds = false;
  for (const line of lines) {
    if (/^if you have any questions|^thank you|^sincerely/i.test(line)) break;
    const cells = line.split(/\s{3,}/).map((c) => c.trim()).filter(Boolean);
    if (/^type\b/i.test(line) && /vendor|company|name/i.test(line)) {
      withEnds = /expir|end|renew|term/i.test(line);
      continue;
    }
    // A price that wraps onto its own line belongs to the vendor above.
    if (cells.length === 1 && /^\$/.test(cells[0]) && out.length) {
      const last = out[out.length - 1];
      last.cost = [last.cost, cells[0]].filter(Boolean).join('; ');
      continue;
    }
    if (cells.length < 2) continue;
    const rest = cells.slice(2);
    const cost = rest.find((c) => /\$|\bT&M\b|hourly|\/month/i.test(c)) || '';
    const ends = withEnds ? rest.find((c) => c !== cost && !/^x*\d{4,}$/i.test(c)) || '' : '';
    out.push({ type: cells[0], vendor: cells[1], ends, endsOn: readLongDate(ends), cost });
  }
  return out;
}

const cents = (s: string) => Math.round(Number(s.replace(/[^\d.]/g, '')) * 100);

function readTotals(text: string): StatedTotal[] {
  const out: StatedTotal[] = [];
  for (const m of text.matchAll(/([A-Z][\w&,' -]{2,60}?)\s+[–-]\s+Total(?:ed|s)?\s+\$([\d,]+\.\d\d),?\s+which (?:was|is)\s+(?:(un)?favorable to budget by \$([\d,]+\.\d\d)|(equal to budget))/g)) {
    out.push({ name: m[1].trim(), cents: cents(m[2]), against: m[5] ? 0 : cents(m[4]) * (m[3] ? -1 : 1) });
  }
  return out;
}

/** Reads a management report's pages. `known` holds names to keep besides the ones the report itself lists. */
export function readManagement(pages: ReportPage[], known: string[] = []): { data: ManagementData | null; problems: string[]; removed: number } {
  const lines = pages.flatMap((p) => p.text.split('\n').map((l) => ({ text: l.trim(), page: p.page }))).filter((l) => l.text);
  const top = lines.find((l) => /\b(meeting date|report date|date)\s*:/i.test(l.text) && readLongDate(l.text)) || lines.find((l) => readLongDate(l.text));
  const date = top ? readLongDate(top.text) : null;
  const sections: Array<{ kind: ReturnType<typeof sectionKind>; lines: typeof lines }> = [];
  const items: ManagementItem[] = [];
  let next = 0;
  let mark = '';
  let current: ManagementItem | null = null;
  let intro = '';
  for (const l of lines) {
    const roman = /^([IVX]{1,4})\.\s+(.+)$/.exec(l.text);
    // "I." is also the letter after H, and "V." the one after U.
    if (roman && roman[1] === ROMAN[next] && roman[1] !== mark) {
      sections.push({ kind: sectionKind(roman[2].split(/:|\s[–-]\s/)[0]), lines: [{ text: roman[2], page: l.page }] });
      next += 1;
      mark = 'A';
      current = null;
      continue;
    }
    const section = sections[sections.length - 1];
    if (!section) {
      intro += ` ${l.text}`;
      continue;
    }
    if (/^(if you have any questions|thank you,?$|sincerely)/i.test(l.text)) break;
    section.lines.push(l);
    const kind = section.kind;
    if (kind === 'finance' || kind === 'members' || kind === 'contracts') continue;
    const item = /^([A-Z]{1,2}|\d{1,2})[.)]\s+(.+)$/.exec(l.text);
    if (item && (item[1] === mark || /^\d+$/.test(item[1]))) {
      current = { section: kind, mark: item[1], text: item[2], page: l.page };
      items.push(current);
      mark = mark === 'Z' ? 'AA' : mark.length === 1 ? String.fromCharCode(mark.charCodeAt(0) + 1) : `A${String.fromCharCode(mark.charCodeAt(1) + 1)}`;
    } else if (current) current.text += BULLET.test(l.text) ? `\n${l.text.replace(BULLET, '- ')}` : ` ${l.text}`;
  }
  const problems: string[] = [];
  if (!date) problems.push("The report's date was not found.");
  if (!items.length) problems.push('No lettered items were found, such as "A. Scheduled the gutter cleaning."');
  if (problems.length || !date) return { data: null, problems, removed: 0 };

  const of = (kind: string) => sections.filter((s) => s.kind === kind).flatMap((s) => s.lines.map((l) => l.text));
  const contracts = readContracts(of('contracts').slice(1));
  // Directors the report lists, so their names aren't taken for owners'.
  const members = of('members').slice(1).map((l) => l.split(/\s{3,}/)[0].trim()).filter((n) => /^\p{Lu}[\p{L}'’-]+(\s+\p{Lu}[\p{L}'’.-]*)+$/u.test(n) && !/^(name|vacant)\b/i.test(n));
  const money = of('finance').join(' ');
  const figuresFor = readLongDate(money);

  // Short bullets under an item are nearly always a list of people, such as who took a garden plot.
  const plain = items.map((i) => i.text.replace(/(?:\n- (?:\p{Lu}[\p{L}'’.-]*\s*){1,3}(?:\([^)\n]*\))?(?=\n|$))+/gu, '\n- [list of names removed]'));
  const cleaned = cleanTexts(plain, { known: [...known, ...members, ...contracts.map((c) => c.vendor)] });
  let removed = 0;
  items.forEach((i, n) => {
    const c = cleaned[n];
    removed += c.removed + (plain[n] !== i.text ? 1 : 0);
    i.text = c.hold ? HELD_TEXT : c.text;
    if (c.hold) i.held = true;
  });

  const said = /scheduled for (\w+day),\s+(.{8,30}?\d{4})/i.exec(intro);
  const saidDate = said ? readLongDate(said[2]) : null;
  const notice = said && saidDate && (saidDate !== date || weekdayOf(saidDate).toLowerCase() !== said[1].toLowerCase()) ? { date: saidDate, weekday: said[1] } : undefined;
  return {
    data: { date, ...(notice ? { notice } : {}), items, contracts, totals: readTotals(money), totalsFor: figuresFor?.slice(0, 7) || null },
    problems,
    removed,
  };
}
