// Pages for the document library: the list with search, one document, and one page.
// Document text comes from the records database and is always escaped; search marks
// are added after escaping (see library.ts).

import type { LibraryKind, Pack } from './types.ts';
import { showDate, today } from './clocks.ts';
import { formForDocument } from './forms.ts';
import { escapeHtml as e } from './markdown.ts';
import { layout } from './render.ts';
import { timeZoneOf } from './requests.ts';
import { partFor, type LibraryDocument, type LibraryResults, type PagePassage } from './library.ts';

const KIND_LABEL: Record<LibraryKind, string> = {
  governing: 'Governing documents',
  policy: 'Board policies',
  form: 'Forms',
  guide: 'Guides',
  reference: 'Reference',
  minutes: 'Minutes',
  other: 'Other documents',
};

const main = (inner: string) => `<main id="content"><div class="wrap">${inner}</div></main>`;

/** For a paper form the site has a real form for: where to fill it in. */
function fillInstead(pack: Pack, doc: LibraryDocument): string {
  const form = formForDocument(pack, doc.id);
  if (!form) return '';
  return `<div class="callout"><p style="margin-top:0"><strong>You can fill this in online.</strong> The text below is a copy of the paper form, kept for searching.</p><p style="margin:0"><a class="btn" href="/forms/${e(form.id)}">Open the form</a></p></div>`;
}

const CHECK_ORIGINAL = 'These copies are for searching. If they differ from the original documents, go by the originals.';

function ocrNote(doc: LibraryDocument): string {
  return doc.textFrom === 'ocr'
    ? '<p class="meta">This text was read by machine from a scan, so words and numbers can be off. Check the original before relying on it.</p>'
    : '';
}

function originalLink(doc: LibraryDocument, page?: number | null): string {
  if (!doc.sourceUrl) return '';
  const where = doc.sourceLabel ? ` (${e(doc.sourceLabel)})` : '';
  const label = page ? `Open the original and go to page ${page}` : 'Open the original';
  return `<a href="${e(doc.sourceUrl)}">${label}</a>${where}`;
}

function searchForm(q: string, doc?: LibraryDocument): string {
  const label = doc ? `Search ${doc.title}` : 'Search the documents';
  return `<form class="ask" action="/library" method="get" role="search"><label class="sr" for="lq">${e(label)}</label>${doc ? `<input type="hidden" name="doc" value="${e(doc.id)}">` : ''}<input id="lq" name="q" type="search" maxlength="200" value="${e(q)}" placeholder="${doc ? `Search ${e(doc.title)}` : 'For example: fence height, quorum, late fee'}"><button class="btn" type="submit">Search</button></form>`;
}

export function pageHref(docId: string, page: number | null, q: string, passageId?: number): string {
  const query = q ? `?q=${encodeURIComponent(q)}` : '';
  return page === null ? `/library/${e(docId)}${query}${passageId ? `#p${passageId}` : ''}` : `/library/${e(docId)}/${page}${query}`;
}

function facts(doc: LibraryDocument): string {
  const bits = [KIND_LABEL[doc.kind]];
  if (doc.pages) bits.push(`${doc.pages} ${doc.pages === 1 ? 'page' : 'pages'}`);
  if (doc.textFrom === 'ocr') bits.push('text read from a scan');
  return bits.map(e).join(' · ');
}

export function libraryEmpty(pack: Pack): string {
  return layout(pack, 'Documents', '/library', main(`<h1>Documents</h1><p>No documents are loaded yet. Try the <a href="/faq">questions and answers</a>.</p>`));
}

function documentList(pack: Pack, docs: LibraryDocument[]): string {
  const groups = new Map<LibraryKind, LibraryDocument[]>();
  for (const d of docs) groups.set(d.kind, [...(groups.get(d.kind) || []), d]);
  return [...groups.entries()]
    .map(([kind, list]) => {
      const items = list
        .map((d) => {
          const bits: string[] = [];
          if (d.pages) bits.push(`${d.pages} ${d.pages === 1 ? 'page' : 'pages'}`);
          if (d.textFrom === 'ocr') bits.push('read from a scan');
          if (d.sourceUrl) bits.push(`<a href="${e(d.sourceUrl)}">Open the original</a>`);
          const form = formForDocument(pack, d.id);
          if (form) bits.unshift(`<a href="/forms/${e(form.id)}"><strong>Fill it in online</strong></a>`);
          return `<li class="card"><h3><a href="/library/${e(d.id)}">${e(d.title)}</a></h3>${d.summary ? `<p>${e(d.summary)}</p>` : ''}<p class="meta">${bits.join(' · ')}</p></li>`;
        })
        .join('');
      return `<section aria-labelledby="h-${kind}"><h2 id="h-${kind}">${e(KIND_LABEL[kind])}</h2><ul class="doclist">${items}</ul></section>`;
    })
    .join('');
}

export function citation(hit: LibraryResults['hits'][number], q: string): string {
  const bits = [`<a href="/library/${e(hit.documentId)}">${e(hit.title)}</a>`];
  bits.push(hit.page === null ? `<a href="${pageHref(hit.documentId, null, q, hit.passageId)}">read this part</a>` : `<a href="${pageHref(hit.documentId, hit.page, q)}">page ${hit.page}</a>`);
  if (hit.section) bits.push(e(hit.section));
  if (hit.part) bits.push(e(hit.part));
  return bits.join(' · ');
}

function resultsBlock(q: string, results: LibraryResults, docs: LibraryDocument[], docId: string | null): string {
  const scoped = docId ? docs.find((d) => d.id === docId) : undefined;
  if (results.mode === 'none') return `<p role="status">Type a word or two to search for.</p>`;
  if (!results.hits.length) {
    return `<div role="status"><p>Nothing in ${scoped ? e(scoped.title) : 'the documents'} matches “${e(q)}”.${scoped ? ` <a href="/library?q=${encodeURIComponent(q)}">Search every document</a>.` : ''}</p>
<p>Try other words, look in the <a href="/faq?q=${encodeURIComponent(q)}">questions and answers</a>, or <a href="/request?kind=question">ask a question</a>.</p></div>`;
  }
  const docsCount = results.counts.length;
  const where = scoped ? e(scoped.title) : `${docsCount} ${docsCount === 1 ? 'document' : 'documents'}`;
  const scopedCount = scoped ? (results.counts.find((c) => c.documentId === scoped.id)?.count ?? 0) : results.total;
  const repeats = results.hits.reduce((n, h) => n + h.alsoPages.length, 0);
  const shown = results.hits.length + repeats < scopedCount ? ` Showing the ${results.hits.length} closest.` : repeats ? ' Repeated copies of the same text are shown once.' : '';
  const summary = `<p role="status">${scopedCount} ${scopedCount === 1 ? 'passage' : 'passages'} in ${where} ${results.mode === 'all' ? `match “${e(q)}”` : `have some of the words in “${e(q)}” (none has them all)`}.${shown}</p>`;
  const chips =
    docsCount > 1 || scoped
      ? `<nav aria-label="Filter by document"><ul class="chips"><li><a class="chip" href="/library?q=${encodeURIComponent(q)}"${scoped ? '' : ' aria-current="true"'}>All (${results.total})</a></li>${results.counts
          .map((c) => `<li><a class="chip" href="/library?q=${encodeURIComponent(q)}&amp;doc=${e(c.documentId)}"${c.documentId === docId ? ' aria-current="true"' : ''}>${e(c.title)} (${c.count})</a></li>`)
          .join('')}</ul></nav>`
      : '';
  const items = results.hits
    .map((h) => {
      const also = h.alsoPages.length
        ? `<p class="meta">Nearly the same text is also on ${h.alsoPages.length === 1 ? 'page' : 'pages'} ${h.alsoPages.map((p) => `<a href="${pageHref(h.documentId, p, q)}">${p}</a>`).join(', ')}.</p>`
        : '';
      return `<li class="card"><p class="meta">${citation(h, q)}</p><blockquote><p>${h.snippet}</p></blockquote>${also}</li>`;
    })
    .join('');
  return `${summary}${chips}<ol class="hits">${items}</ol>`;
}

/** The Documents page: search box, then results or the list of documents. */
export function libraryHome(pack: Pack, docs: LibraryDocument[], q: string, results: LibraryResults | null, docId: string | null, checked: Date | null = null): string {
  const scoped = docId ? docs.find((d) => d.id === docId) : undefined;
  const body = `${searchForm(q, scoped)}
${results ? `<section aria-labelledby="h-results" style="margin-top:24px"><h2 id="h-results" class="sr">Search results</h2>${resultsBlock(q, results, docs, docId)}</section>` : `<div style="margin-top:32px">${documentList(pack, docs)}</div>`}
<p class="label" style="text-transform:none;letter-spacing:0;margin-top:32px">${CHECK_ORIGINAL}${checked ? ` The two were last compared on ${showDate(today(timeZoneOf(pack), checked))}.` : ''} ${e(pack.community.disclaimer)}</p>`;
  return layout(pack, q ? `“${q}” in the documents` : 'Documents', '/library', main(body), {
    title: 'Documents',
    intro: "Search the neighborhood's public documents. Every result shows where it came from: the document, the page and the section.",
  });
}

function passagesHtml(passages: PagePassage[]): string {
  let section: string | null | undefined;
  return passages
    .map((p) => {
      const heading = p.section && p.section !== section ? `<p class="label" id="p${p.id}">${e(p.section)}</p>` : '';
      const anchor = heading ? '' : ` id="p${p.id}"`;
      section = p.section;
      return `${heading}<div${anchor}><p>${p.html.split('\n\n').join('</p><p>')}</p></div>`;
    })
    .join('');
}

/** One document: what it is, where the original lives, and a search box for it. Documents cited by heading show their text here. */
export function documentPage(pack: Pack, doc: LibraryDocument, q: string, passages: PagePassage[] | null): string {
  const parts = doc.parts.length
    ? `<section aria-labelledby="h-parts"><h2 id="h-parts" style="font-size:21px">What's in this file</h2><ul>${doc.parts
        .map((p) => `<li><a href="/library/${e(doc.id)}/${p.from}">Pages ${p.from}${p.to > p.from ? `–${p.to}` : ''}</a>: ${e(p.label)}</li>`)
        .join('')}</ul></section>`
    : '';
  const read = doc.pages ? `<p><a class="btn outline" href="/library/${e(doc.id)}/1">Read from page 1</a></p>` : '';
  const body = `<p class="meta"><a href="/library">Documents</a></p>
<h1>${e(doc.title)}</h1>
${doc.summary ? `<p style="max-width:720px">${e(doc.summary)}</p>` : ''}
<p class="meta">${facts(doc)}${doc.sourceUrl ? ` · ${originalLink(doc)}` : ''}</p>
${fillInstead(pack, doc)}
${doc.note ? `<div class="callout"><p class="label">Before you rely on this</p><p style="margin:0">${e(doc.note)}</p></div>` : ''}
${ocrNote(doc)}
${searchForm(q, doc)}
${read}
${parts}
${passages ? `<article class="prose" style="margin-top:24px">${passagesHtml(passages)}</article>` : ''}
<p class="label" style="text-transform:none;letter-spacing:0;margin-top:32px">${CHECK_ORIGINAL}</p>`;
  return layout(pack, doc.title, '/library', main(body));
}

/** One page of a paged document, with links to the pages before and after. */
export function pageView(pack: Pack, doc: LibraryDocument, page: number, passages: PagePassage[], q: string): string {
  const total = doc.pages || page;
  const query = q ? `?q=${encodeURIComponent(q)}` : '';
  const prev = page > 1 ? `<a class="btn outline" href="/library/${e(doc.id)}/${page - 1}${query}" rel="prev">Page ${page - 1}</a>` : '<span></span>';
  const next = page < total ? `<a class="btn outline" href="/library/${e(doc.id)}/${page + 1}${query}" rel="next">Page ${page + 1}</a>` : '<span></span>';
  const part = partFor(doc, page);
  const text = passages.length ? passagesHtml(passages) : '<p>No text was found on this page. It may be a drawing, a map or a signature page; open the original to see it.</p>';
  const body = `<p class="meta"><a href="/library">Documents</a> · <a href="/library/${e(doc.id)}">${e(doc.title)}</a>${q ? ` · <a href="/library?q=${encodeURIComponent(q)}&amp;doc=${e(doc.id)}">back to results</a>` : ''}</p>
<h1>${e(doc.title)}, page ${page} <span class="meta" style="font-family:var(--body);font-size:17px">of ${total}</span></h1>
${part ? `<p class="badge">${e(part)}</p>` : ''}
${fillInstead(pack, doc)}
${doc.note ? `<div class="callout"><p class="label">Before you rely on this</p><p style="margin:0">${e(doc.note)}</p></div>` : ''}
${ocrNote(doc)}
<article class="prose">${text}</article>
<nav class="pager" aria-label="Pages">${prev}${doc.sourceUrl ? `<span>${originalLink(doc, page)}</span>` : ''}${next}</nav>
<p class="label" style="text-transform:none;letter-spacing:0;margin-top:32px">${CHECK_ORIGINAL}</p>`;
  return layout(pack, `${doc.title}, page ${page}`, '/library', main(body));
}
