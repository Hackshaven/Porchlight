// The parts of a board room page that show a record's files and take more (board-files.ts). The page
// decides who may change it. No script runs: adding a file is part of the page's own form.

import type { Pack } from './types.ts';
import type { BoardContext } from './pages-board.ts';
import { FILES_BOX, type BoardFile } from './board-files.ts';
import { FILE_ACCEPT, FILE_LIMITS } from './files.ts';
import { escapeHtml as e } from './markdown.ts';
import { sizeText, stampText } from './pages-requests.ts';

export const FILE_STYLE = `
.filed{list-style:none;margin:0;padding:0;white-space:normal}
.filed li+li{margin-top:12px}
.facts .filed{margin-top:-9px}
.filed li>a{display:inline-flex;align-items:center;min-height:44px;font-weight:700;overflow-wrap:anywhere}
.filed small{display:block;color:var(--muted);overflow-wrap:anywhere}
.filed details{margin:0}
.filed form{margin:8px 0 16px}
.filed form .btn{min-height:44px;font-size:15px;padding:0 14px}
.docs>div+div{margin-top:18px}
`;

/** A record's files, each with a way to rename it or take it away for someone who may. `page` is the address of the record's own page. */
export function fileList(pack: Pack, files: BoardFile[], page: string, canAct: boolean): string {
  if (!files.length) return '';
  const line = (f: BoardFile) => {
    const href = `${e(page)}/f/${e(f.id)}`;
    const change = canAct
      ? `<details><summary>Rename or remove<span class="sr"> ${e(f.name)}</span></summary><form method="post" action="${href}" class="stack"><input type="hidden" name="form-action" value="rename"><div><label for="n-${e(f.id)}">Name</label><input id="n-${e(f.id)}" name="name" type="text" maxlength="80" required value="${e(f.name)}"></div><div><button class="btn outline" type="submit">Save the name</button></div></form><form method="post" action="${href}"><input type="hidden" name="form-action" value="remove"><p>Once it's removed, it can't be brought back.</p><button class="btn outline" type="submit">Remove this file</button></form></details>`
      : '';
    return `<li><a href="${href}"${f.kind === 'pdf' ? ' download' : ''}>${e(f.name)}</a><small>${f.kind === 'pdf' ? 'PDF' : 'Photo'}, ${sizeText(f.bytes)}, added ${e(stampText(pack, f.created_at))} by ${e(f.created_by)}</small>${change}</li>`;
  };
  return `<ul class="filed">${files.map(line).join('')}</ul>`;
}

/** The files as a line in a page's list of facts, or nothing without any. */
export function filesFact(pack: Pack, files: BoardFile[] | undefined, page: string, canAct: boolean): string {
  return files?.length ? `<dt>Files</dt><dd>${fileList(pack, files, page, canAct)}</dd>` : '';
}

/** What a form needs in its tag to bring files. */
export const formType = (ctx: BoardContext) => (ctx.uploads ? ' enctype="multipart/form-data"' : '');

export interface DocumentsBox {
  /** The links box's id. */
  id: string;
  /** What the links box is called where the site keeps no files. */
  label: string;
  value: string;
  /** How to write a link. */
  hint: string;
  limit: number;
  /** Who can open a file here, in place of EVERYONE. */
  who?: string;
}

export const OPENED_BY = 'Everyone who can open this page can open the files';
const EVERYONE = `${OPENED_BY}, so leave out pages about owners.`;

/** A record's documents: files to add, and links to what is kept somewhere else. Where the site keeps no files, the links alone. */
export function documentsBox(ctx: BoardContext, d: DocumentsBox): string {
  const links = (label: string, hint: string) => `<div><label for="${d.id}">${e(label)}<span class="hint">${e(hint)}</span></label><textarea id="${d.id}" name="links" maxlength="${d.limit}" style="min-height:110px">${e(d.value)}</textarea></div>`;
  if (!ctx.uploads && !ctx.filesOff) return links(d.label, d.hint);
  const off = ctx.uploads ? '' : ` disabled aria-describedby="${d.id}-off"`;
  const hint = `PDFs or photos, up to ${FILE_LIMITS.perSend} at a time, ${FILE_LIMITS.eachBytes / 1_000_000} MB each. This keeps a copy, so leave the original where it is. ${d.who ?? EVERYONE}`;
  return `<fieldset class="docs"><legend>Documents</legend><div><label for="${d.id}-files">Add files<span class="hint">${e(hint)}</span></label><input id="${d.id}-files" name="${FILES_BOX}" type="file" multiple accept="${FILE_ACCEPT}"${off}>${off ? `<p id="${d.id}-off" style="margin:6px 0 0"><strong>${e(ctx.filesOff!)}</strong></p>` : ''}</div>
${links(/link/i.test(d.label) ? d.label : 'Links', `For something kept somewhere else, such as a shared drive. ${d.hint}`)}</fieldset>`;
}
