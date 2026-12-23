// Turns the pages of a board report or packet into plain text, and decides which pages may be kept.
// The same code runs in the reader's browser script (reader/) and in the Worker, so a page about
// owners is dropped before it leaves the staff member's computer and checked again when it arrives.

/** One run of text on a PDF page, with its spot in points (x from the left, y from the bottom). */
export interface TextPiece {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ReportPage {
  /** The page's number in its document, from 1. */
  page: number;
  /** The document it came from, such as a file's name. Reports have one; a packet can have several. */
  doc?: string;
  text: string;
}

/** What someone is adding, which decides the pages that are kept. */
export type ReportKind = 'financial' | 'management';
export type ReadAs = ReportKind | 'packet';

export type PageKind = 'balance' | 'budget' | 'private' | 'empty' | 'other';

/** Puts a page's runs of text back into lines, top to bottom. A wide gap, such as between columns, becomes three spaces. */
export function pageLines(pieces: TextPiece[]): string {
  const rows: Array<{ y: number; pieces: TextPiece[] }> = [];
  const placed = pieces.filter((p) => p.text.trim()).sort((a, b) => b.y - a.y || a.x - b.x);
  for (const p of placed) {
    const row = rows.find((r) => Math.abs(r.y - p.y) <= Math.max(2, p.height * 0.4));
    if (row) row.pieces.push(p);
    else rows.push({ y: p.y, pieces: [p] });
  }
  return rows
    .map((row) => {
      let line = '';
      let end: number | null = null;
      for (const p of row.pieces.sort((a, b) => a.x - b.x)) {
        const gap = end === null ? 0 : p.x - end;
        if (gap > p.height * 0.9) line = `${line.trimEnd()}   `;
        else if (gap > p.height * 0.12 && !/\s$/.test(line) && !/^\s/.test(p.text)) line += ' ';
        line += p.text;
        end = p.x + p.width;
      }
      return line.trimEnd();
    })
    .join('\n');
}

/** Headings of pages that list owners, their accounts or the association's bank papers. */
const PRIVATE_HEADING = /\b(aging|home\s?owner names?|owner (list|roster|directory|ledger|balances?)|resident (list|directory)|prepaid( owners?)? report|cash application|cash receipts|delinquen(t|cy|cies) (report|list|accounts?|owners?)|a\/?r (aging|with status|report)|accounts? receivable|account (history|statement)|collections? (report|status|list)|violations? (report|list|log)|bank statement|statement period|this statement|reconciliation report|ap distribution|accounts? payable|check register|invoice (number|summary)|service address|general ledger|transaction (list|detail))\b/i;
const HEADING_LINES = 6;

/** What a page is, from its heading and the look of its lines. */
export function pageKind(text: string): PageKind {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return 'empty';
  const heading = lines.slice(0, HEADING_LINES).join('\n');
  if (PRIVATE_HEADING.test(heading) || /^invoice$/im.test(heading)) return 'private';
  if (/^balance sheet\b/im.test(heading)) return 'balance';
  if (/^(budget comparison|budget (vs\.?|versus|to) actual|income statement|statement of (revenues?|income))/im.test(heading)) return 'budget';
  // A page can list owners' accounts under a heading nobody thought of: several long account
  // numbers, or several dated charges.
  const accounts = (text.match(/\b\d{8,12}\b/g) || []).length;
  const charges = lines.filter((l) => /\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/.test(l) && /\b(assessment|late fee|dues|payment|interest charge)\b/i.test(l) && /\d\.\d\d\b/.test(l)).length;
  if (accounts >= 3 || charges >= 4) return 'private';
  return 'other';
}

const REPORT_TITLE = /^(?:(?:monthly|property|community|association|hoa)\s+)*(?:management|manager(?:['’]s|s)?)\s+report\b(?:$|\s*[-–—:,(]|\s+(?:for|of)\b|\s+(?:january|february|march|april|may|june|july|august|september|october|november|december)\b|\s+\d)/i;
const OTHER_TITLE = /^(?:(?:draft|board|meeting|annual|special|executive|session|of|the)\s+)*(?:agenda|minutes|proposal|bid|estimate|quote|quotation|contract|agreement|resolution|policy|rules)\b/i;
const SIGN_OFF = /^(?:if you have any questions|thank you|sincerely|respectfully)\b/i;
const ITEM_MARK = /^([IVX]{1,4}|[A-Z]{1,2}|\d{1,2})[.)]\s+\S/;

/**
 * The pages of a packet that are the manager's monthly report. Only its first page has the title, so
 * the ones after it count until it's signed off, another title comes, or the numbering starts over.
 */
export function managementPages(pages: ReportPage[]): Set<ReportPage> {
  const out = new Set<ReportPage>();
  let open: { doc?: string; mark: string } | null = null;
  for (const p of pages) {
    const lines = p.text.split('\n').map((l) => l.trim()).filter(Boolean);
    const heading = lines.slice(0, HEADING_LINES);
    const marks = lines.flatMap((l) => ITEM_MARK.exec(l)?.[1] || []);
    // An agenda lists "II. Management report", which isn't a title.
    const starts = heading.findIndex((l) => REPORT_TITLE.test(l));
    const other = heading.findIndex((l) => OTHER_TITLE.test(l));
    if (starts >= 0 && (other < 0 || starts < other)) open = { doc: p.doc, mark: '' };
    else if (open) {
      const [first] = marks;
      const over = (first === 'I' && open.mark !== 'H') || (first === 'A' && !/^[IVX]+$/.test(open.mark)) || (first === '1' && /^\d+$/.test(open.mark));
      if (p.doc !== open.doc || other >= 0 || over || pageKind(p.text) !== 'other') open = null;
    }
    if (!open) continue;
    out.add(p);
    open.mark = marks[marks.length - 1] || open.mark;
    if (lines.some((l) => SIGN_OFF.test(l))) open = null;
  }
  return out;
}

export interface Sorted {
  kept: ReportPage[];
  left: Array<{ page: number; doc?: string; why: 'private' | 'empty' | 'not needed' }>;
}

/**
 * The pages to keep. A financial report keeps only its balance sheet and budget comparison, whatever
 * else is in the file. A management report or a packet keeps everything but pages about owners.
 */
export function sortPages(pages: ReportPage[], as: ReadAs): Sorted {
  const kept: ReportPage[] = [];
  const left: Sorted['left'] = [];
  for (const p of pages) {
    const kind = pageKind(p.text);
    if (kind === 'private' || kind === 'empty') left.push({ page: p.page, doc: p.doc, why: kind });
    else if (as === 'financial' && kind === 'other') left.push({ page: p.page, doc: p.doc, why: 'not needed' });
    else kept.push(p);
  }
  return { kept, left };
}

const MARK = /^=== (?:(.*), )?page (\d{1,4}) ===[ \t]*$/i;

/** Pages as one text with a line naming each, for a form's text box. */
export function joinPages(pages: ReportPage[]): string {
  return pages.map((p) => `=== ${p.doc ? `${p.doc.replace(/[\n=]+/g, ' ').trim()}, ` : ''}page ${p.page} ===\n${p.text}`).join('\n\n');
}

/** Reads joinPages back. Text pasted without page lines is one page, or one per form feed. */
export function splitPages(text: string): ReportPage[] {
  const clean = text.replace(/\r\n?/g, '\n');
  const pages: ReportPage[] = [];
  let current: { page: number; doc?: string; lines: string[] } | null = null;
  const close = () => {
    if (current) pages.push({ page: current.page, ...(current.doc ? { doc: current.doc } : {}), text: current.lines.join('\n').trim() });
  };
  if (!clean.split('\n').some((l) => MARK.test(l))) {
    return clean.split('\f').map((t, i) => ({ page: i + 1, text: t.trim() })).filter((p) => p.text);
  }
  for (const line of clean.split('\n')) {
    const mark = MARK.exec(line);
    if (mark) {
      close();
      current = { page: Number(mark[2]), doc: mark[1]?.trim(), lines: [] };
    } else if (current) current.lines.push(line);
  }
  close();
  return pages.filter((p) => p.text);
}
