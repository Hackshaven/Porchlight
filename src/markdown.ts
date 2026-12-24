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
  | { kind: 'list'; ordered: boolean; items: string[] }
  | { kind: 'table'; rows: string[][] }
  | { kind: 'text'; text: string }
);

export const linesOf = (md: string) => md.replace(/\r\n?/g, '\n').split('\n');

const BULLET = /^\s*[-*]\s+/;
const NUMBER = /^\s*\d+\.\s+/;
const ROW = /^\s*\|/;

/** Reads a document's lines as headings, lists, tables and paragraphs. */
export function blocksOf(lines: string[]): Block[] {
  const out: Block[] = [];
  let i = 0;
  /** The lines from here on that match. */
  const run = (test: RegExp) => {
    const from = i;
    while (i < lines.length && test.test(lines[i])) i++;
    return { from, to: i, found: lines.slice(from, i) };
  };
  while (i < lines.length) {
    const heading = /^(#{1,4})\s+(.*)$/.exec(lines[i]);
    if (heading) {
      out.push({ kind: 'heading', level: heading[1].length, text: heading[2].trim(), from: i, to: ++i });
    } else if (BULLET.test(lines[i]) || NUMBER.test(lines[i])) {
      const mark = BULLET.test(lines[i]) ? BULLET : NUMBER;
      const { from, to, found } = run(mark);
      out.push({ kind: 'list', ordered: mark === NUMBER, items: found.map((l) => l.replace(mark, '')), from, to });
    } else if (ROW.test(lines[i])) {
      const { from, to, found } = run(ROW);
      const rows = found
        .map((l) => l.trim().replace(/^\||(?<!\\)\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim()))
        .filter((cells) => !cells.every((c) => /^:?-{2,}:?$/.test(c)));
      if (rows.length) out.push({ kind: 'table', rows, from, to });
    } else if (lines[i].trim() === '') {
      i++;
    } else {
      const { from, to, found } = run(/^(?!#{1,4}\s|\s*[-*]\s|\s*\d+\.\s|\s*\||\s*$)/);
      out.push({ kind: 'text', text: found.map((l) => l.trim()).join(' '), from, to });
    }
  }
  return out;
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
