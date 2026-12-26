// Puts the AI helper's download together from three things: the guides every community shares
// (skill/ in this repo), what the community's pack already says (its name, contacts, chart, paint
// colors and forms), and the community's own notes (skill/ in its pack). The board's guide, which
// only an agent someone signed in can read, is made the same way from skill-board/ in both places.
// Runs only in scripts/.

import { FILE_LIMITS } from './files.ts';
import type { BoardGuide, Skill, SkillFile } from './skill.ts';
import type { Pack, Who } from './types.ts';

/** Notes for whatever the question. They go into SKILL.md. */
export const GENERAL_NOTES = 'general.md';
/** How much of them the helper on the site reads. */
const NOTES_LENGTH = 1500;

/** Filled in when someone downloads the helper, not when the pack is built. The part between the last two is for a site that takes people's own AI agents, which is a setting and not in the pack. */
const LATER = ['site', 'version', '#agents', '/agents'];

export type SkillPack = Pick<Pack, 'community' | 'maintenance' | 'paint' | 'forms' | 'library' | 'board'>;

const WHO: Record<Who, string> = { association: 'the association', owner: 'the owner', shared: 'shared', ask: 'ask' };
const list = (words: string[]) => (words.length < 3 ? words.join(' or ') : `${words.slice(0, -1).join(', ')} or ${words.at(-1)}`);
const sentence = (text: string) => (/[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`);

/** Who fixes each part of a home, as a list an AI can read a line of on its own. */
function fixes(pack: SkillPack): string {
  const types = pack.community.homeTypes;
  return (pack.maintenance?.parts ?? []).map((part) => {
    const rules = types.flatMap((t) => {
      const r = part.byHomeType[t.id];
      if (!r) return [];
      const more = [r.approval && `Changes: ${sentence(r.approval)}`, r.material && `Material: ${sentence(r.material)}`, r.source && `Source: ${sentence(r.source)}`];
      return [`- ${t.label}: ${WHO[r.who]}. ${[sentence(r.what), ...more.filter(Boolean)].join(' ')}`];
    });
    return `### ${part.label}${part.words?.length ? ` (also: ${part.words.join(', ')})` : ''}\n\n${rules.join('\n')}`;
  }).join('\n\n');
}

function paint(pack: SkillPack): string {
  const p = pack.paint;
  if (!p) return '';
  const code = new Map(p.colors.map((c) => [c.name, c.code]));
  const color = (name: string) => (code.has(name) ? `${name} (${code.get(name)})` : name);
  const types = new Map(pack.community.homeTypes.map((t) => [t.id, t.label]));
  return [
    `**Colors:** ${p.colors.map((c) => color(c.name)).join(', ')}.`,
    ...p.groups.map((g) => `**${g.label || g.id}**${g.addresses?.length ? ` (${g.addresses.join('; ')})` : ''}: ${Object.entries(g.parts).map(([part, name]) => `${part}: ${color(name)}`).join('; ')}.${g.note ? ` ${sentence(g.note)}` : ''}`),
    ...Object.entries(p.typeNotes ?? {}).map(([id, note]) => `**${types.get(id) ?? id}:** ${note}`),
  ].join('\n\n');
}

/** What each {{word}} in the guides stands for. An empty one leaves out the {{#word}} parts. */
function words(pack: SkillPack, name: string): Record<string, string> {
  const c = pack.community;
  const { manager, portal, emergency } = c.contacts;
  const reach = [manager?.email, manager?.phone].filter(Boolean).join(', ');
  const person = manager?.name || manager?.org || (reach && 'the manager');
  const own = pack.forms?.find((f) => f.becomes === 'request' && f.kind === 'architectural');
  const door = portal?.url ? `the ${(portal.name || 'owner portal').replace(/^the /i, '').replace(/^\w(?=[a-z])/, (l) => l.toLowerCase())} at ${portal.url}` : '';
  const contact = person && `${person}${manager?.name && manager.org ? ` (${manager.org})` : ''}${reach ? `, ${reach}` : ''}`;
  return {
    skill: name,
    helper: c.assistant?.name ?? '',
    community: c.shortName,
    communityName: c.name,
    // "a lakeside neighborhood" in the middle of a sentence.
    place: c.place.replace(/^(An?|The)(?= )/, (w) => w.toLowerCase()),
    homeTypes: c.homeTypes.length > 1 ? list(c.homeTypes.map((t) => `a ${t.label.toLowerCase()}`)) : '',
    manager: person || 'the board',
    hasManager: person,
    managerEmail: manager?.email ?? '',
    managerPhone: manager?.phone ?? '',
    contact: [contact, door].filter(Boolean).join(', or ') || 'the request form at {{site}}/request',
    portal: portal?.name || 'Owner portal',
    portalUrl: portal?.url ?? '',
    portalNote: portal?.note ?? '',
    emergency,
    decisionDays: c.clocks?.architecturalDecisionDays ? String(c.clocks.architecturalDecisionDays) : '',
    signIn: c.signIn ? 'yes' : '',
    library: pack.library ? 'yes' : '',
    calendar: c.calendar ? 'yes' : '',
    board: pack.board ? 'yes' : '',
    reports: pack.board?.reports ? 'yes' : '',
    changeForm: own ? `/forms/${own.id}` : '',
    changeFormTitle: own ? `"${own.title}"` : '',
    changeFormNote: own?.note ?? '',
    fixesChart: fixes(pack),
    fixesSource: pack.maintenance?.source ?? '',
    paintChart: paint(pack),
    paintSource: pack.paint?.source ?? '',
    fileCount: String(FILE_LIMITS.perSend),
    fileSize: String(FILE_LIMITS.eachBytes / 1_000_000),
  };
}

/** {{word}} is its value, {{#word}}...{{/word}} stays when there is one, and {{^word}}...{{/word}} when there isn't. */
function fill(text: string, values: Record<string, string>): string {
  const parts = /(\n?)\{\{([#^])(\w+)\}\}(\n?)([\s\S]*?)\{\{\/\3\}\}(?=(\n?))/g;
  const kept = text.replace(parts, (whole, before: string, sort: string, word: string, after: string, inside: string, end: string) => {
    if (!(word in values)) return whole;
    // Marks on lines of their own go away with their lines.
    const block = before && after && end;
    if ((sort === '#') !== Boolean(values[word])) return block ? '' : before;
    const body = fill(inside, values);
    return block ? before + body.replace(/\n$/, '') : before + after + body;
  });
  return kept.replace(/\{\{(\w+)\}\}/g, (whole, word: string) => values[word] ?? whole);
}

/** A plain YAML line, in quotes when something in it would mean something else there. */
const yaml = (text: string) => (/: | #|^[^\p{L}\p{N}]/u.test(text) ? JSON.stringify(text) : text);

/**
 * `shared` is a folder of guides in this repo and `notes` the pack's folder of the same name: a file
 * for each guide that needs something said about this community, by the guide's name, and general.md
 * for everything else.
 */
function buildGuides(pack: SkillPack, folder: string, name: string, shared: SkillFile[], notes: SkillFile[]): { files: SkillFile[]; problems: string[] } {
  const c = pack.community;
  const values = words(pack, name);
  const noteFor = (path: string) => (path === 'SKILL.md' ? GENERAL_NOTES : path.replace(/^references\//, ''));
  const guides = shared.filter((f) => f.text.includes('{{notes}}')).map((f) => noteFor(f.path));
  const problems = notes.filter((n) => !guides.includes(n.path)).map((n) => `${folder}/${n.path} isn't the name of a guide; use one of ${guides.sort().join(', ')}`);

  const files = shared
    .filter((f) => f.path !== 'references/paint-colors.md' || pack.paint)
    .map((f) => {
      const note = notes.find((n) => n.path === noteFor(f.path))?.text.trim();
      const own = note ? `## In ${c.shortName}\n\nWhere this part differs from the rest, this part is right.\n\n${fill(note, values)}` : '';
      let text = fill(f.text, { ...values, notes: own }).replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
      if (f.path === 'SKILL.md') text = text.replace(/^description: (.*)$/m, (_, d: string) => `description: ${yaml(d)}`);
      return { path: f.path, text };
    })
    .sort((a, b) => Number(b.path === 'SKILL.md') - Number(a.path === 'SKILL.md') || a.path.localeCompare(b.path));
  for (const f of files) {
    for (const [mark, word] of f.text.matchAll(/\{\{([^}]*)\}\}/g)) if (!LATER.includes(word)) problems.push(`${folder}: ${mark} in ${f.path} isn't a word the helper knows (docs/ask.md lists them)`);
  }
  return { files, problems: [...new Set(problems)] };
}

/** What the pack's notes say whatever the question, for the helper on the site itself (ask.ts). */
export function helperNotes(pack: SkillPack, notes: SkillFile[]): string | undefined {
  const note = notes.find((n) => n.path === GENERAL_NOTES)?.text.trim();
  if (!note) return undefined;
  // What only the download needs is left out: how to connect an AI app, its version and the site's address.
  const text = fill(note, words(pack, '')).replace(/\{\{#agents\}\}[\s\S]*?\{\{\/agents\}\}\n?/g, '').replace(/\{\{(?:site|version)\}\}/g, '').trim();
  if (text.length <= NOTES_LENGTH) return text || undefined;
  // It goes with every question, so a long one is cut, at the end of a line or a sentence when there is one.
  const start = text.slice(0, NOTES_LENGTH);
  return (/^[\s\S]*(?:\n|[.!?](?=\s))/.exec(start)?.[0] ?? start).trimEnd();
}

/** The helper residents download, from skill/. */
export function buildSkill(pack: SkillPack, shared: SkillFile[], notes: SkillFile[]): { skill: Skill; problems: string[] } {
  const set = pack.community.assistant?.skill;
  const name = set?.name ?? `${pack.community.id}-helper`;
  const { files, problems } = buildGuides(pack, 'skill', name, shared, notes);
  return { skill: { name, version: String(set?.version ?? ''), files }, problems };
}

/** The guide to board work, from skill-board/. */
export function buildBoardGuide(pack: SkillPack, shared: SkillFile[], notes: SkillFile[]): { skill: BoardGuide; problems: string[] } {
  const name = `${pack.community.id}-board-guide`;
  const { files, problems } = buildGuides(pack, 'skill-board', name, shared, notes);
  return { skill: { name, files }, problems };
}
