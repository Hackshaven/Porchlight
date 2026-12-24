// Comma-separated values, as spreadsheets save and open them (RFC 4180): quoted fields may hold
// commas, quotes and line breaks. Used to bring the board's tracker in and send it back out.

/** Thrown when a quoted cell never closes, which would swallow every row after it. */
export class CsvError extends Error {}

/** Reads CSV text into rows of cells. Blank lines are dropped. Throws CsvError on an unclosed quote. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  let line = 1;
  let quoteLine = 0;
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const endRow = () => {
    row.push(cell);
    if (row.length > 1 || row[0] !== '') rows.push(row);
    row = [];
    cell = '';
  };
  for (; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else {
        if (ch === '\n') line++;
        cell += ch;
      }
    } else if (ch === '"' && cell === '') {
      quoted = true;
      quoteLine = line;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      line++;
      endRow();
    } else if (ch === '\n') {
      line++;
      endRow();
    } else cell += ch;
  }
  if (quoted) throw new CsvError(`A quoted cell that starts on line ${quoteLine} never closes, so the file can't be read safely. Check that cell in the spreadsheet and save the file again.`);
  if (cell !== '' || row.length) endRow();
  return rows.map((r) => r.map(unguard));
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
