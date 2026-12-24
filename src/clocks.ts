// Deadline arithmetic. Dates are plain YYYY-MM-DD strings in the community's time zone,
// because a deadline is a day on the calendar, not an instant.

/** Today's date in a time zone, as YYYY-MM-DD. */
export function today(timeZone: string, now: Date = new Date()): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** The day a saved moment fell on in a time zone, as YYYY-MM-DD. A plain date stays as it is. */
export function dayOf(timeZone: string, at: string): string {
  return at.length > 10 ? today(timeZone, new Date(at)) : at;
}

/** A real day of the calendar as YYYY-MM-DD, not only the shape of one. */
export function isDay(day: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(`${day}T00:00:00Z`)) && new Date(`${day}T00:00:00Z`).toISOString().startsWith(day);
}

function toUtc(date: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function fromUtc(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/**
 * The due date `days` after `start`. Business days skip Saturdays and Sundays; public
 * holidays are not counted out, so a business-day clock can come out a day or two early,
 * which errs on the safe side.
 */
export function dueDate(start: string, days: number, kind: 'calendar' | 'business'): string {
  const d = toUtc(start);
  if (kind === 'calendar') {
    d.setUTCDate(d.getUTCDate() + days);
    return fromUtc(d);
  }
  let left = days;
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6) left--;
  }
  return fromUtc(d);
}

/** Whole days from `from` to `to` (negative when `to` has passed). */
export function daysBetween(from: string, to: string): number {
  return Math.round((toUtc(to).getTime() - toUtc(from).getTime()) / 86_400_000);
}

/** A friendly date such as "Mon, Feb 1, 2027". */
export function showDate(date: string): string {
  return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }).format(toUtc(date));
}

/** How far `timeZone`'s clocks are ahead of UTC at this moment, in milliseconds. */
function zoneOffset(ms: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
  }).formatToParts(new Date(ms));
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second')) - Math.floor(ms / 1000) * 1000;
}

/**
 * The moment when clocks in `timeZone` show `minutes` after midnight on `date` (YYYY-MM-DD), with
 * summer time worked out for that day. Minutes past 24 hours run into the next day.
 */
export function wallTime(date: string, minutes: number, timeZone: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  const wall = Date.UTC(y, m - 1, d, 0, minutes);
  const guess = wall - zoneOffset(wall, timeZone);
  return new Date(wall - zoneOffset(guess, timeZone));
}
