// Homes in the county's public record: the links to each home's own page there, the deeds that
// scripts/sales.ts copies once a month, and whether the fee on each sale shows up in the manager's
// reports. No owner is named anywhere in it. See docs/property.md.

import type { Need } from './board.ts';
import type { Database } from './db.ts';
import type { FinancialReport } from './reports.ts';
import type { Pack, PropertyPack, SaleFee } from './types.ts';
import { dueDate } from './clocks.ts';
import { dayLabel, listWords, money, monthLabel, type Finding } from './findings.ts';

/** The county's own pages about a home, with its account number filled in. */
export function countyPages(property: PropertyPack | undefined, home: string): Array<{ name: string; href: string }> {
  const account = property && Object.hasOwn(property.accounts, home) ? property.accounts[home] : undefined;
  return account ? (property!.pages || []).map((p) => ({ name: p.name, href: p.url.replace('{account}', encodeURIComponent(account)) })) : [];
}

export interface Sale {
  id: number;
  /** Its address, from the pack. */
  home: string;
  account: string;
  day: string;
  paper: string;
  deed: string;
  /** Null when it was recorded without a price. */
  price_cents: number | null;
  no_fee: number;
  note: string;
  checked_on: string | null;
  checked_by: string | null;
}

/** The recorded deeds of the pack's homes, the newest first. */
export async function listSales(db: Database, pack: Pack): Promise<Sale[]> {
  if (!pack.property?.sales) return [];
  const homes = new Map(Object.entries(pack.property.accounts).map(([home, account]) => [account, home]));
  const rows = await db.prepare('SELECT id, account, day, paper, deed, price_cents, no_fee, note, checked_on, checked_by FROM property_sales WHERE gone_at IS NULL ORDER BY day DESC, id DESC').all<Omit<Sale, 'home'>>();
  return rows.results.flatMap((r) => (homes.has(r.account) ? [{ ...r, home: homes.get(r.account)! }] : []));
}

export const salesRead = async (db: Database): Promise<string | null> => (await db.prepare("SELECT at FROM property_reads WHERE id = 'sales'").first<{ at: string }>())?.at ?? null;

export const NOTE_MAX = 300;

/** Marks a deed as looked at, with what staff found out. */
export async function checkSale(db: Database, id: number, { noFee, note }: { noFee: boolean; note: string }, day: string, actor: string): Promise<void> {
  await db.prepare('UPDATE property_sales SET checked_on = ?, checked_by = ?, no_fee = ?, note = ? WHERE id = ?').bind(day, actor, noFee ? 1 : 0, note.trim().slice(0, NOTE_MAX), id).run();
}

export async function uncheckSale(db: Database, id: number): Promise<void> {
  await db.prepare('UPDATE property_sales SET checked_on = NULL, checked_by = NULL WHERE id = ?').bind(id).run();
}

/** A deed older than this isn't news. It stays on the page, and nobody is asked to look at it. */
const NEWS_DAYS = 180;
export const toLookAt = (sales: Sale[], day: string): Sale[] => sales.filter((s) => !s.checked_on && s.day >= dueDate(day, -NEWS_DAYS, 'calendar'));

/** One card for the front page. */
export function salesNeed(sales: Sale[], day: string, when: string): Need | null {
  const fresh = toLookAt(sales, day);
  if (!fresh.length) return null;
  const homes = [...new Set(fresh.map((s) => s.home))];
  return {
    tone: 'info',
    label: 'Recorded sales',
    title: `${fresh.length} recorded ${fresh.length === 1 ? 'deed' : 'deeds'} to look at`,
    text: `${homes.length > 3 ? `${homes.length} homes` : listWords(homes)} may have a new owner.`,
    href: '/desk/board/money/sales',
    action: 'Open the sales',
    when,
  };
}

// The fee on each sale.

/** What the fee on a sale comes to. Nothing when it had no price, or someone found that none was due. */
export const feeOn = (s: Pick<Sale, 'price_cents' | 'no_fee'>, fee: SaleFee): number => (s.price_cents && !s.no_fee ? Math.round((s.price_cents * fee.percent) / 100) : 0);
const feesOn = (sales: Sale[], fee: SaleFee) => sales.reduce((sum, s) => sum + feeOn(s, fee), 0);

/** A fee is paid at closing, and it can take the manager's books this long to show it. */
export const SETTLE_DAYS = 45;

export interface FeeYear {
  year: string;
  /** The year's last report. */
  report: FinancialReport;
  /** Sales of the year whose fee should be in it by now, and what they come to. */
  sales: Sale[];
  due: number;
  /** What the fee's lines hold for the year. They may hold other money too. */
  booked: number;
  /** Fees on sales too close to the report's date to count on. */
  later: number;
}

const coded = (code: string) => (l: { code: string; name: string }) => (l.code || l.name).toLowerCase() === code.toLowerCase();

/** Each year's fees beside the lines they land on, the latest year first. */
export function feeYears(sales: Sale[], fee: SaleFee, reports: FinancialReport[], from: string): FeeYear[] {
  const last = new Map(reports.map((r) => [r.period.slice(0, 4), r]));
  return [...last]
    .filter(([year]) => year >= from.slice(0, 4))
    .map(([year, report]) => {
      const settled = dueDate(report.as_of, -SETTLE_DAYS, 'calendar');
      const own = sales.filter((s) => s.day.startsWith(year) && s.day <= report.as_of && feeOn(s, fee));
      const sure = own.filter((s) => s.day <= settled);
      return { year, report, sales: sure, due: feesOn(sure, fee), booked: report.data.budget.filter((l) => fee.lines.some((c) => coded(c)(l))).reduce((sum, l) => sum + l.year[0], 0), later: feesOn(own, fee) - feesOn(sure, fee) };
    })
    .sort((a, b) => b.year.localeCompare(a.year));
}

export interface FundCheck {
  name: string;
  first: FinancialReport;
  last: FinancialReport;
  before: number;
  after: number;
  sales: Sale[];
  due: number;
}

/** What the fee's own account did since the first report of last year, and the fees it should have had. */
export function fundCheck(sales: Sale[], fee: SaleFee, reports: FinancialReport[], from: string): FundCheck | null {
  const last = reports[reports.length - 1];
  if (!fee.fund || !last) return null;
  const balance = (r: FinancialReport) => r.data.balance.find(coded(fee.fund!));
  const since = `${Number(last.period.slice(0, 4)) - 1}-01`;
  const first = reports.find((r) => r.period >= since && r.as_of >= from && balance(r));
  const now = balance(last);
  if (!first || !now || first === last) return null;
  const settled = dueDate(last.as_of, -SETTLE_DAYS, 'calendar');
  const between = sales.filter((s) => s.day > first.as_of && s.day <= settled && feeOn(s, fee));
  return { name: now.name, first, last, before: balance(first)!.cents, after: now.cents, sales: between, due: feesOn(between, fee) };
}

/** The sales in words, newest first in the list and by month in the sentence. */
function homesSold(sales: Sale[]): string {
  const [last, first] = [monthLabel(sales[0].day), monthLabel(sales[sales.length - 1].day)];
  return `the ${sales.length === 1 ? 'home' : `${sales.length} homes`} sold ${first === last ? `in ${first}` : `from ${first} to ${last}`}`;
}

/** Questions about the fee, for the manager. They name no home. */
export function saleFindings(pack: Pack, sales: Sale[], reports: FinancialReport[]): Finding[] {
  const settings = pack.property?.sales;
  const fee = settings?.fee;
  if (!fee) return [];
  const out: Finding[] = [];
  const [latest] = feeYears(sales, fee, reports, settings.from);
  if (latest && latest.booked < latest.due) {
    const short = money(latest.due - latest.booked);
    out.push({
      key: `sale-fees:${latest.year}:${latest.due}`,
      level: 'ask',
      title: `${fee.name}: ${short} from this year's sales isn't in the report`,
      text: `By the county's record, ${homesSold(latest.sales)} should have brought ${money(latest.due)}. ${listWords(fee.lines.map((l) => `Line ${l}`))} ${fee.lines.length === 1 ? 'has' : 'have'} ${money(latest.booked)} through ${dayLabel(latest.report.as_of)}. Some sales owe no fee, so check that first.`,
      question: `${fee.name}: ${homesSold(latest.sales)} should have brought ${money(latest.due)}, and the ${monthLabel(latest.report.period)} report shows ${money(latest.booked)}. Was the fee collected at each closing, and where was it recorded?`,
    });
  }
  const fund = fundCheck(sales, fee, reports, settings.from);
  if (fund && fund.due && fund.after - fund.before < fund.due) {
    const by = fund.after - fund.before;
    const moved = by ? `${by > 0 ? 'grew' : 'fell'} by ${money(Math.abs(by))}` : "didn't change";
    out.push({
      key: `sale-fund:${fee.fund}:${fund.sales[0].day}`,
      level: 'ask',
      title: `${fund.name} doesn't show ${money(fund.due)} in fees from sales`,
      text: `The account ${moved} from ${dayLabel(fund.first.as_of)} to ${dayLabel(fund.last.as_of)}, and ${homesSold(fund.sales)} should have brought ${money(fund.due)}. Money spent from it in that time would explain some of it.`,
      question: `${fee.name}: ${homesSold(fund.sales)} should have brought ${money(fund.due)}, but ${fund.name} ${moved} from ${dayLabel(fund.first.as_of)} to ${dayLabel(fund.last.as_of)}. Were the fees put in that account, and was anything paid from it?`,
    });
  }
  return out;
}
