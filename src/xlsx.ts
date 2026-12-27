// Excel workbooks (.xlsx), which Google Sheets, LibreOffice and Numbers open and save too: a small
// writer, and a reader for the ones people bring back. A workbook is a zip of XML files. Text is
// always written as text, so nothing that someone typed into the site can turn into a formula. Every
// formula is written with its answer, because a phone's preview and Excel's protected view show the
// answer without working it out.

import { openZip, zipText } from './zip.ts';

// Writing.

/** How a cell looks. Cells that look the same share one style in the file. */
export interface CellStyle {
  bold?: boolean;
  /** Points. The rest of the sheet is 11. */
  size?: number;
  /** "RRGGBB". */
  color?: string;
  fill?: string;
  /** Excel's code for how a number shows, such as "$#,##0.00". */
  format?: string;
  align?: 'left' | 'center' | 'right';
  wrap?: boolean;
  /** A thin line around the cell, or over it. */
  border?: 'box' | 'top';
}

export type CellValue = string | number | null;
export interface OutCell {
  value: CellValue;
  /** Without the equals sign. `value` is what it comes to. */
  formula?: string;
  style?: CellStyle;
}

export interface OutSheet {
  name: string;
  /** By address, such as "B4". */
  cells: Map<string, OutCell>;
  /** Column widths in characters, from A on. */
  widths?: number[];
  /** How many rows and columns stay in place when the sheet scrolls. */
  freeze?: { rows: number; columns: number };
  /** Cells that offer a list to pick from: the cells, and the range the list is in. With no list, they take any number. */
  menus?: Array<{ cells: string; list?: string; title: string; text: string }>;
  /** Printed sideways. Every sheet prints one page wide. */
  wide?: boolean;
  hidden?: boolean;
}

/** 0 as "A", 26 as "AA". */
export function columnName(index: number): string {
  let name = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}

/** "AA7" as its column, from 0, and its row, from 1. */
export function placeOf(address: string): { column: number; row: number } {
  const [, letters, row] = /^([A-Z]{1,3})(\d{1,7})$/.exec(address)!;
  return { column: [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1, row: Number(row) };
}

/** Cells that take only numbers take them up to this, either way from zero. */
const LARGEST = 1_000_000_000;
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006';
const SHEET_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
export const XLSX_TYPE = `${SHEET_TYPE}.sheet`;

/** Text for XML, without the control characters it can't hold. */
const x = (text: string) =>
  text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Numbers each different entry from `first` on. */
function numbered(first: string[] = []): { entries: string[]; of(entry: string): number } {
  const entries = [...first];
  return {
    entries,
    of(entry) {
      const found = entries.indexOf(entry);
      return found >= 0 ? found : entries.push(entry) - 1;
    },
  };
}

function stylesheet() {
  const fonts = numbered(['<font><sz val="11"/><name val="Calibri"/><family val="2"/></font>']);
  // Excel keeps the first two fills for itself.
  const fills = numbered(['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>']);
  const borders = numbered(['<border><left/><right/><top/><bottom/><diagonal/></border>']);
  const formats = numbered();
  const looks = numbered(['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>']);
  const side = (name: string, on: boolean) => (on ? `<${name} style="thin"><color rgb="FFBFBFBF"/></${name}>` : `<${name}/>`);
  return {
    of(s: CellStyle): number {
      const font = fonts.of(`<font>${s.bold ? '<b/>' : ''}<sz val="${s.size ?? 11}"/>${s.color ? `<color rgb="FF${s.color}"/>` : ''}<name val="Calibri"/><family val="2"/></font>`);
      const fill = s.fill ? fills.of(`<fill><patternFill patternType="solid"><fgColor rgb="FF${s.fill}"/><bgColor indexed="64"/></patternFill></fill>`) : 0;
      const box = s.border === 'box';
      const border = s.border ? borders.of(`<border>${side('left', box)}${side('right', box)}${side('top', true)}${side('bottom', box)}<diagonal/></border>`) : 0;
      // The numbers below 164 are Excel's own formats.
      const format = s.format ? 164 + formats.of(s.format) : 0;
      return looks.of(`<xf numFmtId="${format}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment${s.align ? ` horizontal="${s.align}"` : ''} vertical="${s.wrap ? 'top' : 'center'}"${s.wrap ? ' wrapText="1"' : ''}/></xf>`);
    },
    xml: () => `${HEAD}<styleSheet xmlns="${MAIN}">${formats.entries.length ? `<numFmts count="${formats.entries.length}">${formats.entries.map((f, i) => `<numFmt numFmtId="${164 + i}" formatCode="${x(f)}"/>`).join('')}</numFmts>` : ''}<fonts count="${fonts.entries.length}">${fonts.entries.join('')}</fonts><fills count="${fills.entries.length}">${fills.entries.join('')}</fills><borders count="${borders.entries.length}">${borders.entries.join('')}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${looks.entries.length}">${looks.entries.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
  };
}

function sheetXml(s: OutSheet, first: boolean, styleOf: (s: CellStyle) => number, textOf: (text: string) => number): string {
  const rows = new Map<number, Array<[column: number, address: string, cell: OutCell]>>();
  for (const [address, cell] of s.cells) {
    const { column, row } = placeOf(address);
    rows.set(row, [...(rows.get(row) || []), [column, address, cell]]);
  }
  const cellXml = (address: string, c: OutCell) => {
    const look = c.style ? ` s="${styleOf(c.style)}"` : '';
    if (c.formula !== undefined) return `<c r="${address}"${look}${typeof c.value === 'string' ? ' t="str"' : ''}><f>${x(c.formula)}</f><v>${x(String(c.value ?? ''))}</v></c>`;
    if (c.value === null || c.value === '') return `<c r="${address}"${look}/>`;
    return typeof c.value === 'number' ? `<c r="${address}"${look}><v>${c.value}</v></c>` : `<c r="${address}"${look} t="s"><v>${textOf(c.value)}</v></c>`;
  };
  const data = [...rows].sort((a, b) => a[0] - b[0]).map(([n, cells]) => `<row r="${n}">${cells.sort((a, b) => a[0] - b[0]).map(([, address, c]) => cellXml(address, c)).join('')}</row>`).join('');
  const f = s.freeze;
  const corner = f && `${columnName(f.columns)}${f.rows + 1}`;
  const pane = f ? `<pane${f.columns ? ` xSplit="${f.columns}"` : ''}${f.rows ? ` ySplit="${f.rows}"` : ''} topLeftCell="${corner}" activePane="${f.columns && f.rows ? 'bottomRight' : f.rows ? 'bottomLeft' : 'topRight'}" state="frozen"/>` : '';
  const menus = s.menus?.length
    ? `<dataValidations count="${s.menus.length}">${s.menus.map((m) => `<dataValidation type="${m.list ? 'list' : 'decimal'}" allowBlank="1" showInputMessage="1" showErrorMessage="1" errorTitle="${x(m.title)}" error="${x(m.text)}" sqref="${m.cells}"><formula1>${m.list ? x(m.list) : -LARGEST}</formula1>${m.list ? '' : `<formula2>${LARGEST}</formula2>`}</dataValidation>`).join('')}</dataValidations>`
    : '';
  return `${HEAD}<worksheet xmlns="${MAIN}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView showGridLines="0"${first ? ' tabSelected="1"' : ''} workbookViewId="0">${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>${s.widths ? `<cols>${s.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : ''}<sheetData>${data}</sheetData>${menus}<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup${s.wide ? ' orientation="landscape"' : ''} fitToWidth="1" fitToHeight="0"/></worksheet>`;
}

/** Writes a workbook, its files dated `day` (YYYY-MM-DD). The first sheet is the one it opens on. */
export function writeXlsx(sheets: OutSheet[], day: string): Uint8Array<ArrayBuffer> {
  const styles = stylesheet();
  const texts = new Map<string, number>();
  let used = 0;
  const textOf = (text: string) => {
    used++;
    if (!texts.has(text)) texts.set(text, texts.size);
    return texts.get(text)!;
  };
  const pages = sheets.map((s, i) => ({ path: `xl/worksheets/sheet${i + 1}.xml`, text: sheetXml(s, i === 0, styles.of, textOf) }));
  const parts: Array<[id: string, type: string, target: string]> = [
    ...sheets.map((_, i): [string, string, string] => [`rId${i + 1}`, 'worksheet', `worksheets/sheet${i + 1}.xml`]),
    [`rId${sheets.length + 1}`, 'styles', 'styles.xml'],
    [`rId${sheets.length + 2}`, 'sharedStrings', 'sharedStrings.xml'],
  ];
  const override = (part: string, type: string) => `<Override PartName="/xl/${part}" ContentType="${SHEET_TYPE}.${type}+xml"/>`;
  return zipText([
    { path: '[Content_Types].xml', text: `${HEAD}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${override('workbook.xml', 'sheet.main')}${sheets.map((_, i) => override(`worksheets/sheet${i + 1}.xml`, 'worksheet')).join('')}${override('styles.xml', 'styles')}${override('sharedStrings.xml', 'sharedStrings')}</Types>` },
    { path: '_rels/.rels', text: `${HEAD}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${OFFICE}/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { path: 'xl/workbook.xml', text: `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${OFFICE}"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${sheets.map((s, i) => `<sheet name="${x(s.name)}" sheetId="${i + 1}"${s.hidden ? ' state="hidden"' : ''} r:id="rId${i + 1}"/>`).join('')}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>` },
    { path: 'xl/_rels/workbook.xml.rels', text: `${HEAD}<Relationships xmlns="${PACKAGE}/relationships">${parts.map(([id, type, target]) => `<Relationship Id="${id}" Type="${OFFICE}/${type}" Target="${target}"/>`).join('')}</Relationships>` },
    ...pages,
    { path: 'xl/styles.xml', text: styles.xml() },
    { path: 'xl/sharedStrings.xml', text: `${HEAD}<sst xmlns="${MAIN}" count="${used}" uniqueCount="${texts.size}">${[...texts.keys()].map((t) => `<si><t xml:space="preserve">${x(t)}</t></si>`).join('')}</sst>` },
  ], day);
}

// Reading.

/** What a cell in someone's file holds. `error` is what the program that saved it couldn't work out, and `unsaved` a formula it saved without its answer. */
export type InCell = string | number | { problem: 'error' | 'unsaved' };
/** Rows by their number, from 1, each with its cells by column, from 0. Empty cells aren't there. `cut` says there was more, past the last row or column that this reads. */
export type InRows = Map<number, Map<number, InCell>> & { cut?: boolean };
export interface InSheet {
  name: string;
  hidden: boolean;
  rows(): Promise<InRows>;
}

/** Thrown when a file isn't a workbook this can read. `other` says it's a zip of something else, such as a Numbers or Word file. */
export class XlsxError extends Error {
  other = false;
}

/** What the parts of a workbook that this reads may come to, unpacked. */
const MAX_UNPACKED = 12_000_000;
export const MAX_ROWS = 5000;
export const MAX_COLUMNS = 200;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const plain = (text: string) =>
  text.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w{2,4}));/gi, (whole, hex, dec, name) => {
    if (name) return ENTITIES[name] ?? whole;
    const code = parseInt(hex || dec, hex ? 16 : 10);
    return code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });

type Tag = { name: string; close: boolean; empty: boolean; attributes: string };

/** Goes through an XML file's tags and the text between them. Names come without the prefix some programs put before them. */
function* tagsOf(xml: string): Generator<Tag | string> {
  if (/<!(?:DOCTYPE|ENTITY)/i.test(xml)) throw new XlsxError('declares a document type');
  let at = 0;
  while (at < xml.length) {
    const open = xml.indexOf('<', at);
    if (open < 0) return;
    if (open > at) yield plain(xml.slice(at, open));
    const skip = ([['<!--', '-->'], ['<![CDATA[', ']]>'], ['<?', '?>']] as const).find(([start]) => xml.startsWith(start, open));
    if (skip) {
      const end = xml.indexOf(skip[1], open + skip[0].length);
      if (end < 0) throw new XlsxError('is cut short');
      if (skip[1] === ']]>') yield xml.slice(open + 9, end);
      at = end + skip[1].length;
      continue;
    }
    // An attribute may hold a ">" of its own.
    let end = open + 1;
    for (let quote = ''; end < xml.length && (quote || xml[end] !== '>'); end++) {
      if (quote ? xml[end] === quote : xml[end] === '"' || xml[end] === "'") quote = quote ? '' : xml[end];
    }
    if (end >= xml.length) throw new XlsxError('is cut short');
    const inside = xml.slice(open + 1, end);
    const [, close, name, attributes] = /^(\/?)(?:[\w.-]+:)?([\w.-]+)([^]*)$/.exec(inside) || [];
    if (name) yield { name, close: Boolean(close), empty: inside.endsWith('/'), attributes };
    at = end + 1;
  }
}

function attribute(tag: Tag, name: string): string | null {
  const m = new RegExp(`(?:^|[\\s:])${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(tag.attributes);
  return m ? plain(m[1] ?? m[2]) : null;
}

/** The texts that cells point to. How a word is said, which some languages add, isn't part of it. */
function sharedTexts(xml: string): string[] {
  const out: string[] = [];
  let [inText, said] = [false, false];
  for (const t of tagsOf(xml)) {
    if (typeof t === 'string') {
      if (inText && !said) out[out.length - 1] += t;
    } else if (t.name === 'si' && !t.close) out.push('');
    else if (t.name === 'rPh') said = !t.close && !t.empty;
    else if (t.name === 't') inText = !t.close && !t.empty;
  }
  return out;
}

function sheetRows(xml: string, texts: string[]): InRows {
  const rows: InRows = new Map();
  let row = 0;
  let column = -1;
  let cell: { type: string; value: string; formula: boolean } | null = null;
  let inside = '';
  const keep = () => {
    if (!cell) return;
    const { type, value, formula } = cell;
    const read: InCell | '' =
      type === 'e' ? { problem: 'error' }
      : value === '' ? (formula && type !== 'str' ? { problem: 'unsaved' } : '')
      : type === 's' ? texts[Number(value)] ?? ''
      : type === 'str' || type === 'inlineStr' || type === 'd' ? value
      : type === 'b' ? (value === '1' ? 'TRUE' : 'FALSE')
      : Number.isFinite(Number(value)) ? Number(value) : value;
    if (read === '') return;
    if (row > MAX_ROWS || column >= MAX_COLUMNS) rows.cut = true;
    else rows.set(row, (rows.get(row) || new Map()).set(column, read));
  };
  for (const t of tagsOf(xml)) {
    if (typeof t === 'string') {
      if (cell && (inside === 'v' || inside === 't')) cell.value += t;
    } else if (t.name === 'row' && !t.close) {
      row = Number(attribute(t, 'r')) || row + 1;
      column = -1;
    } else if (t.name === 'c') {
      if (t.close) {
        keep();
        cell = null;
      } else {
        const address = attribute(t, 'r');
        const place = address && /^[A-Z]{1,3}\d{1,7}$/.test(address) ? placeOf(address) : null;
        column = place ? place.column : column + 1;
        cell = t.empty ? null : { type: attribute(t, 't') || 'n', value: '', formula: false };
      }
    } else if (t.name === 'f' && cell && !t.close) {
      cell.formula = true;
      inside = '';
    } else inside = t.close || t.empty ? '' : t.name;
  }
  return rows;
}

/** Opens a workbook that someone brings. Its sheets are read when they're asked for. */
export async function readXlsx(bytes: Uint8Array<ArrayBuffer>): Promise<InSheet[]> {
  const unpack = openZip(bytes, MAX_UNPACKED);
  const part = async (path: string) => {
    try {
      return unpack && (await unpack(path));
    } catch {
      throw new XlsxError(`${path} can't be read`);
    }
  };
  const [book, links] = [await part('xl/workbook.xml'), await part('xl/_rels/workbook.xml.rels')];
  if (!book || !links) throw Object.assign(new XlsxError('has no workbook in it'), { other: true });
  const tags = (xml: string, name: string) => [...tagsOf(xml)].filter((t): t is Tag => typeof t !== 'string' && t.name === name && !t.close);
  const targets = new Map(tags(links, 'Relationship').map((t) => [attribute(t, 'Id'), attribute(t, 'Target') || '']));
  let texts: Promise<string[]> | null = null;
  const pathOf = (target: string) => (target.startsWith('/') ? target.slice(1) : `xl/${target}`);
  return tags(book, 'sheet').map((t) => ({
    name: attribute(t, 'name') || '',
    hidden: (attribute(t, 'state') || 'visible') !== 'visible',
    async rows() {
      texts ??= part('xl/sharedStrings.xml').then((xml) => (xml ? sharedTexts(xml) : []));
      // A sheet of nothing but a chart has no cells.
      const xml = await part(pathOf(targets.get(attribute(t, 'id')) || ''));
      return xml ? sheetRows(xml, await texts) : new Map();
    },
  }));
}
