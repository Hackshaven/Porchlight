// Calendar files (iCalendar, RFC 5545) that Apple Calendar, Google Calendar and Outlook open.
// All-day events, or events at a time of day written in UTC, which every calendar app shows in its
// own time zone, summer time included.

export interface CalendarEvent {
  /** Stays the same for the same item, so opening a newer file updates the event instead of copying it. */
  uid: string;
  /** YYYY-MM-DD. Without `start` and `end`, the event fills that whole day. */
  date: string;
  /** When the event starts and ends, for one at a time of day. */
  start?: Date;
  end?: Date;
  /** Shown as busy time, such as a meeting at a set time. Otherwise free: a deadline isn't an appointment. */
  busy?: boolean;
  title: string;
  location?: string;
  description?: string;
  url?: string;
  categories?: string[];
  /** When the item last changed, as an ISO time. */
  changed?: string;
}

/** Text as a calendar file wants it: backslashes, commas, semicolons and line breaks escaped. */
function text(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n?|\n/g, '\\n');
}

/** Lines longer than 75 bytes continue on the next line after a space, never inside a character. */
function fold(line: string): string {
  const bytes = new TextEncoder();
  if (bytes.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let current = '';
  let size = 0;
  for (const ch of line) {
    const n = bytes.encode(ch).length;
    const limit = parts.length ? 74 : 75;
    if (size + n > limit) {
      parts.push(current);
      current = '';
      size = 0;
    }
    current += ch;
    size += n;
  }
  parts.push(current);
  return parts.join('\r\n ');
}

const stampOf = (iso: string) => iso.replace(/[-:]/g, '').replace(/\.\d+/, '').replace(/Z?$/, 'Z');
const dayOf = (date: string) => date.replace(/-/g, '');

function nextDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/**
 * A whole calendar file with these events. `refresh` (an ISO 8601 duration such as PT1H) asks a
 * calendar app that subscribes to the file how often to check it again. Some apps ignore it.
 * `timeZone` (such as America/Denver) is the zone a subscribing app shows for the calendar; times
 * in the file are in UTC either way.
 */
export function calendarFile(name: string, events: CalendarEvent[], now = new Date(), refresh?: string, timeZone?: string): string {
  const stamp = stampOf(now.toISOString());
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Porchlight//Board room//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${text(name)}`,
    ...(timeZone ? [`X-WR-TIMEZONE:${text(timeZone)}`] : []),
    ...(refresh ? [`REFRESH-INTERVAL;VALUE=DURATION:${refresh}`, `X-PUBLISHED-TTL:${refresh}`] : []),
  ];
  for (const ev of events) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${text(ev.uid)}`,
      `DTSTAMP:${stamp}`,
      ...(ev.changed ? [`LAST-MODIFIED:${stampOf(ev.changed)}`] : []),
      ...(ev.start && ev.end
        ? [`DTSTART:${stampOf(ev.start.toISOString())}`, `DTEND:${stampOf(ev.end.toISOString())}`]
        : [`DTSTART;VALUE=DATE:${dayOf(ev.date)}`, `DTEND;VALUE=DATE:${dayOf(nextDay(ev.date))}`]),
      `SUMMARY:${text(ev.title)}`,
      ...(ev.location ? [`LOCATION:${text(ev.location)}`] : []),
      ...(ev.description ? [`DESCRIPTION:${text(ev.description)}`] : []),
      ...(ev.categories?.length ? [`CATEGORIES:${ev.categories.map(text).join(',')}`] : []),
      ...(ev.url ? [`URL:${ev.url}`] : []),
      ev.busy ? 'TRANSP:OPAQUE' : 'TRANSP:TRANSPARENT',
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}
