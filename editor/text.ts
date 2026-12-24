// What the editor does with text: it reads the marks a page's text is kept with into a document to
// edit, and writes the document back with the same marks. Each piece nobody touched is written
// exactly as it was, so opening and saving something never changes it.

import { Schema, type Attrs, type Mark, type Node, type NodeSpec, type MarkSpec } from 'prosemirror-model';
import { tableNodes } from 'prosemirror-tables';
import { ADDRESS, blocksOf, escapeHtml, inline, linesOf, linkAddresses, unescapeHtml } from '../src/markdown.ts';

/** How a page's text is kept. `article`, `message` and `links` are Markdown; `minutes` and `summary` have one mark at the start of each line. */
export type Format = 'article' | 'message' | 'links' | 'minutes' | 'summary';
export const FORMATS: Format[] = ['article', 'message', 'links', 'minutes', 'summary'];

export interface TextKind {
  schema: Schema;
  /** Text as a document. */
  read(text: string): Node;
  /** A document as text, with every piece written fresh. */
  write(doc: Node): string;
  /** What readers will see of a document, to compare two of them. Empty pieces and stray spaces don't count. */
  look(doc: Node): string;
  /** Text someone opened, and how to write what it has become. */
  open(text: string): { doc: Node; write(doc: Node): string };
}

/** A piece of a text as it was: the lines it takes up, and what's between it and the piece before. */
interface Piece {
  node: Node;
  raw: string;
  gap: string;
}

interface Grammar {
  schema: Schema;
  pieces(text: string): Piece[];
  /** One piece with its marks. Empty when there's nothing in it. */
  fresh(node: Node): string;
  /** What goes between two pieces that weren't next to each other before. */
  gap(before: Node, after: Node): string;
  /** Whether what was in front of a piece still keeps it apart when the piece before it is a different one. */
  apart(gap: string): boolean;
  look(node: Node): string;
}

const children = (node: Node): Node[] => {
  const out: Node[] = [];
  node.forEach((n) => out.push(n));
  return out;
};
const keyOf = (node: Node) => JSON.stringify(node.toJSON());

function textKind({ schema, pieces, fresh, gap, apart, look }: Grammar): TextKind {
  const docOf = (nodes: Node[]) => schema.topNodeType.createAndFill(null, nodes)!;
  const read = (text: string) => docOf(pieces(text).map((p) => p.node));
  const writer = (known: Piece[]) => {
    const places = new Map(known.map((p, i) => [p.node, i]));
    const alike = new Map<string, number[]>();
    known.forEach((p, i) => alike.set(keyOf(p.node), [...(alike.get(keyOf(p.node)) || []), i]));
    /** Which piece each part of the document was, or -1 for a new one. No piece is used twice. */
    const matched = (nodes: Node[]) => {
      const used = new Set<number>();
      const use = (i: number | undefined) => {
        if (i === undefined || used.has(i)) return -1;
        used.add(i);
        return i;
      };
      // One that nobody touched is still the same node. One that came back, such as by undo, says the same.
      const found = nodes.map((n) => use(places.get(n)));
      let last = -1;
      nodes.forEach((n, at) => {
        if (found[at] < 0) {
          const free = (alike.get(keyOf(n)) || []).filter((i) => !used.has(i));
          found[at] = use(free.find((i) => i > last) ?? free[0]);
        }
        if (found[at] >= 0) last = found[at];
      });
      return found;
    };
    return (doc: Node) => {
      const nodes = children(doc);
      const found = matched(nodes);
      let out = '';
      let before = -1;
      nodes.forEach((node, at) => {
        const i = found[at];
        const raw = i < 0 ? fresh(node) : known[i].raw;
        if (!raw.trim()) return;
        // Two pieces that are still neighbors keep what was between them, and so does one whose neighbor changed.
        const kept = i > 0 && ((before >= 0 && found[before] === i - 1) || apart(known[i].gap));
        if (before >= 0) out += kept ? known[i].gap : gap(nodes[before], node);
        out += raw;
        before = at;
      });
      return out;
    };
  };
  return {
    schema,
    read,
    write: writer([]),
    look: (doc) => {
      const seen: string[] = [];
      doc.forEach((n) => seen.push(look(n)));
      return seen.filter(Boolean).join('\n');
    },
    open(text) {
      const found = pieces(text);
      const doc = docOf(found.map((p) => p.node));
      const write = writer(found);
      return { doc, write: (now) => (now.eq(doc) ? text : write(now)) };
    },
  };
}

/** Lines `from` to `to`, and the gap before them back to line `after`. */
const cut = (lines: string[], after: number, from: number, to: number) => ({
  raw: lines.slice(from, to).join('\n'),
  gap: `\n${lines.slice(after, from).map((l) => `${l}\n`).join('')}`,
});
const oneLine = (text: string) => text.replace(/[\s\u00a0]+/g, ' ').trim();

// ---- Markdown: answers, the lines that say where one comes from, and replies on requests

/** An address the pages will link to, or null. */
export function linkTo(typed: string): string | null {
  const url = typed.trim();
  const full = /^[^\s@/:]+@[^\s@/]+\.[a-z]{2,}$/i.test(url) ? `mailto:${url}`
    : /^\+?[\d().\s-]{7,}$/.test(url) ? `tel:${url.replace(/[^\d+]/g, '')}`
      : /^(?:[a-z0-9-]+\.)+[a-z]{2,}(?:[/?#]\S*)?$/i.test(url) ? `https://${url}`
        : url;
  if (!/^(?:https:\/\/[^/]|mailto:.|tel:.|\/(?!\/)|#.)/i.test(full)) return null;
  // The marks would end the link early, or read as bold.
  return full.replace(/[\s()*`<>"\\[\]|]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`);
}

const marks: Record<'link' | 'em' | 'strong' | 'code', MarkSpec> = {
  link: {
    attrs: { href: {} },
    inclusive: false,
    parseDOM: [{ tag: 'a[href]', getAttrs: (a: any) => { const href = linkTo(a.getAttribute('href')); return href ? { href } : false; } }],
    toDOM: (m) => ['a', { href: m.attrs.href, title: m.attrs.href }, 0],
  },
  em: { parseDOM: [{ tag: 'i' }, { tag: 'em' }, { style: 'font-style=italic' }], toDOM: () => ['em', 0] },
  strong: {
    parseDOM: [
      { tag: 'strong' },
      // Google Docs wraps what it copies in a <b> that isn't bold.
      { tag: 'b', getAttrs: (b: any) => b.style.fontWeight !== 'normal' && null },
      { style: 'font-weight=400', clearMark: (m) => m.type.name === 'strong' },
      { style: 'font-weight', getAttrs: (v: any) => /^(?:bold(?:er)?|[5-9]\d{2,})$/.test(v) && null },
    ],
    toDOM: () => ['strong', 0],
  },
  code: { parseDOM: [{ tag: 'code' }], toDOM: () => ['code', 0] },
};
const paragraph: NodeSpec = { group: 'block', content: 'inline*', parseDOM: [{ tag: 'p' }], toDOM: () => ['p', 0] };
const table = tableNodes({ tableGroup: 'block', cellContent: 'paragraph+', cellAttributes: {} });
// The first row is always the heading row, so there's one kind of cell. Merged cells have no marks, so they come in as one.
const cell: NodeSpec = { ...table.table_cell, parseDOM: [{ tag: 'td' }, { tag: 'th' }], toDOM: () => ['td', 0] };

const lists: Record<string, NodeSpec> = {
  bullet_list: { group: 'block', content: 'list_item+', parseDOM: [{ tag: 'ul' }], toDOM: () => ['ul', 0] },
  ordered_list: { group: 'block', content: 'list_item+', parseDOM: [{ tag: 'ol' }], toDOM: () => ['ol', 0] },
  list_item: { content: 'paragraph+', defining: true, parseDOM: [{ tag: 'li' }], toDOM: () => ['li', 0] },
};
const articleSchema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph,
    heading: {
      group: 'block', content: 'inline*', defining: true,
      // A heading someone adds goes under the question. One that was there stays at its level.
      attrs: { level: { default: 4 } },
      parseDOM: ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].map((tag) => ({ tag, getAttrs: (h: any) => ({ level: Number(h.getAttribute('data-level')) || 4 }) })),
      toDOM: (n) => ['h4', { 'data-level': n.attrs.level }, 0],
    },
    ...lists,
    table: table.table,
    table_row: { ...table.table_row, content: 'table_cell+' },
    table_cell: cell,
    text: { group: 'inline' },
  },
  marks,
});
// A message has no headings or tables, and a list in it can start at any number.
const messageSchema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph,
    ...lists,
    ordered_list: {
      ...lists.ordered_list,
      attrs: { start: { default: 1 } },
      parseDOM: [{ tag: 'ol', getAttrs: (ol: any) => ({ start: Math.max(0, parseInt(ol.getAttribute('start') ?? '1', 10) || 0) }) }],
      toDOM: (n) => ['ol', n.attrs.start === 1 ? {} : { start: n.attrs.start }, 0],
    },
    text: { group: 'inline' },
  },
  marks,
});
const linksSchema = new Schema({ nodes: { doc: { content: 'paragraph+' }, paragraph, text: { group: 'inline' } }, marks });

/** Text with its bold, italic and links, read by the same rules as the page. */
function inlineNodes(schema: Schema, text: string): Node[] {
  const on = new Map<string, Attrs | null>();
  const out: Node[] = [];
  // inline() writes only these tags, and escapes everything else.
  for (const [piece, close, tag, href] of inline(linkAddresses(text)).matchAll(/<(\/?)(code|strong|em|a)(?: href="([^"]*)")?>|[^<]+/g)) {
    const name = tag === 'a' ? 'link' : tag;
    if (!tag) out.push(schema.text(unescapeHtml(piece), [...on].map(([n, attrs]) => schema.mark(n, attrs))));
    else if (close) on.delete(name);
    else on.set(name, name === 'link' ? { href: unescapeHtml(href) } : null);
  }
  return out;
}

interface Run {
  text: string;
  link: string;
  em: boolean;
  strong: boolean;
  code: boolean;
}

/** A block's text in stretches that look the same, with single spaces and none at the ends. A typed address counts as the link it will be. */
function runsIn(node: Node): Run[] {
  const out: Run[] = [];
  const add = (text: string, marks: readonly Mark[], href = '') => {
    const has = (name: string) => marks.find((m) => m.type.name === name);
    const words = text.replace(/[\s\u00a0]+/g, ' ').replace(!out.length || out[out.length - 1].text.endsWith(' ') ? /^ / : /^$/, '');
    if (words) out.push({ text: words, link: href || has('link')?.attrs.href || '', em: Boolean(has('em')), strong: Boolean(has('strong')), code: Boolean(has('code')) });
  };
  node.descendants((n) => {
    // A second paragraph in a cell goes on after a space.
    if (n.type.name === 'paragraph') add(' ', []);
    if (!n.isText) return;
    if (n.marks.some((m) => m.type.name === 'link')) return add(n.text!, n.marks);
    n.text!.split(ADDRESS_PARTS).forEach((t, i) => add(t, n.marks, i % 2 ? t : ''));
  });
  const last = out.at(-1);
  if (last) last.text = last.text.trimEnd();
  return out.filter((r) => r.text);
}
const ADDRESS_PARTS = new RegExp(`(${ADDRESS.source})`);

/** Marks around the words only: the spaces at either end stay outside them. */
const around = (text: string, open: string, close = open) => text.replace(/^(\s*)([\s\S]*?)(\s*)$/, (_, a: string, words: string, b: string) => (words ? `${a}${open}${words}${close}${b}` : a + b));

type Wrap = (text: string, run: Run) => string;
/** Puts marks around each stretch that has them, the outermost first. */
function nest(runs: Run[], levels: Array<[keyof Run, Wrap]>, text: (r: Run) => string): string {
  if (!levels.length) return runs.map(text).join('');
  const [[key, wrap], ...inner] = levels;
  let out = '';
  for (let from = 0, to = 0; from < runs.length; from = to) {
    while (to < runs.length && runs[to][key] === runs[from][key]) to++;
    const words = nest(runs.slice(from, to), inner, text);
    out += runs[from][key] ? wrap(words, runs[from]) : words;
  }
  return out;
}

/** A block's text with its marks. `careful` keeps characters that would read as marks as they are. */
function inlineText(node: Node, careful: boolean): string {
  return nest(runsIn(node), [
    // An address on its own becomes a link without marks.
    ['link', (t, r) => (!careful && t === r.link && linkAddresses(t) === `[${t}](${t})` ? t : around(t, '[', `](${r.link})`))],
    ['em', (t) => around(t, '*')],
    ['strong', (t) => around(t, '**')],
    ['code', (t) => around(t, '`')],
  ], (r) => (careful ? r.text.replace(/[\\*`[\]]/g, '\\$&') : r.text));
}

/** The same, as the page would show it. */
const inlineLook = (node: Node) =>
  nest(runsIn(node), [
    ['link', (t, r) => around(t, `<a href="${escapeHtml(r.link)}">`, '</a>')],
    ['em', (t) => around(t, '<em>', '</em>')],
    ['strong', (t) => around(t, '<strong>', '</strong>')],
    ['code', (t) => around(t, '<code>', '</code>')],
  ], (r) => escapeHtml(r.text));

/** What a paragraph starts with that would make it something else. */
const STARTS = /^(#{1,4}(?=\s)|[-*](?=\s)|\d+(?=\.\s)|(?=\|))/;

function blockText(node: Node, careful: boolean): string {
  const text = (n: Node) => inlineText(n, careful);
  switch (node.type.name) {
    case 'heading':
      return text(node) && `${'#'.repeat(node.attrs.level)} ${text(node)}`;
    case 'bullet_list':
    case 'ordered_list':
      return children(node).flatMap(children).map(text).filter(Boolean).map((t, i) => `${node.type.name === 'bullet_list' ? '-' : `${(node.attrs.start ?? 1) + i}.`} ${t}`).join('\n');
    case 'table': {
      const rows = children(node).map((row) => children(row).map((c) => text(c).replace(/(?<!\\)\|/g, '\\|'))).filter((row) => row.some(Boolean));
      const line = (cells: string[]) => `| ${cells.join(' | ')} |`;
      return rows.length ? [line(rows[0]), line(rows[0].map(() => '---')), ...rows.slice(1).map(line)].join('\n') : '';
    }
    default:
      return careful ? text(node).replace(STARTS, (mark) => (/\d/.test(mark) ? `${mark}\\` : `\\${mark}`)) : text(node);
  }
}

function blockLook(node: Node): string {
  const tag = (name: string, inner: string) => inner && `<${name}>${inner}</${name}>`;
  switch (node.type.name) {
    case 'heading':
      return tag(`h${node.attrs.level}`, inlineLook(node));
    case 'bullet_list':
    case 'ordered_list': {
      const items = children(node).flatMap(children).map((p) => tag('li', inlineLook(p))).join('');
      const list = node.type.name === 'bullet_list' ? 'ul' : 'ol';
      return items && `<${list}${(node.attrs.start ?? 1) === 1 ? '' : ` start="${node.attrs.start}"`}>${items}</${list}>`;
    }
    case 'table': {
      const rows = children(node).map((row) => children(row).map(inlineLook)).filter((row) => row.some(Boolean));
      return tag('table', rows.map((row) => `<tr>${row.map((c) => `<td>${c}</td>`).join('')}</tr>`).join(''));
    }
    default:
      return tag('p', inlineLook(node));
  }
}

function articlePieces(text: string): Piece[] {
  const s = articleSchema;
  const words = (type: string, t: string, attrs: Attrs | null = null) => s.node(type, attrs, inlineNodes(s, t));
  const lines = linesOf(text);
  let after = 0;
  return blocksOf(lines).map((b) => {
    const node = b.kind === 'heading' ? words('heading', b.text, { level: b.level })
      : b.kind === 'list' ? s.node(b.ordered ? 'ordered_list' : 'bullet_list', null, b.items.map((t) => s.node('list_item', null, words('paragraph', t))))
        : b.kind === 'table' ? s.node('table', null, b.rows.map((row) => s.node('table_row', null, row.map((t) => s.node('table_cell', null, words('paragraph', t))))))
          : words('paragraph', b.text);
    const piece = { node, ...cut(lines, after, b.from, b.to) };
    after = b.to;
    return piece;
  });
}

/** Marks only where they're needed: the plain way first, and with backslashes if that would read as something else. */
const surely = (node: Node, look: (n: Node) => string, write: (careful: boolean) => string, read: (text: string) => string) => {
  const usual = write(false);
  if (read(usual) === look(node)) return usual;
  const careful = write(true);
  return read(careful) === look(node) ? careful : usual;
};

const article: TextKind = textKind({
  schema: articleSchema,
  pieces: articlePieces,
  fresh: (node) => surely(node, blockLook, (careful) => blockText(node, careful), (t) => articlePieces(t).map((p) => blockLook(p.node)).join('\n')),
  gap: () => '\n\n',
  apart: (gap) => /\n[^\S\n]*\n/.test(gap),
  look: blockLook,
});

function messagePieces(text: string): Piece[] {
  const s = messageSchema;
  const words = (t: string) => s.node('paragraph', null, inlineNodes(s, t));
  const lines = linesOf(text);
  let after = 0;
  return blocksOf(lines, true).flatMap((b): Piece[] => {
    // Each line of a paragraph is its own, as Enter makes them.
    const nodes = b.kind === 'list' ? [s.node(b.ordered ? 'ordered_list' : 'bullet_list', b.ordered ? { start: b.start } : null, b.items.map((t) => s.node('list_item', null, words(t))))]
      : b.kind === 'text' ? b.text.split('\n').map(words) : [];
    return nodes.map((node, i) => {
      const [from, to] = b.kind === 'list' ? [b.from, b.to] : [b.from + i, b.from + i + 1];
      const piece = { node, ...cut(lines, after, from, to) };
      after = to;
      return piece;
    });
  });
}

const message: TextKind = textKind({
  schema: messageSchema,
  pieces: messagePieces,
  fresh: (node) => surely(node, blockLook, (careful) => blockText(node, careful), (t) => messagePieces(t).map((p) => blockLook(p.node)).join('\n')),
  gap: () => '\n\n',
  apart: (gap) => /\n[^\S\n]*\n/.test(gap),
  look: blockLook,
});

function linkPieces(text: string): Piece[] {
  const lines = linesOf(text);
  let after = 0;
  return lines.flatMap((line, i) => {
    if (!line.trim()) return [];
    const piece = { node: linksSchema.node('paragraph', null, inlineNodes(linksSchema, line.trim())), ...cut(lines, after, i, i + 1) };
    after = i + 1;
    return [piece];
  });
}

const links: TextKind = textKind({
  schema: linksSchema,
  pieces: linkPieces,
  fresh: (node) => surely(node, blockLook, (careful) => inlineText(node, careful), (t) => linkPieces(t).map((p) => blockLook(p.node)).join('\n')),
  gap: () => '\n',
  apart: () => true,
  look: blockLook,
});

// ---- One mark at the start of each line: the minutes and the packet summaries

/** What a line can be, by the mark it's kept with. */
const LINE_MARKS: Record<string, string> = { topic: '#', point: '-', decision: '!', task: '>', words: '' };
const NOTE = String.raw`\[check: [^\]]*\]`;
const PLACE = String.raw`\[(?:[Ff]rom )?(?:\d{1,3}(?::\d\d){1,2}|[Pp]art \d+)[^\]]*\]`;

/** A [check: …] note or a place in the recording is one solid thing, so nobody can leave half of one behind. */
const chip: NodeSpec = {
  group: 'inline', inline: true, atom: true, draggable: false,
  attrs: { raw: {} },
  leafText: (n) => n.attrs.raw,
  parseDOM: [{ tag: 'span[data-chip]', getAttrs: (s: any) => ({ raw: s.getAttribute('data-chip') }) }],
  toDOM: (n) => ['span', { 'data-chip': n.attrs.raw, class: isNote(n) ? 'ed-note' : 'ed-place' }, n.attrs.raw.slice(1, -1)],
};
export const isNote = (n: Node) => n.type.name === 'chip' && n.attrs.raw.startsWith('[check: ');

function lineKind(names: string[], chips: RegExp): TextKind {
  const s = new Schema({
    nodes: {
      doc: { content: 'line+' },
      ...Object.fromEntries(names.map((name): [string, NodeSpec] => [name, {
        group: 'line', content: 'inline*', marks: '', defining: name !== 'words',
        parseDOM: name === 'topic' ? ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].map((tag) => ({ tag })) : name === 'point' ? [{ tag: 'p[data-line=point]' }, { tag: 'li' }] : [{ tag: `p[data-line=${name}]` }, ...(name === 'words' ? [{ tag: 'p' }] : [])],
        toDOM: () => (name === 'topic' ? ['h3', 0] : ['p', { 'data-line': name }, 0]),
      }])),
      chip,
      text: { group: 'inline' },
    },
  });
  const marked = names.filter((n) => LINE_MARKS[n]);
  const nodes = (text: string) => text.split(chips).filter(Boolean).map((t) => (t.replace(chips, '') ? s.text(t) : s.node('chip', { raw: t })));
  const textIn = (node: Node) => oneLine(node.textBetween(0, node.content.size, ' ', (n) => n.attrs.raw));
  const fresh = (node: Node) => {
    const text = textIn(node);
    // Plain words that start with a mark, such as "-5 degrees", would lose it, so they become a point.
    const mark = LINE_MARKS[node.type.name] || (/^[#!>*•-]/.test(text) ? LINE_MARKS.point : '');
    return text && [mark, text].filter(Boolean).join(' ');
  };
  return textKind({
    schema: s,
    pieces(text) {
      const lines = linesOf(text);
      let after = 0;
      return lines.flatMap((raw, i) => {
        const line = raw.trim();
        if (!line) return [];
        // The same reading as minutesTopics (src/minutes.ts) and summaryBlocks (src/packets.ts).
        const mark = line.startsWith('#') ? '#' : /^[!>*•-](?=\s*\S)/.exec(line)?.[0].replace(/[*•]/, '-');
        const name = marked.find((n) => LINE_MARKS[n] === mark);
        const piece = { node: s.node(name || 'words', null, nodes(name === 'topic' ? line.replace(/^#+\s*/, '') : name ? line.slice(1).trim() : line)), ...cut(lines, after, i, i + 1) };
        after = i + 1;
        return [piece];
      });
    },
    fresh,
    gap: (_, after) => (after.type.name === 'topic' ? '\n\n' : '\n'),
    apart: () => true,
    look: (node) => (textIn(node) ? `${node.type.name}: ${textIn(node)}` : ''),
  });
}

export const KINDS: Record<Format, TextKind> = {
  article,
  message,
  links,
  minutes: lineKind(['words', 'topic', 'point', 'decision', 'task'], new RegExp(`(${NOTE}|${PLACE})`)),
  // A summary has page numbers in it, not places in a recording.
  summary: lineKind(['words', 'topic', 'point', 'decision'], new RegExp(`(${NOTE})`)),
};
