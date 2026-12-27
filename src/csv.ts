// Comma-separated values, as spreadsheets save and open them (RFC 4180): quoted fields may hold
// commas, quotes and line breaks. Used to bring the board's tracker in and send it back out.

/** Thrown when a quoted cell never closes, which would swallow every row after it. */
export class CsvError extends Error {}

/** Reads CSV text into rows of cells. Blank lines are dropped. Throws CsvError on an unclosed quote. */
export const parseCsv = (text: string): string[][] => [...csvRows(text)].filter((r) => r.length > 1 || r[0] !== '');

/** The same, one row at a time and blank lines too, for a reader that stops when there's more than it takes. */
export function* csvRows(text: string): Generator<string[]> {
  const stops = /[,\r\n]/g;
  let row: string[] = [];
  let cell = '';
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const endRow = () => {
    row.push(cell);
    const done = row.map(unguard);
    row = [];
    cell = '';
    return done;
  };
  // Cells are cut out whole. Adding them up letter by letter takes many times the memory of a long one.
  while (i < text.length) {
    const ch = text[i];
    if (ch === '"' && cell === '') {
      // Two quotes in a row are one inside the cell. One by itself closes it.
      let end = text.indexOf('"', i + 1);
      while (end >= 0 && text[end + 1] === '"') end = text.indexOf('"', end + 2);
      if (end < 0) {
        let line = 1;
        for (const _ of text.slice(0, i).matchAll(/\r\n?|\n/g)) line++;
        throw new CsvError(`A quoted cell that starts on line ${line} never closes, so the file can't be read safely. Check that cell in the spreadsheet and save the file again.`);
      }
      cell = text.slice(i + 1, end).replaceAll('""', '"');
      i = end + 1;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
      i++;
    } else if (ch === '\r' || ch === '\n') {
      i += ch === '\r' && text[i + 1] === '\n' ? 2 : 1;
      yield endRow();
    } else {
      stops.lastIndex = i;
      const end = stops.exec(text)?.index ?? text.length;
      cell += text.slice(i, end);
      i = end;
    }
  }
  if (cell !== '' || row.length) yield endRow();
}

// A spreadsheet treats a cell that starts with one of these as a formula, so exports put an
// apostrophe in front of them, and imports take it off again. A cell that already starts with an
// apostrophe gets one more, so it comes back as it was. Any other apostrophe is left alone.
const GUARDED = /^[=+\-@\t\r']/;

function guard(cell: string): string {
  return GUARDED.test(cell) ? `'${cell}` : cell;
}

function unguard(cell: string): string {
  return cell.startsWith("'") && GUARDED.test(cell.slice(1)) ? cell.slice(1) : cell;
}

/** Writes rows as CSV with Windows line endings, which every spreadsheet reads. A number is never a formula, so one below zero stays a number. */
export function toCsv(rows: Array<Array<string | number>>): string {
  return rows
    .map((r) => r.map((c) => {
      const v = typeof c === 'number' ? String(c) : guard(c);
      return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
    }).join(','))
    .join('\r\n') + '\r\n';
}
