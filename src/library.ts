// The document library at run time: listing documents, reading a page, and full-text
// search with citations. The tables are filled at deploy time from the community pack
// (see library-text.ts and scripts/build-library.ts).

import type { Database } from './db.ts';
import type { LibraryKind, TextFrom } from './types.ts';
import { escapeHtml } from './markdown.ts';

export interface LibraryDocument {
  id: string;
  title: string;
  kind: LibraryKind;
  summary: string | null;
  note: string | null;
  sourceLabel: string | null;
  sourceUrl: string | null;
  textFrom: TextFrom;
  pages: number | null;
  parts: Array<{ from: number; to: number; label: string }>;
}

export interface LibraryHit {
  passageId: number;
  documentId: string;
  title: string;
  page: number | null;
  section: string | null;
  /** The page range label from the document's parts, when the page falls in one. */
  part: string | null;
  /** Safe HTML: escaped text with <mark> around the matching words. */
  snippet: string;
  /** Other pages of the same document with nearly the same text (a scan that repeats a copy). */
  alsoPages: number[];
  /** The whole passage as plain text (not HTML), for the answer helper. Escape it before showing it. */
  text: string;
}

export interface LibraryResults {
  /** 'all' when every word matched, 'any' when no passage had them all, 'none' for no usable words. */
  mode: 'all' | 'any' | 'none';
  hits: LibraryHit[];
  /** Matching passages per document, for the filter. */
  counts: Array<{ documentId: string; title: string; count: number }>;
  total: number;
}

interface DocumentRow {
  id: string;
  title: string;
  kind: LibraryKind;
  summary: string | null;
  note: string | null;
  source_label: string | null;
  source_url: string | null;
  text_from: TextFrom;
  pages: number | null;
  parts: string | null;
}

function toDocument(r: DocumentRow): LibraryDocument {
  let parts: LibraryDocument['parts'] = [];
  try {
    parts = r.parts ? JSON.parse(r.parts) : [];
  } catch {
    parts = [];
  }
  return {
    id: r.id,
    title: r.title,
    kind: r.kind,
    summary: r.summary,
    note: r.note,
    sourceLabel: r.source_label,
    sourceUrl: r.source_url,
    textFrom: r.text_from,
    pages: r.pages,
    parts,
  };
}

const DOC_COLUMNS = 'id, title, kind, summary, note, source_label, source_url, text_from, pages, parts';

export async function listDocuments(db: Database): Promise<LibraryDocument[]> {
  const { results } = await db.prepare(`SELECT ${DOC_COLUMNS} FROM library_documents ORDER BY sort, title`).all<DocumentRow>();
  return results.map(toDocument);
}

/** When the documents were last compared with their originals (scripts/sync-library.ts), if a job does that. */
export async function lastChecked(db: Database): Promise<Date | null> {
  const row = await db.prepare("SELECT value FROM library_meta WHERE key = 'checked'").first<{ value: string }>();
  const at = row ? new Date(row.value) : null;
  return at && !Number.isNaN(at.getTime()) ? at : null;
}

export async function getDocument(db: Database, id: string): Promise<LibraryDocument | null> {
  const row = await db.prepare(`SELECT ${DOC_COLUMNS} FROM library_documents WHERE id = ?`).bind(id).first<DocumentRow>();
  return row ? toDocument(row) : null;
}

export function partFor(doc: Pick<LibraryDocument, 'parts'>, page: number | null): string | null {
  if (page === null) return null;
  return doc.parts.find((p) => page >= p.from && page <= p.to)?.label ?? null;
}

// Words that carry no meaning in a question. Leaving them out lets "who fixes my fence"
// find passages about fences.
export const STOP = new Set(
  'a an and are as at be by can could do does for from how i if in is it me my of on or our should that the their there this to was we what when where which who why will with you your'.split(' '),
);

/**
 * Turns what a person typed into a safe full-text query. Quoted phrases stay phrases;
 * every other word is quoted on its own, so no search syntax gets through.
 */
export function searchQuery(text: string, mode: 'all' | 'any'): string | null {
  const terms: string[] = [];
  const rest = text.slice(0, 200).replace(/"([^"]+)"/g, (_, phrase: string) => {
    const words = phrase.toLowerCase().match(/[\p{L}\p{N}]+/gu);
    if (words?.length) terms.push(`"${words.join(' ')}"`);
    return ' ';
  });
  for (const w of rest.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []) {
    if (!STOP.has(w) && !terms.includes(`"${w}"`)) terms.push(`"${w}"`);
  }
  if (!terms.length) return null;
  return terms.slice(0, 12).join(mode === 'all' ? ' ' : ' OR ');
}

/** Marks from the database, turned into <mark> after escaping, so stored text can't add markup. */
const OPEN = '\u0002';
const CLOSE = '\u0003';

export function markedHtml(text: string): string {
  return escapeHtml(text).replaceAll(OPEN, '<mark>').replaceAll(CLOSE, '</mark>');
}

export function wordSet(text: string): Set<string> {
  return new Set((text.toLowerCase().match(/\p{L}{3,}/gu) || []));
}

/** True when two passages share most of their words: the same text on two pages of a scan. */
export function similar(a: Set<string>, b: Set<string>): boolean {
  if (!a.size || !b.size) return false;
  let shared = 0;
  for (const w of a) if (b.has(w)) shared += 1;
  return shared / (a.size + b.size - shared) >= 0.6;
}

interface HitRow {
  id: number;
  document_id: string;
  title: string;
  parts: string | null;
  page: number | null;
  section: string | null;
  text: string;
  snip: string;
}

/** Full-text search with citations. Every word must match; when nothing does, any word may. */
export async function searchLibrary(db: Database, text: string, options: { documentId?: string | null; limit?: number } = {}): Promise<LibraryResults> {
  const limit = Math.min(Math.max(options.limit ?? 12, 1), 50);
  const doc = options.documentId || null;
  for (const mode of ['all', 'any'] as const) {
    const match = searchQuery(text, mode);
    if (!match) return { mode: 'none', hits: [], counts: [], total: 0 };
    const { results: counted } = await db
      .prepare(
        `SELECT p.document_id AS documentId, d.title AS title, count(*) AS count
         FROM library_search JOIN library_passages p ON p.id = library_search.rowid JOIN library_documents d ON d.id = p.document_id
         WHERE library_search MATCH ? GROUP BY p.document_id ORDER BY count DESC, d.sort`,
      )
      .bind(match)
      .all<{ documentId: string; title: string; count: number }>();
    if (!counted.length) continue;
    const { results } = await db
      .prepare(
        `SELECT p.id, p.document_id, d.title, d.parts, p.page, p.section, p.text,
                snippet(library_search, 0, ?, ?, '…', 40) AS snip
         FROM library_search JOIN library_passages p ON p.id = library_search.rowid JOIN library_documents d ON d.id = p.document_id
         WHERE library_search MATCH ? AND (? IS NULL OR p.document_id = ?)
         ORDER BY bm25(library_search, 1.0, 3.0) LIMIT ?`,
      )
      .bind(OPEN, CLOSE, match, doc, doc, limit * 3)
      .all<HitRow>();
    const hits: Array<LibraryHit & { words: Set<string> }> = [];
    for (const r of results) {
      const w = wordSet(r.text);
      const same = hits.find((h) => h.documentId === r.document_id && similar(h.words, w));
      if (same) {
        if (r.page !== null && r.page !== same.page && !same.alsoPages.includes(r.page)) same.alsoPages.push(r.page);
        continue;
      }
      if (hits.length >= limit) continue;
      const parts = toDocument({ parts: r.parts } as DocumentRow).parts;
      hits.push({
        passageId: r.id,
        documentId: r.document_id,
        title: r.title,
        page: r.page,
        section: r.section,
        part: partFor({ parts }, r.page),
        snippet: markedHtml(r.snip),
        alsoPages: [],
        text: r.text,
        words: w,
      });
    }
    const counts = counted.map((c) => ({ ...c, count: Number(c.count) }));
    return {
      mode,
      hits: hits.map(({ words: _, ...h }) => ({ ...h, alsoPages: h.alsoPages.sort((a, b) => a - b) })),
      counts,
      total: counts.reduce((sum, c) => sum + c.count, 0),
    };
  }
  return { mode: 'all', hits: [], counts: [], total: 0 };
}

export interface PagePassage {
  id: number;
  section: string | null;
  /** Safe HTML, with the searched words marked when a search was given. */
  html: string;
}

/** The passages on one page (or, for documents cited by heading, the whole document). */
export async function readPage(db: Database, documentId: string, page: number | null, search = ''): Promise<PagePassage[]> {
  const { results } = await db
    .prepare(`SELECT id, section, text FROM library_passages WHERE document_id = ? AND ${page === null ? 'page IS NULL' : 'page = ?'} ORDER BY seq`)
    .bind(...(page === null ? [documentId] : [documentId, page]))
    .all<{ id: number; section: string | null; text: string }>();
  const marked = new Map<number, string>();
  const match = searchQuery(search, 'any');
  if (match && results.length) {
    const ids = results.map((r) => r.id);
    const { results: lit } = await db
      .prepare(`SELECT rowid AS id, highlight(library_search, 0, ?, ?) AS h FROM library_search WHERE library_search MATCH ? AND rowid IN (${ids.map(() => '?').join(', ')})`)
      .bind(OPEN, CLOSE, match, ...ids)
      .all<{ id: number; h: string }>();
    for (const r of lit) marked.set(Number(r.id), r.h);
  }
  return results.map((r) => ({ id: r.id, section: r.section, html: marked.has(r.id) ? markedHtml(marked.get(r.id)!) : escapeHtml(r.text) }));
}

/** The same passages as plain text. Empty when there are none. */
export async function pageText(db: Database, documentId: string, page: number | null): Promise<string> {
  const { results } = await db
    .prepare(`SELECT text FROM library_passages WHERE document_id = ? AND ${page === null ? 'page IS NULL' : 'page = ?'} ORDER BY seq`)
    .bind(...(page === null ? [documentId] : [documentId, page]))
    .all<{ text: string }>();
  return results.map((r) => r.text).join('\n\n');
}
