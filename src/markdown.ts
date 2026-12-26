// A small, safe Markdown renderer for pack content: headings, paragraphs, lists,
// pipe tables, bold, italic, inline code and links. All text is escaped first,
// so a pack can never inject HTML or scripts into the page. The editor staff write
// in (editor/) reads text with the same functions, so it shows what the page will.

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeUrl(url: string): string | null {
  const u = url.trim();
  if (/^https:\/\//i.test(u) || /^mailto:/i.test(u) || /^tel:/i.test(u) || u.startsWith('/') || u.startsWith('#')) return u;
  return null;
}

// A backslash keeps the mark after it as plain text: "5\*3". The kept marks wait in characters no
// text uses while the rest is read.
const HELD = 0xe000;
export const holdMarks = (text: string) => text.replace(/\\([!-/:-@[-`{-~])/g, (_, c: string) => String.fromCharCode(HELD + c.charCodeAt(0)));
export const releaseMarks = (text: string) => text.replace(/[\ue021-\ue07e]/g, (c) => String.fromCharCode(c.charCodeAt(0) - HELD));

/** A web address that's typed out. */
export const ADDRESS = /(?<!\]\()(?<![\w/])https:\/\/[^\s)<>|*`[\]\\]*[^\s)<>|*`[\]\\.,;:!?'"]/g;
const LINK_OR_ADDRESS = new RegExp(`\\[(?:\\\\.|[^\\]\\\\])+\\]\\([^)\\s]+\\)|${ADDRESS.source}`, 'g');
/** The end of a number with another country's code isn't one: a link from it would call someone else. */
export const PHONE = /(?<![\w.-]|\+\d[\d() .-]{0,12}[ )])(?:\+1[-. ]?)?(?:(?:\(\d{3}\) ?|\d{3}[-. ])?\d{3}[-. ]\d{4})(?![\w-])/g;
export const phoneLink = (n: string) => `<a href="tel:${n.replace(/[^\d+]/g, '')}">${n}</a>`;
/** Plain text for a page, with each phone number a link that calls it. */
export const phoneLinks = (text: string) => escapeHtml(text).replace(PHONE, phoneLink);

/** Turns web addresses that are typed out into Markdown links. One that's already in a link's words stays as it is. */
export const linkAddresses = (md: string) => md.replace(LINK_OR_ADDRESS, (found) => (found.startsWith('[') ? found : `[${found}](${found})`));

export function inline(text: string): string {
  let s = escapeHtml(holdMarks(text));
  s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label: string, url: string) => {
    const safe = safeUrl(url.replace(/&amp;/g, '&'));
    return safe ? `<a href="${escapeHtml(safe)}">${label}</a>` : label;
  });
  return s.replace(/[\ue021-\ue07e]/g, (c) => escapeHtml(releaseMarks(c)));
}

export function slugify(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
}

export interface Section {
  id: string;
  title: string;
  html: string;
  text: string;
}

/** A piece of a document, and the lines it takes up: from `from` up to `to`. */
export type Block = { from: number; to: number } & (
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'list'; ordered: boolean; items: string[]; start?: number }
  | { kind: 'table'; rows: string[][] }
  | { kind: 'text'; text: string }
);

export const linesOf = (md: string) => md.replace(/\r\n?/g, '\n').split('\n');

const BULLET = /^\s*[-*]\s+/;
const NUMBER = /^\s*\d+\.\s+/;
const ROW = /^\s*\|/;
/** What goes on with a paragraph: a line that starts nothing else. */
const TEXT = /^(?!#{1,4}\s|\s*[-*]\s|\s*\d+\.\s|\s*\||\s*$)/;
// A message shows the numbers people typed. A browser can't count from a longer one, so that's just text.
const MESSAGE_NUMBER = /^\s*\d{1,9}\.\s+/;
const MESSAGE_TEXT = /^(?!\s*[-*]\s|\s*\d{1,9}\.\s|\s*$)/;

/**
 * Reads a document's lines as headings, lists, tables and paragraphs. A message has only lists and
 * paragraphs, each line of it stays a line, and its numbers stay as they were typed.
 */
export function blocksOf(lines: string[], message = false): Block[] {
  const out: Block[] = [];
  let i = 0;
  /** This line, and the ones after it that match. It always takes this one, so the reading never stands still. */
  const run = (goesOn: (line: string, n: number) => boolean) => {
    const from = i++;
    while (i < lines.length && goesOn(lines[i], i - from)) i++;
    return { from, to: i, found: lines.slice(from, i) };
  };
  const number = message ? MESSAGE_NUMBER : NUMBER;
  while (i < lines.length) {
    const heading = message ? null : /^(#{1,4})\s+(.*)$/s.exec(lines[i]);
    if (heading) {
      out.push({ kind: 'heading', level: heading[1].length, text: heading[2].trim(), from: i, to: ++i });
    } else if (BULLET.test(lines[i]) || number.test(lines[i])) {
      const mark = BULLET.test(lines[i]) ? BULLET : number;
      const start = message && mark === number ? parseInt(lines[i], 10) : undefined;
      const { from, to, found } = run((l, n) => mark.test(l) && (start === undefined || parseInt(l, 10) === start + n));
      out.push({ kind: 'list', ordered: mark === number, items: found.map((l) => l.replace(mark, '')), from, to, ...(start === undefined ? {} : { start }) });
    } else if (!message && ROW.test(lines[i])) {
      const { from, to, found } = run((l) => ROW.test(l));
      const rows = found
        .map((l) => l.trim().replace(/^\||(?<!\\)\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim()))
        .filter((cells) => !cells.every((c) => /^:?-{2,}:?$/.test(c)));
      if (rows.length) out.push({ kind: 'table', rows, from, to });
    } else if (lines[i].trim() === '') {
      i++;
    } else {
      const { from, to, found } = run((l) => (message ? MESSAGE_TEXT : TEXT).test(l));
      out.push({ kind: 'text', text: found.map((l) => l.trim()).join(message ? '\n' : ' '), from, to });
    }
  }
  return out;
}

const linked = (text: string) => inline(linkAddresses(text));

/** A piece of a message as HTML. In an email, `site` goes in front of links to pages here. */
function messageBlock(b: Block, site: string): string {
  const html = b.kind === 'list'
    ? `<${b.ordered ? `ol${b.start === 1 ? '' : ` start="${b.start}"`}` : 'ul'}>${b.items.map((t) => `<li>${linked(t)}</li>`).join('')}</${b.ordered ? 'ol' : 'ul'}>`
    : b.kind === 'text' ? `<p>${b.text.split('\n').map(linked).join('<br>')}</p>` : '';
  return site ? html.replace(/<a href="#[^"]*">(.*?)<\/a>/gs, '$1').replace(/<a href="\//g, `<a href="${escapeHtml(site)}/`) : html;
}

/** A reply or a note as HTML, with typed-out addresses as links. */
export const messageHtml = (md: string, site = '') => blocksOf(linesOf(md), true).map((b) => messageBlock(b, site)).join('\n');

const CHARS: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
/** What escapeHtml escaped, as it was. */
export const unescapeHtml = (html: string) => html.replace(/&(?:amp|lt|gt|quot|#39);/g, (x) => CHARS[x]);

/** The same message as plain text, for the part of an email without HTML. A link's address goes after its words. */
export function messageText(md: string, site: string): string {
  const words = (html: string) => unescapeHtml(html
    .replace(/<a href="(?:mailto:|tel:)?([^"]*)">(.*?)<\/a>/gs, (_, to: string, label: string) => (label === to ? to : `${label} (${to})`))
    .replace(/<br>/g, '\n')
    .replace(/<[^>]+>/g, ''));
  return blocksOf(linesOf(md), true).map((b) => {
    const html = messageBlock(b, site);
    return b.kind === 'list' ? [...html.matchAll(/<li>(.*?)<\/li>/gs)].map(([, item], i) => `${b.ordered ? `${b.start! + i}.` : '-'} ${words(item)}`).join('\n') : words(html);
  }).join('\n\n');
}

/** Renders Markdown to HTML, with `words` for the text in each piece. Level-2 headings also split the document into sections. */
export function renderMarkdown(md: string, words = inline): { html: string; sections: Section[] } {
  const out: string[] = [];
  const sections: Section[] = [];
  let current: { id: string; title: string; start: number; textStart: number } | null = null;
  const plain: string[] = [];

  const closeSection = () => {
    if (current) {
      sections.push({
        id: current.id,
        title: current.title,
        html: out.slice(current.start).join('\n'),
        text: releaseMarks(holdMarks(plain.slice(current.textStart).join(' '))),
      });
    }
  };

  for (const b of blocksOf(linesOf(md))) {
    if (b.kind === 'heading') {
      const id = slugify(b.text);
      if (b.level === 2) {
        closeSection();
        current = { id, title: b.text, start: out.length, textStart: plain.length };
      }
      out.push(`<h${b.level} id="${id}">${words(b.text)}</h${b.level}>`);
      plain.push(b.text);
    } else if (b.kind === 'list') {
      const tag = b.ordered ? 'ol' : 'ul';
      out.push(`<${tag}>${b.items.map((item) => `<li>${words(item)}</li>`).join('')}</${tag}>`);
      plain.push(...b.items);
    } else if (b.kind === 'table') {
      const [head, ...body] = b.rows;
      const th = head.map((c) => `<th scope="col">${words(c)}</th>`).join('');
      const trs = body.map((r) => `<tr>${r.map((c) => `<td>${words(c)}</td>`).join('')}</tr>`).join('');
      out.push(`<div class="table-wrap"><table><thead><tr>${th}</tr></thead><tbody>${trs}</tbody></table></div>`);
      for (const r of b.rows) plain.push(r.join(' '));
    } else {
      out.push(`<p>${words(b.text)}</p>`);
      plain.push(b.text);
    }
  }
  closeSection();
  return { html: out.join('\n'), sections };
}
