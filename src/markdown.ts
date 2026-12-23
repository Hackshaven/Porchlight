// A small, safe Markdown renderer for pack content: headings, paragraphs, lists,
// pipe tables, bold, italic, inline code and links. All text is escaped first,
// so a pack can never inject HTML or scripts into the page.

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

export function inline(text: string): string {
  let s = escapeHtml(text);
  s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label: string, url: string) => {
    const safe = safeUrl(url.replace(/&amp;/g, '&'));
    return safe ? `<a href="${escapeHtml(safe)}">${label}</a>` : label;
  });
  return s;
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

/** Renders Markdown to HTML. Level-2 headings also split the document into sections. */
export function renderMarkdown(md: string): { html: string; sections: Section[] } {
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  const sections: Section[] = [];
  let current: { id: string; title: string; start: number; textStart: number } | null = null;
  const plain: string[] = [];
  let i = 0;

  const closeSection = () => {
    if (current) {
      sections.push({
        id: current.id,
        title: current.title,
        html: out.slice(current.start).join('\n'),
        text: plain.slice(current.textStart).join(' '),
      });
    }
  };

  while (i < lines.length) {
    const line = lines[i];
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      const title = heading[2].trim();
      const id = slugify(title);
      if (level === 2) {
        closeSection();
        current = { id, title, start: out.length, textStart: plain.length };
      }
      out.push(`<h${level} id="${id}">${inline(title)}</h${level}>`);
      plain.push(title);
      i++;
      continue;
    }
    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        const item = lines[i].replace(/^\s*[-*]\s+/, '');
        items.push(`<li>${inline(item)}</li>`);
        plain.push(item);
        i++;
      }
      out.push(`<ul>${items.join('')}</ul>`);
      continue;
    }
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        const item = lines[i].replace(/^\s*\d+\.\s+/, '');
        items.push(`<li>${inline(item)}</li>`);
        plain.push(item);
        i++;
      }
      out.push(`<ol>${items.join('')}</ol>`);
      continue;
    }
    if (/^\s*\|/.test(line)) {
      const rows: string[][] = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) {
        const cells = lines[i].trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
        if (!cells.every((c) => /^:?-{2,}:?$/.test(c))) rows.push(cells);
        i++;
      }
      if (rows.length) {
        const [head, ...body] = rows;
        const th = head.map((c) => `<th scope="col">${inline(c)}</th>`).join('');
        const trs = body.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('');
        out.push(`<div class="table-wrap"><table><thead><tr>${th}</tr></thead><tbody>${trs}</tbody></table></div>`);
        for (const r of rows) plain.push(r.join(' '));
      }
      continue;
    }
    if (line.trim() === '') {
      i++;
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() !== '' && !/^(#{1,4}\s|\s*[-*]\s|\s*\d+\.\s|\s*\|)/.test(lines[i])) {
      para.push(lines[i].trim());
      i++;
    }
    const text = para.join(' ');
    out.push(`<p>${inline(text)}</p>`);
    plain.push(text);
  }
  closeSection();
  return { html: out.join('\n'), sections };
}
