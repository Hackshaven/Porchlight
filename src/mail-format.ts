// The formatting of the board's mail (docs/mail.md): bold, headings, lists, tables and links, and nothing
// else. An email's own HTML is read into the few shapes below and written out again from those, so nothing
// of the original's markup is ever passed on: no fonts or colors, no pictures that tell a sender someone
// looked, no hidden words, no scripts.

import { decoded } from './intake-email.ts';
import { addressed, WEB } from './mail-words.ts';
import { escapeHtml as e } from './markdown.ts';

/** What a piece of text can be, as bits. The order here is the order they're written in. */
const MARKS = [['b', 1], ['i', 2], ['u', 4], ['s', 8], ['big', 16], ['code', 32], ['sub', 64], ['sup', 128]] as const;
const BOLD = 1;
const ITALIC = 2;
const UNDERLINE = 4;
const BIG = 16;

interface Run {
  text: string;
  marks: number;
  href?: string;
}
type LineTag = 'div' | 'p' | 'pre' | 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6';
/** One line or paragraph. A "\n" in it is a break. */
interface Line {
  tag: LineTag;
  rtl: boolean;
  runs: Run[];
}
interface Cell {
  head: boolean;
  cols: number;
  rows: number;
  kids: Block[];
}
type Block =
  | Line
  | { tag: 'hr' }
  | { tag: 'blockquote'; kids: Block[] }
  | { tag: 'ul' | 'ol'; start: number; items: Block[][] }
  | { tag: 'table'; rows: Cell[][] };

const isLine = (b: Block): b is Line => 'runs' in b;

// ---- Reading HTML into a tree

interface El {
  tag: string;
  attrs: Record<string, string>;
  /** The marks its words get, and the ones they lose again, as normal words inside bold ones do. */
  marks: number;
  off: number;
  kids: Array<El | string>;
}
interface Open {
  tag: string;
  el: El;
  hidden: boolean;
  /** Letters of no size. What's inside can have a size of its own again. */
  tiny: boolean;
}
/** An email's HTML as a tree, with what its plain version may say about it in words of its own. */
interface Tree {
  root: El;
  /** Whether more was open at once than this follows, so something hidden could have been missed. */
  deep: boolean;
  /** Where its links go and its pictures come from, and what its pictures are called. */
  links: Set<string>;
  /** The ones of those that only a picture has, which has no words here. */
  bare: Set<string>;
  pictures: Set<string>;
  lists: Set<string>;
}

/** The longest HTML this reads, and how deep it follows elements inside each other. */
const HTML_MAX = 500_000;
const DEPTH_MAX = 60;
const OPEN_MAX = 200;

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
/** What's in these is never words of the message, up to their own end mark, which is what each pattern finds. */
const RAW = new Map(['script', 'style', 'title', 'textarea', 'xmp', 'iframe', 'noembed', 'noframes'].map((tag) => [tag, new RegExp(`</${tag}[\\s/>]`, 'gi')]));
const DROPPED = new Set(['svg', 'math', 'template', 'object', 'select', 'noscript', 'audio', 'video', 'canvas', 'map', 'datalist', 'dialog']);
const LINES = new Set(['p', 'pre', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
const BLOCKS = new Set([
  ...LINES, 'div', 'ul', 'ol', 'li', 'blockquote', 'table', 'tr', 'td', 'th', 'hr', 'address', 'article', 'aside', 'body', 'caption', 'center', 'dd', 'dl', 'dt', 'fieldset', 'figure', 'figcaption', 'footer', 'form', 'header', 'main', 'nav', 'section',
]);
const MARK_OF: Record<string, number> = { b: 1, strong: 1, i: 2, em: 2, u: 4, ins: 4, s: 8, strike: 8, del: 8, big: 16, code: 32, tt: 32, sub: 64, sup: 128 };

/** A style without its comments, and with letters that are written as numbers as themselves. */
function plainStyle(style: string): string {
  let out = style;
  if (out.includes('/*')) {
    const [first, ...rest] = out.split('/*');
    // A comment that doesn't end takes the rest with it.
    out = first + rest.map((part) => part.slice(part.includes('*/') ? part.indexOf('*/') + 2 : part.length)).join('');
  }
  if (out.includes('\\')) out = out.replace(/\\(?:([\da-f]{1,6})\s?|([^\n]))/gi, (_, hex?: string, letter?: string) => letter ?? decoded(`&#x${hex};`));
  return out.toLowerCase();
}

const DISPLAY = /^(?:none|contents|(?:inline-)?(?:block|flex|grid|table)|inline|list-item|flow-root|run-in|table-[a-z-]+|initial|inherit|unset|revert)$/;

/** What an element's own style does to its words: marks they get and lose, and a size of nothing. Null when it hides them. */
function styled(tag: string, attrs: Record<string, string>): { on: number; off: number; tiny?: boolean } | null {
  if (attrs.hidden !== undefined) return null;
  let on = Object.hasOwn(MARK_OF, tag) ? MARK_OF[tag] : 0;
  let off = 0;
  let tiny: boolean | undefined;
  const size = tag === 'font' ? (attrs.size ?? '') : '';
  if (/^(?:[4-7]|\+[1-4])$/.test(size)) on |= BIG;
  if (/^[1-3]$/.test(size)) off |= BIG;
  if (!attrs.style) return { on, off };
  // Later rules for the same thing win, and after those the ones marked important. One that says nothing a
  // browser knows changes nothing.
  const hides: Record<string, boolean> = {};
  let flat = false;
  let clipped = false;
  const nothing = (say: string) => /^[\d.]+(?:[a-z]+|%)?$/.test(say) && Number.parseFloat(say) === 0;
  let rules = plainStyle(attrs.style).split(';');
  const first = (rule: string) => /!\s*important\s*$/.test(rule);
  if (attrs.style.includes('!')) rules = [...rules.filter((rule) => !first(rule)), ...rules.filter(first)];
  const set = (what: string, say: string): void => {
    switch (what) {
      case 'display':
        if (DISPLAY.test(say)) hides[what] = say === 'none';
        break;
      case 'visibility':
        if (/^(?:visible|hidden|collapse|initial|inherit|unset|revert)$/.test(say)) hides[what] = say === 'hidden' || say === 'collapse';
        break;
      case 'opacity':
        if (/^[-+]?[\d.]+%?$/.test(say)) hides[what] = !(Number.parseFloat(say) > 0);
        break;
      case 'mso-hide':
        if (/^(?:all|none|screen)$/.test(say)) hides[what] = say === 'all';
        break;
      case 'height':
      case 'max-height':
        flat ||= nothing(say);
        break;
      case 'overflow':
      case 'overflow-y':
        // Once is enough here: nobody writes this on a box without height to show what's in it.
        clipped ||= /\b(?:hidden|clip)\b/.test(say);
        break;
      case 'font':
        // All of it in one: "bold 14px/1.5 Arial".
        if (!say.includes(' ')) break;
        set('font-weight', /\bbold|\b[6-9]00\s/.test(say) ? 'bold' : 'normal');
        set('font-style', /\b(?:italic|oblique)\b/.test(say) ? 'italic' : 'normal');
        set('font-size', /(?:^|\s)(0|[\d.]+(?:[a-z]+|%))(?=[\s/])/.exec(say)?.[1] ?? '');
        break;
      case 'font-weight':
        if (!/^(?:normal|lighter|bold|bolder|[1-9]\d\d|initial|inherit|unset|revert)$/.test(say)) break;
        // Google Docs wraps everything it copies in <b style="font-weight:normal">.
        on = /^(?:bold|bolder|[6-9]\d\d)$/.test(say) ? on | BOLD : on & ~BOLD;
        if (/^(?:normal|lighter|[1-5]\d\d)$/.test(say)) off |= BOLD;
        break;
      case 'font-style':
        if (!/^(?:normal|italic|oblique.*|initial|inherit|unset|revert)$/.test(say)) break;
        on = /^(?:italic|oblique)/.test(say) ? on | ITALIC : on & ~ITALIC;
        if (say === 'normal') off |= ITALIC;
        break;
      case 'text-decoration':
      case 'text-decoration-line':
        if (say.includes('underline')) on |= UNDERLINE;
        if (say.includes('line-through')) on |= 8;
        break;
      case 'font-size': {
        if (!/^(?:0|[\d.]+(?:px|pt|pc|in|cm|mm|q|r?em|ex|ch|v[wh]|vmin|vmax|%)|(?:x+-)?(?:small|large)|medium|smaller|larger|initial|inherit|unset|revert)$/.test(say)) break;
        const [, n, unit] = /^([\d.]+)(px|pt|r?em|%)$/.exec(say) ?? [];
        const px = Number(n ?? 0) * ({ px: 1, pt: 4 / 3, em: 16, rem: 16, '%': 0.16 }[unit] ?? 0);
        const big = px >= 18 || /^(?:x+-)?large(?:r)?$/.test(say);
        // A size of its own ends the one around it. "em" and "%" are a part of that one, and a part of nothing is nothing.
        const own = (px > 0 && unit !== 'em' && unit !== '%') || /^(?:x+-)?(?:small|large)$|^medium$/.test(say);
        on = big ? on | BIG : own ? on & ~BIG : on;
        if (own && !big) off |= BIG;
        tiny = nothing(say) ? true : own ? false : undefined;
      }
    }
  };
  for (const rule of rules) {
    const colon = rule.indexOf(':');
    if (colon > 0) set(rule.slice(0, colon).trim(), rule.slice(colon + 1).replace(/!\s*important\s*$/, '').trim());
  }
  return (flat && clipped) || Object.values(hides).some(Boolean) ? null : { on, off, tiny };
}

const USED = new Set(['style', 'href', 'src', 'alt', 'size', 'start', 'colspan', 'rowspan', 'role', 'dir', 'class', 'hidden', 'data-emoji']);
const NAME = /<(\/?)([a-z][^\s/>]*)|<[!?/]/iy;
const ATTR = /[\s/]*([^\s=>/"'][^\s=>/]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]*)))?/y;

/** Without the marks that turn the direction of letters around, which could make an address read as another one. */
const straight = (text: string): string => text.replace(/[\u202a-\u202e\u2066-\u2069]/g, '');

/** Reads HTML from start to end, once. It never fails: what it can't make sense of is left out. */
function parse(html: string): Tree {
  const root: El = { tag: 'body', attrs: {}, marks: 0, off: 0, kids: [] };
  const tree: Tree = { root, deep: false, links: new Set(), bare: new Set(), pictures: new Set(), lists: new Set() };
  const open: Open[] = [{ tag: 'body', el: root, hidden: false, tiny: false }];
  const top = () => open[open.length - 1];
  const text = (from: number, to: number) => {
    const { el, hidden, tiny } = top();
    if (from >= to || hidden || tiny) return;
    el.kids.push(straight(decoded(html.slice(from, to))));
  };
  /** Closes the nearest of `tags`, and all that's open inside it, unless one of `stop` is in between. */
  const close = (tags: string[], stop: (tag: string) => boolean) => {
    for (let i = open.length - 1; i > 0; i--) {
      if (tags.includes(open[i].tag)) return void (open.length = i);
      if (stop(open[i].tag)) return;
    }
  };
  let depth = 0;
  let at = 0;
  while (at < html.length) {
    const lt = html.indexOf('<', at);
    if (lt < 0) break;
    text(at, lt);
    at = lt;
    if (html.startsWith('<!--', at)) {
      const end = html.indexOf('-->', at + 4);
      if (end < 0) return tree;
      at = end + 3;
      continue;
    }
    NAME.lastIndex = at;
    const m = NAME.exec(html);
    if (!m) {
      text(at, at + 1);
      at++;
      continue;
    }
    if (m[2] === undefined) {
      const end = html.indexOf('>', at);
      if (end < 0) return tree;
      at = end + 1;
      continue;
    }
    const tag = m[2].toLowerCase();
    const attrs: Record<string, string> = {};
    at = NAME.lastIndex;
    for (ATTR.lastIndex = at; ; at = ATTR.lastIndex) {
      const a = ATTR.exec(html);
      if (!a) break;
      const key = a[1].toLowerCase();
      if (USED.has(key) && attrs[key] === undefined) attrs[key] = decoded(a[2] ?? a[3] ?? a[4] ?? '');
    }
    const end = html.indexOf('>', at);
    if (end < 0) return tree;
    at = end + 1;

    if (m[1]) {
      const inCell = (t: string) => t === 'td' || t === 'th';
      // A stray end mark inside a cell doesn't end what the table is in, and one for bold doesn't end a paragraph.
      close([tag], tag === 'table' || tag === 'tr' ? (t) => t === 'table' : BLOCKS.has(tag) ? inCell : (t) => BLOCKS.has(t));
      continue;
    }
    if (tag === 'plaintext') return tree;
    const done = RAW.get(tag);
    if (done) {
      done.lastIndex = at;
      const last = done.exec(html);
      const gt = last ? html.indexOf('>', last.index) : -1;
      if (gt < 0) return tree;
      at = gt + 1;
      continue;
    }
    if (BLOCKS.has(tag)) close(['p'], (t) => BLOCKS.has(t));
    if (tag === 'li') close(['li'], (t) => t === 'ul' || t === 'ol' || t === 'td' || t === 'th');
    if (tag === 'tr') close(['tr'], (t) => t === 'table');
    if (tag === 'td' || tag === 'th') close(['td', 'th'], (t) => t === 'table' || t === 'tr');
    if (tag === 'a') close(['a'], (t) => BLOCKS.has(t));
    const { el: parent, hidden, tiny } = top();
    const look = styled(tag, attrs);
    if (tag === 'img' && !hidden && look && !look.tiny) {
      const emoji = attrs['data-emoji']?.slice(0, 20) ?? '';
      if (/[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3]/u.test(emoji) && !/[a-z]/i.test(emoji) && !(look.tiny ?? tiny)) parent.kids.push(straight(emoji));
      if (attrs.src) tree.bare.add(place(attrs.src));
      if (attrs.alt) tree.pictures.add(plainly(attrs.alt));
      const link = open.findLast((o) => o.tag === 'a')?.el.attrs.href;
      if (link) tree.bare.add(place(link));
    }
    if (VOID.has(tag)) {
      if ((tag === 'br' || tag === 'hr') && !hidden && !tiny) parent.kids.push({ tag, attrs: {}, marks: 0, off: 0, kids: [] });
      continue;
    }
    if (open.length >= OPEN_MAX) {
      tree.deep = true;
      return tree;
    }
    const gone = hidden || !look || DROPPED.has(tag);
    depth = open.length;
    // Something that changes nothing, or that is too deep to follow, has its words in what it's in.
    const plain = !BLOCKS.has(tag) && tag !== 'a' && !look?.on && !look?.off;
    const el: El = gone || plain || depth > DEPTH_MAX ? parent : { tag, attrs, marks: look.on, off: look.off, kids: [] };
    if (el !== parent) parent.kids.push(el);
    if (tag === 'a' && attrs.href && !gone) tree.links.add(place(attrs.href));
    if ((tag === 'ol' || tag === 'ul') && !gone) tree.lists.add(tag);
    open.push({ tag, el, hidden: gone, tiny: look?.tiny ?? tiny });
  }
  text(at, html.length);
  return tree;
}

// ---- From the tree to lines, lists and tables

/** The web address a link goes to, or undefined when it's none that may be followed from here. */
export function safeHref(href: string | undefined): string | undefined {
  const raw = (href ?? '').trim().replace(/[\t\r\n]+/g, '');
  if (!/^(?:https?:\/\/|mailto:|tel:)/i.test(raw) || raw.length > 4000) return undefined;
  try {
    const url = new URL(raw);
    // Google's mail tools put their own address in front of a link. People should get the link.
    if (/^www\.google\.com$/.test(url.hostname) && url.pathname === '/url') {
      const to = url.searchParams.get('q') ?? url.searchParams.get('url') ?? '';
      if (/^https?:\/\//i.test(to)) return new URL(to).href;
    }
    return url.href;
  } catch {
    return undefined;
  }
}

/** An address the way both versions of an email can be compared by, whatever stands after it in a sentence. */
const place = (href: string): string => {
  const raw = href.slice(0, 4000).replace(/\s+/g, '');
  return (safeHref(raw) ?? raw).replace(/[/.,;:!?)'"\]]+$/, '');
};
/** The words of a picture's name, with one space between them. */
const plainly = (text: string): string => text.slice(0, 1000).replace(/\s+/g, ' ').trim();

const count = (text: string | undefined, max: number): number => Math.min(max, Math.max(1, /^\d{1,4}$/.test(text ?? '') ? Number(text) : 1));
const wordy = (b: Block): boolean => (isLine(b) ? b.runs.some((r) => /\S/.test(r.text)) : b.tag === 'hr' || (b.tag === 'table' ? b.rows.some((r) => r.some((c) => c.kids.some(wordy))) : b.tag === 'blockquote' ? b.kids.some(wordy) : b.items.some((i) => i.some(wordy))));

/** Whether an element's own style leaves no space under it, as Outlook's paragraphs do. */
function tight({ attrs }: El): boolean {
  if (/\bmso/i.test(attrs.class ?? '') && !/margin(?:-bottom)?\s*:/i.test(attrs.style ?? '')) return true;
  const sides = /(?:^|;)\s*margin\s*:\s*([^;]+)/i.exec(attrs.style ?? '')?.[1].trim().split(/\s+/);
  const under = /(?:^|;)\s*margin-bottom\s*:\s*([^;]+)/i.exec(attrs.style ?? '')?.[1].trim() ?? (sides && (sides[2] ?? sides[0]));
  return under !== undefined && /^0/.test(under) && Number.parseFloat(under) === 0;
}

/** Tables that only place things on the page, which most newsletters are made of, become lines. */
function forLayout(table: El, rows: El[][]): boolean {
  if (/^(?:presentation|none)$/i.test(table.attrs.role ?? '') || rows.every((r) => r.length < 2)) return true;
  const holdsTable = (el: El): boolean => el.kids.some((k) => typeof k !== 'string' && (k.tag === 'table' || holdsTable(k)));
  return holdsTable(table);
}

/** Everything of one kind inside an element, without going into tables inside it. */
function within(el: El, tags: string[]): El[] {
  return el.kids.flatMap((k) => (typeof k === 'string' ? [] : tags.includes(k.tag) ? [k] : k.tag === 'table' ? [] : within(k, tags)));
}

interface Style {
  marks: number;
  href?: string;
  pre?: boolean;
}

const marksIn = (s: Style, { marks, off }: El): number => (s.marks & ~off) | marks;

function blocksOf(el: El, style: Style, as: LineTag = 'div', rtl = false): Block[] {
  const out: Block[] = [];
  let line: Line | null = null;
  const end = () => {
    if (!line) return;
    if (as !== 'pre') tidyRuns(line);
    // A line with no words is a blank line only if someone put a break in it.
    if (line.runs.length) out.push(line);
    line = null;
  };
  const say = (text: string, s: Style) => {
    if (!text) return;
    line ??= { tag: as, rtl, runs: [] };
    const marks = as[0] === 'h' ? s.marks & ~(BOLD | BIG) : s.href ? s.marks & ~UNDERLINE : s.marks;
    const last = line.runs[line.runs.length - 1];
    if (last && last.marks === marks && last.href === s.href) last.text += text;
    else line.runs.push({ text, marks, ...(s.href ? { href: s.href } : {}) });
  };
  const walk = (kids: El['kids'], s: Style) => {
    for (const k of kids) {
      if (typeof k === 'string') say(s.pre ? k.replace(/\r\n?/g, '\n') : k.replace(/[ \t\r\n\f]+/g, ' '), s);
      else if (k.tag === 'br') say('\n', s);
      else if (!BLOCKS.has(k.tag)) walk(k.kids, { ...s, marks: marksIn(s, k), ...(k.tag === 'a' ? { href: safeHref(k.attrs.href) } : {}) });
      else {
        end();
        for (const b of blockOf(k, { ...s, marks: marksIn(s, k) }, as, rtl || /^rtl$/i.test(k.attrs.dir ?? ''))) out.push(b);
      }
    }
  };
  walk(el.kids, style);
  end();
  return out;
}

function blockOf(el: El, s: Style, as: LineTag, rtl: boolean): Block[] {
  switch (el.tag) {
    case 'hr':
      return [{ tag: 'hr' }];
    case 'blockquote': {
      const kids = blocksOf(el, s, 'div', rtl);
      return kids.some(wordy) ? [{ tag: 'blockquote', kids: trimmed(kids) }] : [];
    }
    case 'ul':
    case 'ol': {
      const items: Block[][] = [];
      for (const k of el.kids) {
        if (typeof k === 'string' && !k.trim()) continue;
        const kids = typeof k !== 'string' && k.tag === 'li' ? blocksOf(k, { ...s, marks: marksIn(s, k) }, 'div', rtl) : blocksOf({ ...el, kids: [k] }, s, 'div', rtl);
        // Some mail apps put a list straight into another one. It belongs to the point above it.
        const inner = typeof k !== 'string' && (k.tag === 'ul' || k.tag === 'ol');
        if (inner && items.length) for (const kid of kids) items[items.length - 1].push(kid);
        else if (kids.some(wordy)) items.push(trimmed(kids));
      }
      return items.length ? [{ tag: el.tag, start: /^\d{1,6}$/.test(el.attrs.start ?? '') ? Number(el.attrs.start) : 1, items }] : [];
    }
    case 'table': {
      const rows = within(el, ['tr']).map((tr) => within(tr, ['td', 'th']));
      const strays = within(el, ['caption']).flatMap((c) => blocksOf(c, s, 'div', rtl));
      if (!rows.some((r) => r.length)) return blocksOf({ ...el, tag: 'div' }, s, 'div', rtl);
      const cell = (c: El) => blocksOf(c, { ...s, marks: marksIn(s, c) }, 'div', rtl);
      if (forLayout(el, rows)) return [...strays, ...rows.flatMap((r) => r.flatMap(cell))];
      const made = rows.map((r) => r.map((c): Cell => ({ head: c.tag === 'th', cols: count(c.attrs.colspan, 50), rows: count(c.attrs.rowspan, 200), kids: trimmed(cell(c)) })));
      return [...strays, { tag: 'table', rows: made.filter((r) => r.length) }];
    }
    default:
      return blocksOf(el, el.tag === 'pre' ? { ...s, pre: true } : s, LINES.has(el.tag) ? (el.tag === 'p' && tight(el) ? 'div' : (el.tag as LineTag)) : as, rtl);
  }
}

/** Takes out the spaces a browser wouldn't show, and the break that ends a line that has words. */
function tidyRuns(line: Line): void {
  let open = true;
  for (const r of line.runs) {
    r.text = r.text.replace(/ ?\n ?/g, '\n').replace(/ {2,}/g, ' ');
    if (open) r.text = r.text.replace(/^ /, '');
    if (r.text) open = /[ \n]$/.test(r.text);
  }
  line.runs = line.runs.filter((r) => r.text);
  for (let i = line.runs.length - 1; i >= 0; i--) {
    const r = line.runs[i];
    r.text = r.text.replace(/ $/, '');
    if (r.text) break;
  }
  line.runs = line.runs.filter((r) => r.text);
  const all = line.runs.map((r) => r.text).join('');
  const last = line.runs[line.runs.length - 1];
  // One break at the end shows as nothing, and two show as a blank line.
  if (/\S/.test(all)) last.text = /[^\n]\n$/.test(all) ? last.text.slice(0, -1) : last.text;
  else if (line.runs.some((r) => /[\n\u00a0]/.test(r.text))) line.runs = [{ text: '\n'.repeat(Math.min(2, line.runs.reduce((n, r) => n + (r.text.match(/\n/g)?.length ?? 0), 0) || 1)), marks: 0 }];
  else line.runs = [];
  line.runs = line.runs.filter((r) => r.text);
}

/** Without blank lines at the start and the end, and with no more than two together. */
function trimmed(blocks: Block[]): Block[] {
  const out: Block[] = [];
  let blank = 0;
  for (const b of blocks) {
    blank = wordy(b) ? 0 : blank + 1;
    if (blank ? out.length > 0 && blank < 3 : true) out.push(b);
  }
  while (out.length && !wordy(out[out.length - 1])) out.pop();
  return out;
}

/** Every line, in order, wherever it is. */
function linesOf(blocks: Block[]): Line[] {
  return blocks.flatMap((b) => (isLine(b) ? [b] : b.tag === 'hr' ? [] : b.tag === 'table' ? b.rows.flatMap((r) => r.flatMap((c) => linesOf(c.kids))) : b.tag === 'blockquote' ? linesOf(b.kids) : b.items.flatMap(linesOf)));
}

function blocksIn({ root }: Tree): Block[] {
  const blocks = trimmed(blocksOf(root, { marks: 0 }));
  const runs = linesOf(blocks).flatMap((l) => l.runs);
  const letters = (list: Run[]) => list.reduce((n, r) => n + r.text.length, 0);
  // When most of it is big, that's just how someone likes their letters.
  if (letters(runs.filter((r) => r.marks & BIG)) * 2 > letters(runs)) for (const r of runs) r.marks &= ~BIG;
  return blocks;
}
const read = (html: string): Block[] => blocksIn(parse(html));

// ---- Matching the words

/**
 * The words of a text and where they are, with the signs that change what they say: money, percent, a minus,
 * a decimal point, a question. Other signs and spaces don't count, since a mail app writes some of its own in
 * the plain version, such as stars around bold words and a dash with a space at the start of a line.
 */
function wordsIn(text: string, from = 0): Array<{ word: string; at: number; end: number }> {
  const what = /[\p{L}\p{M}\p{N}]+|\p{Extended_Pictographic}|[\p{Sc}%‰±×÷≤≥≠°§&?]|\.(?=\d)|[(#](?=[ \t\u00a0]*[-+−–]?(?:\p{Sc}|\.?\d))|(?<=[^\s>][ \t\u00a0]{0,20})[-+−–<>=≈~](?=[ \t\u00a0]*(?:\p{Sc}|\.?\d))|(?<![^\s*_])[-+−–](?=\p{Sc}|\.?\d)/gu;
  what.lastIndex = from;
  const out = [];
  for (let m = what.exec(text); m; m = what.exec(text)) out.push({ word: /^[−–]$/.test(m[0]) ? '-' : m[0].normalize('NFC'), at: m.index, end: what.lastIndex });
  return out;
}

/** What a mail app may write in its plain version and not in the other one: where links go, names of pictures, the numbers of a list. */
const EXTRA = /https?:\/\/[^\s<>[\]]+|<\s*(?:(?:https?|mailto|tel|cid|file):[^<>]{1,2000}|[^\s<>@]{1,100}@[^\s<>@]{1,200})>|\[([^[\]]{1,300})\]|^[ \t>]*(?:(\d{1,3}|[a-z]|[ivx]{2,5})[.)]|[o§])[ \t]/gimu;

/** Where those are in `text`, as long as the other version has the link (one of `links`), the picture or the list they're about. */
function extrasIn(text: string, tree: Tree, links: Set<string>): Array<[from: number, to: number]> {
  const out: Array<[number, number]> = [];
  EXTRA.lastIndex = 0;
  for (let m = EXTRA.exec(text); m; m = EXTRA.exec(text)) {
    const [all, name, number] = m;
    // Mail apps write a picture's own link and source in brackets. One without them is something someone wrote.
    const link = (at: string) => links.has(place(at)) || (/^[<[]/.test(all) && tree.bare.has(place(at)));
    const known =
      name !== undefined ? link(name) || tree.pictures.has(plainly(name.replace(/^\s*image:/i, '')))
      : all[0] === '<' && !/^<\s*[a-z]+:/i.test(all) ? link(`mailto:${all.slice(1, -1)}`)
      : /^<|^http/i.test(all) ? link(all.replace(/^<|>$/g, ''))
      : tree.lists.has(number === undefined ? 'ul' : 'ol');
    if (known) out.push([m.index, EXTRA.lastIndex]);
    // Someone's own brackets are part of what they say, and there can be an address in them.
    else if (name !== undefined) EXTRA.lastIndex = m.index + 1;
  }
  return out;
}

const WORDS_MAX = 30_000;
const EXTRA_MAX = 500;

/**
 * Where in `flat` the words of `text` end, when `flat` starts with exactly those words. Null when it doesn't,
 * so nothing is ever taken for someone's words that isn't also in the plain version of their email.
 */
function endOf(flat: string, from: number, text: string, tree: Tree, links = tree.links): number | null {
  const has = wordsIn(flat, from);
  const wants = wordsIn(text);
  if (!has.length || !wants.length || has.length > WORDS_MAX || wants.length > WORDS_MAX) return null;
  const extra = wants.map(() => false);
  let w = 0;
  for (const [first, last] of extrasIn(text, tree, links)) {
    while (w < wants.length && wants[w].at < first) w++;
    for (; w < wants.length && wants[w].at < last; w++) extra[w] = true;
  }
  // From here on nothing in `text` has to be there.
  let tail = wants.length;
  while (tail > 0 && extra[tail - 1]) tail--;
  // The places in `text` that the words so far could have led to, in order. More than one only around an extra.
  let places = [0];
  let end: number | null = null;
  for (const h of has) {
    const next: number[] = [];
    let seen = -1;
    for (const p of places) {
      // What can follow a place inside the same extra has been looked at already.
      if (p <= seen) continue;
      for (let i = p; i < wants.length; i++) {
        if (i - p > EXTRA_MAX) return null;
        seen = i;
        if (wants[i].word === h.word) next.push(i + 1);
        if (!extra[i]) break;
      }
    }
    if (!next.length) break;
    places = next;
    if (places[places.length - 1] >= tail) end = h.end;
  }
  return end;
}

/** Where the links go that have words between two places in the words of `blocks`. */
function linksIn(blocks: Block[], from: number, to: number): Set<string> {
  const out = new Set<string>();
  let at = 0;
  for (const line of linesOf(blocks)) {
    for (const r of line.runs) {
      const start = at;
      at += r.text.length;
      if (r.href && start < to && at > from && /\S/.test(r.text)) out.add(place(r.href));
    }
    at++;
  }
  return out;
}

/** Keeps what's between two places in the words of `blocks`, and drops the rest. */
function cut(blocks: Block[], from: number, to: number): Block[] {
  let at = 0;
  for (const line of linesOf(blocks)) {
    for (const r of line.runs) {
      const start = at;
      at += r.text.length;
      r.text = r.text.slice(Math.max(0, from - start), Math.max(0, to - start));
    }
    at++;
    line.runs = line.runs.filter((r) => r.text);
    if (line.tag !== 'pre') tidyRuns(line);
  }
  const keep = (list: Block[]): Block[] =>
    list.flatMap((b): Block[] => {
      if (isLine(b)) return b.runs.length ? [b] : [];
      if (b.tag === 'hr') return [b];
      if (b.tag === 'blockquote') return b.kids.some(wordy) ? [{ ...b, kids: trimmed(keep(b.kids)) }] : [];
      if (b.tag === 'table') return wordy(b) ? [{ ...b, rows: b.rows.filter((r) => r.some((c) => c.kids.some(wordy))) }] : [];
      const items = b.items.filter((i) => i.some(wordy)).map((i) => trimmed(keep(i)));
      return items.length ? [{ ...b, items }] : [];
    });
  const out = trimmed(keep(blocks));
  while (out.length && (out[out.length - 1] as { tag: string }).tag === 'hr') out.pop();
  return out;
}

/** Whether there's any formatting at all. An address that shows as itself is no more than words. */
const formatted = (blocks: Block[]): boolean =>
  blocks.some((b) => !isLine(b) || !['div', 'p'].includes(b.tag) || b.runs.some((r) => r.marks || (r.href && !showsItself(r))));
const bare = (url: string) => url.trim().replace(/^(?:https?:\/\/|mailto:|tel:)/i, '').replace(/\/$/, '').toLowerCase();
const showsItself = (r: Run): boolean => bare(r.text) === bare(r.href ?? '');

// ---- Writing it out

type Look = 'kept' | 'email' | 'page';

const EMAIL: Record<string, string> = {
  h1: 'margin:24px 0 8px;font-size:26px;line-height:1.25', h2: 'margin:24px 0 8px;font-size:22px;line-height:1.3', h3: 'margin:20px 0 6px;font-size:18px;line-height:1.35',
  h4: 'margin:16px 0 4px;font-size:16px', h5: 'margin:16px 0 4px;font-size:16px', h6: 'margin:16px 0 4px;font-size:16px',
  p: 'margin:0 0 16px', blockquote: 'margin:12px 0;padding:0 0 0 12px;border-left:2px solid #999', table: 'border-collapse:collapse;margin:12px 0',
  td: 'border:1px solid #bbb;padding:6px 10px;text-align:left;vertical-align:top', big: 'font-size:1.25em', hr: 'border:0;border-top:1px solid #999;margin:20px 0', pre: 'font-family:monospace;white-space:pre-wrap',
};

interface Writer {
  look: Look;
  /** Off for mail that may not be from who it says: its links show where they go, and don't open. */
  links: boolean;
  /** What each heading of the email is on the page, under the page's own. */
  headings: Map<string, string>;
}

const at = (w: Writer, tag: string): string => (w.look === 'email' && EMAIL[tag] ? ` style="${EMAIL[tag]}"` : '');

/** Where a link goes, for a page: the words of a link are its writer's, and could name another site. */
function goesTo(href: string, text: string): string {
  const url = new URL(href);
  const site = (host: string) => host.toLowerCase().replace(/^www\./, '');
  if (url.protocol === 'mailto:' || url.protocol === 'tel:') {
    let first = url.pathname;
    try {
      first = decodeURIComponent(first);
    } catch {
      // It isn't written right, so it shows as it came.
    }
    // A link can fill in more people to write to, and not all of them where someone would look.
    const more = [...new URLSearchParams(url.search.replace(/\+/g, '%2B'))].filter(([name]) => /^(?:to|cc|bcc)$/i.test(name)).map(([, to]) => to);
    const all = [first, ...more].flatMap((to) => to.split(',')).map((to) => to.trim()).filter(Boolean);
    const words = text.toLowerCase().split(/[\s<>()[\],;:]+/);
    return all.every((to) => words.includes(to.toLowerCase())) ? '' : ` (${straight(all.join(', '))})`;
  }
  const named = text.split(/[^\p{L}\p{N}.-]+/u).filter((w) => /[^.]\.[\p{L}\d-]{2,}$/u.test(w));
  return named.length && named.every((w) => site(w) === site(url.hostname)) ? '' : ` (${url.hostname})`;
}

function runHtml(r: Run, w: Writer): string {
  const words = e(r.text).replace(/\n/g, '<br>');
  const on = MARKS.filter(([, bit]) => r.marks & bit).map(([tag]) => tag);
  const span = w.look === 'kept' ? null : `<span${w.look === 'page' ? ' class="big"' : at(w, 'big')}>`;
  const open = on.map((tag) => (tag === 'big' && span ? span : `<${tag}>`)).join('');
  const shut = [...on].reverse().map((tag) => (tag === 'big' && span ? '</span>' : `</${tag}>`)).join('');
  return `${open}${words}${shut}`;
}

/** The same pieces, with links on the web addresses in them. One can be in a few pieces, such as half of it in bold. */
function withLinks(runs: Run[]): Run[] {
  const found = [...runs.map((r) => r.text).join('').matchAll(WEB)].map((m) => ({ href: m[0], from: m.index, to: m.index + m[0].length }));
  if (!found.length) return runs;
  let at = 0;
  const placed = runs.map((r) => ({ ...r, from: at, to: (at += r.text.length) }));
  let next = 0;
  // An address that runs into a link of the writer's own is left as words, since half of it would go elsewhere.
  const free = found.filter((f) => {
    while (placed[next].to <= f.from) next++;
    for (let i = next; i < placed.length && placed[i].from < f.to; i++) if (placed[i].href) return false;
    return true;
  });
  next = 0;
  return placed.flatMap(({ from, to, ...r }) => {
    if (r.href) return [r];
    const out: Run[] = [];
    const add = (until: number, href?: string) => {
      if (until > from) out.push({ text: r.text.slice(r.text.length - (to - from), r.text.length - (to - until)), marks: r.marks, ...(href ? { href } : {}) });
      from = Math.max(from, until);
    };
    while (next < free.length && free[next].to <= from) next++;
    for (let i = next; i < free.length && free[i].from < to; i++) {
      add(free[i].from);
      add(Math.min(to, free[i].to), free[i].href);
    }
    add(to);
    return out;
  });
}

function lineHtml(line: Line, w: Writer): string {
  const runs = w.look === 'email' ? withLinks(line.runs) : line.runs;
  let out = '';
  for (let i = 0; i < runs.length; ) {
    // A link can have a few pieces, such as one word of it in bold.
    const { href } = runs[i];
    const from = i;
    while (i < runs.length && runs[i].href === href) i++;
    const piece = runs.slice(from, i);
    const inner = piece.map((r) => runHtml(r, w)).join('');
    const text = piece.map((r) => r.text).join('');
    if (!href || !text.trim()) out += inner;
    else if (w.look !== 'page') out += `<a href="${e(href)}">${inner}</a>`;
    else out += (w.links ? `<a href="${e(href)}" rel="nofollow noopener noreferrer">${inner}</a>` : inner) + e(goesTo(href, text));
  }
  return out;
}

/** What's in a point of a list or a cell of a table. Its first line needs no element of its own. */
const inside = (kids: Block[], w: Writer): string => {
  const [first, ...rest] = kids;
  return first && isLine(first) && first.tag === 'div' && !first.rtl ? [lineHtml(first, w), ...(rest.length ? [write(rest, w)] : [])].join('\n') : write(kids, w);
};

function write(blocks: Block[], w: Writer): string {
  return blocks.map((b): string => {
    if (isLine(b)) {
      const tag = w.headings.get(b.tag) ?? b.tag;
      return `<${tag}${b.rtl ? ' dir="rtl"' : ''}${at(w, b.tag)}>${lineHtml(b, w)}</${tag}>`;
    }
    switch (b.tag) {
      case 'hr':
        return `<hr${at(w, 'hr')}>`;
      case 'blockquote':
        return `<blockquote${at(w, 'blockquote')}>${write(b.kids, w)}</blockquote>`;
      case 'table': {
        const cell = (c: Cell) => `<${c.head ? 'th' : 'td'}${c.cols > 1 ? ` colspan="${c.cols}"` : ''}${c.rows > 1 ? ` rowspan="${c.rows}"` : ''}${at(w, 'td')}>${inside(c.kids, w)}</${c.head ? 'th' : 'td'}>`;
        const table = `<table${at(w, 'table')}>${b.rows.map((r) => `<tr>${r.map(cell).join('')}</tr>`).join('')}</table>`;
        return w.look === 'page' ? `<div class="table-wrap" role="region" aria-label="Table" tabindex="0">${table}</div>` : table;
      }
      default:
        return `<${b.tag}${b.tag === 'ol' && b.start !== 1 ? ` start="${b.start}"` : ''}>${b.items.map((i) => `<li>${inside(i, w)}</li>`).join('')}</${b.tag}>`;
    }
  }).join('\n');
}

const writer = (look: Look, links = true, headings = new Map<string, string>()): Writer => ({ look, links, headings });

/** The most formatted text the database keeps for one email. */
const KEEP_MAX = 200_000;

/**
 * An email's formatting, cut down to what someone wrote in it themselves: `own`, their words from its plain
 * version. Null when it has none, and '' when it has some that can't be kept.
 *
 * For an email that goes out, the words have to match exactly, so what the mail app put under an answer, or
 * anything else its writer didn't see, stays behind. For one that came in, all of it is kept when they don't.
 */
export function formatOf(html: string | undefined, own: string, way: 'in' | 'out'): string | null {
  if (!html?.trim()) return null;
  if (html.length > HTML_MAX) return '';
  const tree = parse(html);
  if (tree.deep) return '';
  let blocks = blocksIn(tree);
  const some = formatted(blocks);
  const flat = linesOf(blocks).map((l) => l.runs.map((r) => r.text).join('')).join('\n');
  // The lines that say who it's for are for the site.
  const rest = way === 'out' ? addressed(flat) : null;
  const from = rest && (rest.to.length || rest.cc.length || rest.bad.length) ? flat.trimEnd().length - rest.text.length : 0;
  if (way === 'out' && !own.trim()) return null;
  let end = endOf(flat, from, own, tree);
  // A link further down, in what is left out, is no reason to leave out where someone's own words point to.
  if (end !== null) {
    const kept = linksIn(blocks, from, end);
    if (kept.size < tree.links.size) end = endOf(flat, from, own, tree, kept);
  }
  if (end === null && way === 'out') return some ? '' : null;
  if (end !== null) {
    const line = flat.indexOf('\n', end);
    const after = wordsIn(flat.slice(end), 0)[0];
    // The signs after the last word are part of it, unless more words follow on the same line.
    const stop = !after ? flat.length : line >= 0 && line <= end + after.at ? line : end + /^[^\s]*/.exec(flat.slice(end, end + after.at))![0].length;
    blocks = cut(blocks, from, stop);
  }
  if (!formatted(blocks)) return null;
  const kept = write(blocks, writer('kept'));
  return kept.length > KEEP_MAX ? '' : kept;
}

/** Kept formatting as part of an email. */
export const emailHtml = (kept: string): string => write(read(kept), writer('email'));

/** Kept formatting on a page, under a heading of level 2. */
export function pageHtml(kept: string, links: boolean): string {
  const blocks = read(kept);
  const used = [...new Set(linesOf(blocks).map((l) => l.tag).filter((t) => /^h\d$/.test(t)))].sort();
  return write(blocks, writer('page', links, new Map(used.map((t, i) => [t, `h${Math.min(6, i + 3)}`]))));
}
