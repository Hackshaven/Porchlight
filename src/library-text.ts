// Turns library documents into passages for the records database, and writes the SQL
// that loads them. Used by scripts/build-library.ts at deploy time and by the tests;
// the Worker itself never imports this file.
//
// Text files hold one page per form feed (\f), which is what `pdftotext` writes and
// what joining OCR pages with \f gives. Markdown files are cited by heading instead.

import type { LibraryEntry } from './types.ts';

export interface Passage {
  /** Page in the original, from 1. Null for documents cited by heading. */
  page: number | null;
  /** The nearest heading above the passage, when one can be found. */
  section: string | null;
  text: string;
}

/** About how long a passage gets before a new one starts, in characters. */
const TARGET = 900;
const LONGEST = 1600;

/** Control characters (other than line breaks and form feeds) never belong in text. Search marks use two of them. */
function clean(text: string): string {
  return text.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000e-\u001f\u007f]/g, '');
}

/** Lines of a table of contents ("Article 3 .......... 6") look like headings but aren't. */
const LEADER = /(\.\s*){4,}|…{2,}/;
const TOP = /^(article|chapter|part)\s+([0-9]+|[ivxlc]+)\b[.:]?\s*(.*)$/i;
// "2.1 Association Duties. The Association shall…" or "7.2 Rules; Authority" on its own line.
const NUMBERED = /^(\d{1,2}(?:\.\d{1,2}){1,3})\.?\s+([A-Z][^.]{2,70}?)(?:\.(?:\s|$)|$)/;
const SINGLE = /^(\d{1,2})\.\s+([A-Z][A-Za-z'’ ,/&;-]{2,60})\.(?:\s|$)/;

/** Headings capitalize most longer words; sentences that happen to start a line don't. */
function titleCase(text: string): boolean {
  const words = text.match(/\p{L}{4,}/gu) || [];
  if (!words.length) return false;
  return words.filter((w) => /^\p{Lu}/u.test(w)).length / words.length >= 0.6;
}

function looksLikeTitle(line: string): boolean {
  return line.length > 2 && line.length <= 80 && /^[A-Z]/.test(line) && !/[;:,]$/.test(line) && !LEADER.test(line) && titleCase(line);
}

/** A heading cut by a line break ("Transfer of In-") loses the broken word. */
function tidy(title: string): string {
  const t = title.trim().replace(/\.$/, '');
  return /-$/.test(t) ? `${t.replace(/\s*\S+-$/, '')}…` : t;
}

/** Tracks the current heading while reading lines in order. */
class Headings {
  private top: string | null = null;
  private sub: string | null = null;
  /** "Article 3" alone on a line counts only if a title follows on the next line. */
  private candidate: string | null = null;

  /** True right after a title line confirmed the bare "Article 3" line before it. */
  joinedPrevious = false;

  read(line: string): void {
    const candidate = this.candidate;
    this.candidate = null;
    this.joinedPrevious = false;
    if (LEADER.test(line)) return;
    if (candidate && looksLikeTitle(line) && !TOP.test(line)) {
      this.top = `${candidate}. ${tidy(line)}`;
      this.sub = null;
      this.joinedPrevious = true;
      return;
    }
    const t = line.length <= 120 ? TOP.exec(line) : null;
    if (t) {
      const word = t[1][0].toUpperCase() + t[1].slice(1).toLowerCase();
      const rest = t[3].trim();
      if (!rest) this.candidate = `${word} ${t[2]}`;
      else if (looksLikeTitle(rest)) {
        this.top = `${word} ${t[2]}. ${tidy(rest)}`;
        this.sub = null;
      }
      return;
    }
    const n = NUMBERED.exec(line) || SINGLE.exec(line);
    if (n && titleCase(n[2])) this.sub = `${n[1]} ${tidy(n[2])}`;
  }

  get current(): string | null {
    return this.sub || this.top;
  }
}

/** Joins a page's lines into paragraphs: blank lines separate them, and "Com-\nmunity" becomes "Community". */
function paragraphs(lines: string[]): string[] {
  const out: string[] = [];
  let buf = '';
  const flush = () => {
    const text = buf.replace(/\s+/g, ' ').trim();
    if (text) out.push(text);
    buf = '';
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      flush();
      continue;
    }
    if (buf.endsWith('-') && /^[a-z]/.test(line)) buf = buf.slice(0, -1) + line;
    else buf = buf ? `${buf} ${line}` : line;
  }
  flush();
  return out;
}

/** Splits text that is too long for one passage at sentence ends. */
function splitLong(text: string): string[] {
  if (text.length <= LONGEST) return [text];
  const sentences = text.match(/[^.!?]+(?:[.!?]+["”’)]?\s*|$)/g) || [text];
  const out: string[] = [];
  let buf = '';
  for (const s of sentences) {
    if (buf && buf.length + s.length > TARGET) {
      out.push(buf.trim());
      buf = '';
    }
    buf += s;
    while (buf.length > LONGEST) {
      out.push(buf.slice(0, LONGEST).trim());
      buf = buf.slice(LONGEST);
    }
  }
  if (buf.trim()) out.push(buf.trim());
  return out;
}

/**
 * A table of contents ("6.4 Snow Removal ........ 21") points at text; it isn't text.
 * OCR often reads dot leaders as "cccceccc", so a run of three identical letters counts
 * too (skipping i, w and x, for "iii" and "www").
 */
const LEADERS = /(\.\s*){3,}|…{2,}|[a-z]*([a-hj-vyz])\2\2[a-z]*/gi;

function contentsLike(paragraph: string): boolean {
  const leaders = paragraph.match(LEADERS)?.length ?? 0;
  return leaders >= 2 || (leaders === 1 && paragraph.split(/\s+/).length < 25);
}

/** Enough letters to be worth searching (scans leave stamps and stray marks). */
function worthKeeping(text: string): boolean {
  return (text.match(/\p{L}/gu) || []).length >= 12;
}

/** Groups paragraphs into passages of about TARGET characters, starting a new one when the heading changes. */
function group(items: Array<{ text: string; section: string | null }>, page: number | null): Passage[] {
  const out: Passage[] = [];
  let buf = '';
  let section: string | null = null;
  const flush = () => {
    if (buf && worthKeeping(buf)) out.push({ page, section, text: buf });
    buf = '';
  };
  for (const item of items) {
    for (const piece of splitLong(item.text)) {
      // A short run such as a bare heading ("Article 2 Maintenance") joins what follows.
      if (buf && item.section !== section && buf.length < 80 && !/[.!?:]["”’)]?(\s|$)/.test(buf)) section = item.section;
      if (buf && (item.section !== section || buf.length + piece.length > TARGET)) flush();
      if (!buf) section = item.section;
      buf = buf ? `${buf}\n\n${piece}` : piece;
    }
  }
  flush();
  return out;
}

/**
 * Passages from page text: one page per form feed. A heading carries over to later
 * pages, except onto the pages listed in `freshStarts` (where another document begins).
 */
export function passagesFromPages(text: string, freshStarts: number[] = []): { passages: Passage[]; pages: number } {
  const pages = clean(text).split('\f');
  if (pages.length > 1 && !pages[pages.length - 1].trim()) pages.pop();
  let headings = new Headings();
  const passages: Passage[] = [];
  pages.forEach((pageText, i) => {
    if (freshStarts.includes(i + 1)) headings = new Headings();
    const items: Array<{ text: string; section: string | null }> = [];
    let lines: string[] = [];
    let section = headings.current;
    const flush = () => {
      for (const p of paragraphs(lines)) if (!contentsLike(p)) items.push({ text: p, section });
      lines = [];
    };
    for (const raw of pageText.split('\n')) {
      const line = raw.trim();
      const before = headings.current;
      if (line) headings.read(line);
      if (headings.current !== before) {
        // "Article 3" on the line before its title belongs with the new section.
        let carried: string[] = [];
        if (headings.joinedPrevious) {
          while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
          carried = lines.splice(-1, 1);
        }
        flush();
        section = headings.current;
        lines.push(...carried);
      }
      lines.push(raw);
    }
    flush();
    passages.push(...group(items, i + 1));
  });
  return { passages, pages: pages.length };
}

/** Markdown without its markup, for searching and quoting. */
function plain(md: string): string {
  return md
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`]+/g, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*[-+]\s+/gm, '')
    .replace(/^\s*\|?(\s*:?-{3,}:?\s*\|)+\s*$/gm, '')
    .replace(/\|/g, ' ');
}

/** Passages from Markdown: each heading starts a section, and the heading is the citation. */
export function passagesFromMarkdown(md: string): Passage[] {
  const items: Array<{ text: string; section: string | null }> = [];
  let section: string | null = null;
  let lines: string[] = [];
  const flush = () => {
    for (const p of paragraphs(plain(lines.join('\n')).split('\n'))) items.push({ text: p, section });
    lines = [];
  };
  for (const line of clean(md).split('\n')) {
    const h = /^#{1,4}\s+(.+?)\s*#*\s*$/.exec(line);
    if (h) {
      flush();
      section = plain(h[1]).trim();
      continue;
    }
    lines.push(line);
  }
  flush();
  return group(items, null);
}

export interface LoadedDocument {
  entry: LibraryEntry;
  passages: Passage[];
  /** Page count for paged documents; null when cited by heading. */
  pages: number | null;
}

/** Reads one document's text according to its entry. */
export function loadDocument(entry: LibraryEntry, text: string): LoadedDocument {
  if (entry.textFrom === 'markdown') return { entry, passages: passagesFromMarkdown(text), pages: null };
  const { passages, pages } = passagesFromPages(text, (entry.parts || []).map((p) => p.from));
  return { entry, passages, pages };
}

function q(value: string | null | undefined): string {
  return value === null || value === undefined ? 'NULL' : `'${value.replace(/'/g, "''")}'`;
}

function n(value: number | null | undefined): string {
  return value === null || value === undefined || !Number.isFinite(value) ? 'NULL' : String(Math.trunc(value));
}

/**
 * SQL that replaces the whole library with these documents and rebuilds the search
 * index. Run it with `wrangler d1 execute DB --remote --file <it>`. `hash` is stored so
 * a deploy can skip loading when nothing changed.
 */
export function librarySql(docs: LoadedDocument[], hash: string): string {
  const out: string[] = [
    '-- Made by scripts/build-library.ts. Replaces the document library.',
    'DELETE FROM library_passages;',
    'DELETE FROM library_documents;',
  ];
  docs.forEach((d, i) => {
    const e = d.entry;
    out.push(
      `INSERT INTO library_documents (id, title, kind, summary, note, source_label, source_url, text_from, pages, parts, sort) VALUES (${[
        q(e.id),
        q(e.title),
        q(e.kind),
        q(e.summary),
        q(e.note),
        q(e.source?.label),
        q(e.source?.url),
        q(e.textFrom),
        n(d.pages),
        q(e.parts?.length ? JSON.stringify(e.parts) : null),
        n(i),
      ].join(', ')});`,
    );
  });
  let id = 0;
  for (const d of docs) {
    d.passages.forEach((p, seq) => {
      id += 1;
      out.push(`INSERT INTO library_passages (id, document_id, page, section, seq, text) VALUES (${[n(id), q(d.entry.id), n(p.page), q(p.section), n(seq), q(p.text)].join(', ')});`);
    });
  }
  out.push("INSERT INTO library_search(library_search) VALUES ('rebuild');");
  out.push(`INSERT INTO library_meta (key, value) VALUES ('hash', ${q(hash)}) ON CONFLICT (key) DO UPDATE SET value = excluded.value;`);
  return out.join('\n') + '\n';
}
