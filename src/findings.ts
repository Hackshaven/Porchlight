// What a check on the reports found, in words a board member can use, with a draft question for the
// manager where one would help.

export interface Finding {
  /** The same thing found again next month has the same key, so a question is never asked twice. */
  key: string;
  /** 'ask' is worth a question; 'note' is good to know. */
  level: 'ask' | 'note';
  title: string;
  text: string;
  /** A draft question. A person edits and approves it before it goes anywhere. */
  question?: string;
}

// Made once: building one of these takes longer than using it hundreds of times.
const AMOUNT = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const WHOLE = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const MONTH = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' });
const DAY = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' });

/** Cents as "$1,234.56", with a minus sign when negative. */
export function money(cents: number): string {
  return `${cents < 0 ? '-' : ''}$${AMOUNT.format(Math.abs(cents) / 100)}`;
}

/** Cents as "$1,235", for headlines and charts. */
export function dollars(cents: number): string {
  const whole = WHOLE.format(Math.abs(cents) / 100);
  return `${cents < 0 && whole !== '0' ? '-' : ''}$${whole}`;
}

/** "2027-03" as "March 2027". */
export function monthLabel(period: string): string {
  return MONTH.format(new Date(`${period.slice(0, 7)}-01T00:00:00Z`));
}

/** "2027-03-04" as "March 4, 2027". */
export function dayLabel(date: string): string {
  return DAY.format(new Date(`${date}T00:00:00Z`));
}

/** "a", "a and b" or "a, b and c". */
export function listWords(items: string[]): string {
  return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** The month `by` months after `period` (YYYY-MM). */
export function addMonths(period: string, by: number): string {
  const [y, m] = period.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
}
