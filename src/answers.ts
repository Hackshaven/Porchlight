// The knowledge base: the community's questions and answers, each with a topic, tags, search words,
// the kinds of homes it's for and its sources (docs/answers.md).
//
// The pack's faq.md is where a community starts. Once staff bring those answers in on the desk, the
// records database holds them, staff edit them there, and the site and the AI helper read them from it.
// Every save is a new version. Nothing shows on the site until someone publishes it.

import type { Database } from './db.ts';
import type { HomeType, Pack } from './types.ts';
import { STOP } from './library.ts';
import { escapeHtml, holdMarks, inline, linkAddresses, releaseMarks, renderMarkdown, slugify } from './markdown.ts';

export interface AnswerText {
  question: string;
  topic: string;
  /** Markdown. Its own headings are level 4, because the file format uses 2 for topics and 3 for questions. */
  body: string;
  tags: string[];
  /** Other words people might search for. Used by the search and the helper, not shown on the page. */
  words: string[];
  /** Ids of the kinds of homes it's for. Empty means every home. */
  homes: string[];
  /** Where it comes from, one line each. May be a Markdown link. */
  sources: string[];
}

export interface Answer extends AnswerText {
  /** Its address after /faq/. */
  id: string;
  checkedOn: string | null;
  checkOn: string | null;
}

export const ANSWER_MAX = { question: 200, topic: 60, body: 8000, tags: 8, tag: 30, words: 40, word: 40, sources: 10, source: 400, note: 1000, file: 400_000, answers: 500 } as const;

/** Addresses under /faq/ and /desk/answers/ that pages use, so no answer can have them. */
const TAKEN = new Set(['new', 'import', 'export', 'suggest', 'suggested', 'notes', 'all']);
export const ANSWER_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isDate(text: string): boolean {
  if (!DATE.test(text)) return false;
  const at = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().startsWith(text);
}

/** An address made from a question, without a cut-off word at its end. */
export function idFor(question: string): string {
  const slug = slugify(question);
  const id = slug.length < 60 ? slug : slug.slice(0, slug.lastIndexOf('-') > 20 ? slug.lastIndexOf('-') : 60);
  return !id ? 'answer' : TAKEN.has(id) ? `${id}-answer` : id;
}

/** Tidies text someone typed: no control characters, and headings that can't be mistaken for a question or topic. */
export function cleanBody(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')
    .replace(/^#{1,6}\s+/gm, '#### ')
    .replace(/[ \t]+$/gm, '')
    .trim();
}

const cleanLine = (text: string) => text.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();

/** "Trash, recycling,, trash" becomes ["Trash", "recycling"]. */
export function listFrom(text: string, by: RegExp = /[,;\n]/): string[] {
  const out: string[] = [];
  for (const part of text.split(by)) {
    const item = cleanLine(part);
    if (item && !out.some((o) => o.toLowerCase() === item.toLowerCase())) out.push(item);
  }
  return out;
}

/** What's wrong with an answer's text, in words for the person who typed it. Empty when it can be saved. */
export function answerProblems(a: AnswerText, homeTypes: HomeType[]): string[] {
  const problems: string[] = [];
  const M = ANSWER_MAX;
  if (!a.question) problems.push('Write the question.');
  if (a.question.length > M.question) problems.push(`Keep the question under ${M.question} characters.`);
  if (!a.topic) problems.push('Choose a topic.');
  else if (a.topic.length > M.topic || !slugify(a.topic)) problems.push(`Give the topic a name of ${M.topic} characters or fewer.`);
  if (!a.body) problems.push('Write the answer.');
  if (a.body.length > M.body) problems.push(`Keep the answer under ${M.body.toLocaleString('en-US')} characters. Long ones are easier to find as two questions.`);
  if (a.tags.length > M.tags || a.tags.some((t) => t.length > M.tag || !slugify(t))) problems.push(`Use up to ${M.tags} tags of ${M.tag} characters or fewer.`);
  if (a.words.length > M.words || a.words.some((w) => w.length > M.word)) problems.push(`Use up to ${M.words} search words of ${M.word} characters or fewer.`);
  if (a.sources.length > M.sources || a.sources.some((s) => s.length > M.source)) problems.push(`List up to ${M.sources} sources of ${M.source} characters or fewer.`);
  const unknown = a.homes.filter((h) => !homeTypes.some((t) => t.id === h));
  if (unknown.length) problems.push(`"${unknown[0]}" isn't one of this neighborhood's kinds of homes.`);
  return problems;
}

// ---- The file format -------------------------------------------------------------------------

export interface AnswerFile {
  title: string;
  /** Markdown between the title and the first topic. */
  intro: string;
  answers: Answer[];
  problems: string[];
}

const FACT = /^[-*]\s+(Tags|Search words|For|Source|Checked|Check again|Address):\s*(.*)$/i;
const BOLD_QUESTION = /^\*\*([^*]+\?)\*\*\s*(.*)$/;

/**
 * Reads the questions and answers from Markdown: "## Topic", "### Question", then a few lines of facts
 * ("- Tags: trash, rules") and the answer. A file with no "###" headings is an older one, where a
 * paragraph that starts with a bold question begins an answer. Either way, text under a topic that
 * belongs to no question becomes an answer named after the topic.
 */
export function readAnswerFile(md: string, homeTypes: HomeType[]): AnswerFile {
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  const older = !lines.some((l) => /^###\s/.test(l));
  const file: AnswerFile = { title: '', intro: '', answers: [], problems: [] };
  const intro: string[] = [];
  let topic = '';
  let now: { question: string; address: string; facts: 'before' | 'in' | 'after'; lines: string[]; answer: Answer } | null = null;

  const begin = (question: string) => {
    now = { question, address: '', facts: 'before', lines: [], answer: { id: '', question: cleanLine(question), topic, body: '', tags: [], words: [], homes: [], sources: [], checkedOn: null, checkOn: null } };
  };
  const finish = () => {
    if (!now) return;
    const { answer, address } = now;
    answer.body = cleanBody(now.lines.join('\n'));
    const named = now.question !== topic || address || answer.tags.length || answer.sources.length;
    now = null;
    if (!answer.body && !named) return;
    const about = `"${answer.question}"`;
    let id = address || idFor(answer.question);
    if (address && (!ANSWER_ID.test(address) || TAKEN.has(address))) {
      file.problems.push(`${about}: the address "${address}" must be lower case letters, digits and dashes, and not a word the site uses.`);
      id = idFor(answer.question);
    }
    if (file.answers.some((a) => a.id === id)) {
      if (address) file.problems.push(`${about}: another question already has the address "${id}".`);
      let n = 2;
      while (file.answers.some((a) => a.id === `${id.slice(0, 60)}-${n}`)) n += 1;
      id = `${id.slice(0, 60)}-${n}`;
    }
    answer.id = id;
    file.problems.push(...answerProblems(answer, homeTypes).map((p) => `${about}: ${p}`));
    file.answers.push(answer);
  };
  const fact = (key: string, value: string) => {
    const a = now!.answer;
    const about = `"${a.question}"`;
    if (key === 'tags') a.tags = listFrom(value);
    else if (key === 'search words') a.words = listFrom(value);
    else if (key === 'source') {
      if (cleanLine(value)) a.sources.push(cleanLine(value));
    } else if (key === 'address') now!.address = value.trim();
    else if (key === 'for') {
      a.homes = listFrom(value).flatMap((v) => {
        const type = homeTypes.find((t) => [t.id, t.label].some((n) => n.toLowerCase() === v.toLowerCase()));
        if (!type) file.problems.push(`${about}: "${v}" isn't one of the kinds of homes in community.json.`);
        return type ? [type.id] : [];
      });
    } else if (!isDate(value.trim())) file.problems.push(`${about}: "${value.trim()}" must be a date such as 2027-06-01.`);
    else if (key === 'checked') a.checkedOn = value.trim();
    else a.checkOn = value.trim();
  };

  for (const line of lines) {
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    if (heading && heading[1].length === 1 && !topic) {
      file.title ||= cleanLine(heading[2]);
      continue;
    }
    if (heading && heading[1].length === 2) {
      finish();
      topic = cleanLine(heading[2]);
      begin(topic);
      continue;
    }
    if (!topic) {
      intro.push(line);
      continue;
    }
    if (heading && heading[1].length === 3) {
      finish();
      begin(heading[2]);
      continue;
    }
    const bold = older ? BOLD_QUESTION.exec(line) : null;
    if (bold) {
      finish();
      begin(bold[1]);
      now!.lines.push(bold[2]);
      continue;
    }
    const f = older || now!.facts === 'after' ? null : FACT.exec(line.trim());
    if (f) {
      now!.facts = 'in';
      fact(f[1].toLowerCase(), f[2]);
    } else {
      if (line.trim() || now!.facts === 'in') now!.facts = 'after';
      now!.lines.push(line);
    }
  }
  finish();
  file.intro = intro.join('\n').trim();
  if (file.answers.length > ANSWER_MAX.answers) file.problems.push(`There are ${file.answers.length} questions; the most is ${ANSWER_MAX.answers}.`);
  return file;
}

/** Answers in the order of their topics, each topic where it first appears. */
export function byTopic<T extends { topic: string }>(answers: T[]): Array<{ topic: string; slug: string; answers: T[] }> {
  const topics = new Map<string, { topic: string; slug: string; answers: T[] }>();
  for (const a of answers) {
    const slug = slugify(a.topic);
    if (!topics.has(slug)) topics.set(slug, { topic: a.topic, slug, answers: [] });
    topics.get(slug)!.answers.push(a);
  }
  return [...topics.values()];
}

/** The same file format, for the /faq.md address, for a copy to keep and for bringing answers back in. */
export function writeAnswerFile(title: string, intro: string, answers: Answer[], homeTypes: HomeType[]): string {
  const out = [`# ${title}`, ''];
  if (intro) out.push(intro, '');
  for (const t of byTopic(answers)) {
    out.push(`## ${t.topic}`, '');
    for (const a of t.answers) {
      out.push(`### ${a.question}`, '', `- Address: ${a.id}`);
      if (a.tags.length) out.push(`- Tags: ${a.tags.join(', ')}`);
      if (a.words.length) out.push(`- Search words: ${a.words.join(', ')}`);
      if (a.homes.length) out.push(`- For: ${a.homes.map((h) => homeTypes.find((ty) => ty.id === h)?.label || h).join(', ')}`);
      for (const s of a.sources) out.push(`- Source: ${s}`);
      if (a.checkedOn) out.push(`- Checked: ${a.checkedOn}`);
      if (a.checkOn) out.push(`- Check again: ${a.checkOn}`);
      out.push('', a.body, '');
    }
  }
  return `${out.join('\n').trim()}\n`;
}

// ---- Where the answers come from -------------------------------------------------------------

const fromPack = new WeakMap<Pack, AnswerFile>();

/** The answers in the pack's faq.md, read once. */
export function packAnswers(pack: Pack): AnswerFile {
  let file = fromPack.get(pack);
  if (!file) {
    file = readAnswerFile(pack.faq || '', pack.community.homeTypes);
    fromPack.set(pack, file);
  }
  return file;
}

interface TextRow {
  id: string;
  question: string;
  topic: string;
  body: string;
  tags: string;
  words: string;
  homes: string;
  sources: string;
}

const TEXT = 'v.question, v.topic, v.body, v.tags, v.words, v.homes, v.sources';

function strings(json: string): string[] {
  try {
    const list = JSON.parse(json) as unknown;
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function toText(r: Omit<TextRow, 'id'>): AnswerText {
  return { question: r.question, topic: r.topic, body: r.body, tags: strings(r.tags), words: strings(r.words), homes: strings(r.homes), sources: strings(r.sources) };
}

/** True once staff have brought the answers in, so the database has them and the pack's file no longer counts. */
export async function answersMoved(db: Database): Promise<boolean> {
  return (await db.prepare('SELECT 1 AS yes FROM answers LIMIT 1').first()) !== null;
}

/** What the site shows: the published answers, or the pack's until staff bring them in. */
export async function publishedAnswers(db: Database | undefined, pack: Pack): Promise<Answer[]> {
  if (!db) return packAnswers(pack).answers;
  const { results } = await db
    .prepare(`SELECT a.id, a.checked_on, a.check_on, ${TEXT} FROM answers a JOIN answer_versions v ON v.id = a.live_version ORDER BY a.sort, a.id`)
    .all<TextRow & { checked_on: string | null; check_on: string | null }>();
  if (!results.length && !(await answersMoved(db))) return packAnswers(pack).answers;
  return results.map((r) => ({ id: r.id, ...toText(r), checkedOn: r.checked_on, checkOn: r.check_on }));
}

/** The ids of the published answers, without reading them all. */
export async function publishedIds(db: Database, pack: Pack): Promise<Set<string>> {
  const { results } = await db.prepare('SELECT id FROM answers WHERE live_version IS NOT NULL').all<{ id: string }>();
  if (!results.length && !(await answersMoved(db))) return new Set(packAnswers(pack).answers.map((a) => a.id));
  return new Set(results.map((r) => r.id));
}

// ---- Search ----------------------------------------------------------------------------------

// Words that say nothing about what a question is about, on top of the library's.
const MORE_STOP = new Set('about after am any before been being but cant did dont get gets getting got had has have her here him his im into isnt its just may need needed no not off one or out put so some than them then these they too up us want were whats whom would yes'.split(' '));

/** A word without its common endings, so "fences", "fencing" and "fence" meet. */
export function stem(word: string): string {
  let w = word;
  if (w.length > 4 && w.endsWith('ies')) w = `${w.slice(0, -3)}y`;
  else if (w.length > 4 && /(ss|x|z|ch|sh)es$/.test(w)) w = w.slice(0, -2);
  else if (w.length > 3 && /[^siu]s$/.test(w)) w = w.slice(0, -1);
  const cut = w.length > 5 && w.endsWith('ing') ? 3 : w.length > 4 && w.endsWith('ed') ? 2 : 0;
  if (cut && /[aeiouy]/.test(w.slice(0, -cut))) {
    w = w.slice(0, -cut);
    if (/([^aeiouls])\1$/.test(w)) w = w.slice(0, -1);
  }
  return w.length > 3 && w.endsWith('e') ? w.slice(0, -1) : w;
}

export const plainLetters = (text: string) => text.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/['’]/g, '');
const wordsOf = (text: string) => plainLetters(text).match(/[\p{L}\p{N}]+/gu) || [];

/** The words that say what a text is about, without their endings. */
export const stemsOf = (text: string): string[] => wordsOf(text).filter((w) => !STOP.has(w) && !MORE_STOP.has(w)).map(stem);

/** An answer's text without its Markdown, for snippets, counting and the helper. */
export function plainBody(body: string): string {
  return releaseMarks(holdMarks(body)
    .replace(/^\s*\|?[\s:|-]+\|[\s:|-]*$/gm, '')
    .replace(/^\s*\|(.*)\|\s*$/gm, (_, row: string) => `${row.split('|').map((c) => c.trim()).filter(Boolean).join('; ')}.`)
    .replace(/\[([^\]]+)\]\([^)\s]+\)/g, '$1')
    .replace(/^\s*(#{1,6}|[-*]|\d+\.)\s+/gm, '')
    .replace(/[*`]/g, '')
    .replace(/\n{2,}/g, '\n')
    .trim());
}

export interface AnswerHit {
  answer: Answer;
  score: number;
  /** Safe HTML: a piece of the answer with the matching words marked. */
  snippet: string;
}

export interface AnswerResults {
  /** 'all' when every word matched, 'any' when no answer had them all, 'none' for no usable words. */
  mode: 'all' | 'any' | 'none';
  hits: AnswerHit[];
  /** A misspelled word and the one searched for instead. */
  corrected: Array<{ from: string; to: string }>;
}

/** What each part of an answer adds when a word is found there. */
const WEIGHT = { question: 8, words: 6, tags: 6, topic: 3, body: 1 } as const;

/** One letter wrong, missing, added or swapped with its neighbor. */
function oneSlip(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1 || a === b) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i += 1;
  let [x, y] = [a.length - 1, b.length - 1];
  while (x >= i && y >= i && a[x] === b[y]) {
    x -= 1;
    y -= 1;
  }
  if (x - i <= 0 && y - i <= 0) return true;
  return x - i === 1 && y - i === 1 && a[i] === b[y] && a[x] === b[i];
}

/** Finds answers by their question, search words, tags, topic and text. Forgives endings, a word still being typed and one slip, except in the words of `right`. */
export function searchAnswers(answers: Answer[], text: string, limit = 20, right: string[] = []): AnswerResults {
  const typed = new Map<string, string>();
  for (const w of wordsOf(text.slice(0, 300))) if (!STOP.has(w) && !MORE_STOP.has(w) && (w.length > 1 || /\d/.test(w))) typed.set(stem(w), w);
  let terms = [...typed.keys()].slice(0, 12);
  if (!terms.length) return { mode: 'none', hits: [], corrected: [] };

  const seen = new Map<string, string>(); // each word in the answers, with its stem
  const indexed = answers.map((answer) => {
    const fields = new Map<string, number>();
    const add = (value: string, weight: number) => {
      const counts = new Map<string, number>();
      for (const w of wordsOf(value)) {
        const s = stem(w);
        seen.set(w, s);
        counts.set(s, (counts.get(s) || 0) + 1);
      }
      // Saying a word often counts for more, but less each time.
      for (const [s, n] of counts) fields.set(s, (fields.get(s) || 0) + weight * (1 + Math.log(n)));
    };
    add(answer.question, WEIGHT.question);
    add(answer.words.join(' '), WEIGHT.words);
    add(answer.tags.join(' '), WEIGHT.tags);
    add(answer.topic, WEIGHT.topic);
    add(plainBody(answer.body), WEIGHT.body);
    return { answer, fields };
  });

  const corrected: AnswerResults['corrected'] = [];
  const known = [...seen].map(([word, s]) => ({ word, stem: s }));
  terms = [...new Set(terms.map((t) => {
    const word = typed.get(t)!;
    if (t.length < 4 || right.includes(word) || known.some((k) => k.stem.startsWith(t) || k.word.startsWith(word))) return t;
    const near = known.filter((k) => oneSlip(word, k.word) || oneSlip(t, k.stem));
    const best = near.find((k) => k.word[0] === word[0]) ?? near[0];
    if (!best) return t;
    corrected.push({ from: word, to: best.word });
    return best.stem;
  }))];

  const found = indexed.map(({ answer, fields }) => {
    const per = terms.map((t) => {
      let best = fields.get(t) || 0;
      if (t.length >= 3) for (const [s, n] of fields) if (s.length > t.length && s.startsWith(t)) best = Math.max(best, n * 0.6);
      return best;
    });
    return { answer, per };
  });
  // A word few answers have says more than one that many have.
  const rarity = terms.map((_, i) => Math.log(1 + answers.length / (1 + found.filter((f) => f.per[i] > 0).length)));
  const scored = found
    .map(({ answer, per }) => ({ answer, all: per.every((n) => n > 0), score: per.reduce((sum, n, i) => sum + n * rarity[i], 0) }))
    .filter((f) => f.score > 0)
    .sort((a, b) => b.score - a.score);
  const all = scored.filter((f) => f.all);
  // With no answer that has every word, weak matches are noise.
  const kept = all.length ? all : scored.filter((f) => f.score >= scored[0].score * 0.35);
  return {
    mode: all.length || !scored.length ? 'all' : 'any',
    hits: kept.slice(0, limit).map(({ answer, score }) => ({ answer, score, snippet: snippetFor(answer.body, terms) })),
    corrected,
  };
}

const matches = (word: string, terms: string[]) => {
  const s = stem(plainLetters(word));
  return terms.some((t) => s === t || (t.length >= 3 && s.startsWith(t)));
};

/** About 40 words of an answer around the first match, with the matches marked. */
function snippetFor(body: string, terms: string[]): string {
  const words = plainBody(body).split(/\s+/);
  const isMatch = (w: string) => (w.match(/[\p{L}\p{N}'’]+/gu) || []).some((p) => matches(p, terms));
  const first = words.findIndex(isMatch);
  const from = first >= 36 ? first - 8 : 0;
  const shown = words.slice(from, from + 40).map((w) => escapeHtml(w).replace(/&(?:amp|lt|gt|quot|#39);|[\p{L}\p{N}’]+/gu, (p) => (!p.startsWith('&') && matches(p, terms) ? `<mark>${p}</mark>` : p)));
  return `${from ? '… ' : ''}${shown.join(' ')}${from + 40 < words.length ? ' …' : ''}`;
}

/** Other answers a reader may want next: a tag few answers share says more than one that many do, then the same topic. */
export function relatedTo(answer: Answer, all: Answer[], most = 4): Answer[] {
  const mine = new Set(answer.tags.map(slugify));
  const worth = new Map(tagCounts(all).filter((t) => mine.has(t.slug)).map((t) => [t.slug, Math.log(1 + all.length / t.count)]));
  return all
    .filter((a) => a.id !== answer.id)
    .map((a) => ({ a, score: a.tags.reduce((sum, t) => sum + (worth.get(slugify(t)) || 0), 0) + (slugify(a.topic) === slugify(answer.topic) ? 1 : 0) }))
    .filter((x) => x.score > 0)
    .sort((x, y) => y.score - x.score)
    .slice(0, most)
    .map((x) => x.a);
}

/** Every tag with how many answers have it, the most used first. */
export function tagCounts(answers: AnswerText[]): Array<{ tag: string; slug: string; count: number }> {
  const tags = new Map<string, { tag: string; slug: string; count: number }>();
  for (const a of answers) {
    for (const tag of a.tags) {
      const slug = slugify(tag);
      const t = tags.get(slug) || { tag, slug, count: 0 };
      t.count += 1;
      tags.set(slug, t);
    }
  }
  return [...tags.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

/** An answer's Markdown as safe HTML. Addresses that are typed out become links. */
export const bodyHtml = (body: string): string => renderMarkdown(body, (text) => inline(linkAddresses(text))).html;

// ---- What staff do ---------------------------------------------------------------------------

export type VersionHow = 'file' | 'typed' | 'helper' | 'restored';

export interface Save extends AnswerText {
  id: string;
  /** The answer's `rev` when the person opened it. A change since then stops the save. 0 for a new answer. */
  seen: number;
  checkOn?: string | null;
  checkedOn?: string | null;
}

export interface SaveOptions {
  /** Straight onto the site, or as a draft. */
  publish: boolean;
  how: VersionHow;
  actor: string;
  at: string;
  today: string;
  /** Keep the "checked" dates that came with the answers. Without it, publishing one counts as checking it today. */
  keepChecked?: boolean;
}

/**
 * Saves new versions as drafts or straight onto the site, all or none: if any of the answers changed
 * since `seen`, nothing is saved. Returns the ids that were saved. The whole batch is a few statements
 * however many answers it holds, because D1 allows few queries per request.
 */
export async function saveVersions(db: Database, items: Save[], o: SaveOptions): Promise<string[]> {
  if (!items.length) return [];
  const saveId = crypto.randomUUID();
  const list = JSON.stringify(items.map((i, n) => ({ ...i, n, checkOn: i.checkOn ?? null, checkedOn: o.keepChecked ? (i.checkedOn ?? null) : o.today })));
  const get = (k: string) => `json_extract(j.value, '$.${k}')`;
  const mine = 'SELECT v.id FROM answer_versions v WHERE v.answer_id = answers.id AND v.save_id = ?';
  const unchanged = `NOT EXISTS (SELECT 1 FROM json_each(?) k WHERE coalesce((SELECT x.rev FROM answers x WHERE x.id = json_extract(k.value, '$.id')), 0) <> json_extract(k.value, '$.seen'))`;
  const checked = `(SELECT ${get('checkedOn')} FROM json_each(?) j WHERE ${get('id')} = answers.id)`;
  const inSave = 'id IN (SELECT answer_id FROM answer_versions WHERE save_id = ?)';
  const results = await db.batch<{ answer_id: string }>([
    db.prepare(`INSERT INTO answers (id, sort, created_at, updated_at)
      SELECT ${get('id')}, (SELECT coalesce(max(sort), 0) FROM answers) + 1 + ${get('n')}, ?, ? FROM json_each(?) j WHERE ${unchanged} ON CONFLICT (id) DO NOTHING`).bind(o.at, o.at, list, list),
    db.prepare(`INSERT INTO answer_versions (answer_id, save_id, question, topic, body, tags, words, homes, sources, check_on, how, at, actor)
      SELECT ${get('id')}, ?, ${get('question')}, ${get('topic')}, ${get('body')}, ${get('tags')}, ${get('words')}, ${get('homes')}, ${get('sources')}, ${get('checkOn')}, ?, ?, ?
      FROM json_each(?) j WHERE ${unchanged} RETURNING answer_id`).bind(saveId, o.how, o.at, o.actor, list, list),
    o.publish
      ? db.prepare(`UPDATE answers SET live_version = (${mine}), draft_version = NULL, rev = rev + 1, updated_at = ?, checked_on = ${checked},
          checked_by = ${o.keepChecked ? `CASE WHEN checked_on IS ${checked} THEN checked_by END` : '?'},
          check_on = (SELECT ${get('checkOn')} FROM json_each(?) j WHERE ${get('id')} = answers.id) WHERE ${inSave}`).bind(saveId, o.at, list, o.keepChecked ? list : o.actor, list, saveId)
      : db.prepare(`UPDATE answers SET draft_version = (${mine}), rev = rev + 1, updated_at = ? WHERE ${inSave}`).bind(saveId, o.at, saveId),
    db.prepare('INSERT INTO answer_log (answer_id, at, actor, what, version_id) SELECT answer_id, ?, ?, ?, id FROM answer_versions WHERE save_id = ? ORDER BY id').bind(o.at, o.actor, o.publish ? 'published' : 'drafted', saveId),
  ]);
  return results[1].results.map((r) => r.answer_id);
}

/** Saves a new answer at the first free address made from its question. */
export async function addAnswer(db: Database, text: AnswerText & { checkOn?: string | null }, o: SaveOptions): Promise<string | null> {
  const base = idFor(text.question);
  for (let n = 1; n <= 50; n += 1) {
    const id = n === 1 ? base : `${base.slice(0, 60)}-${n}`;
    if (await db.prepare('SELECT 1 AS yes FROM answers WHERE id = ?').bind(id).first()) continue;
    if ((await saveVersions(db, [{ ...text, id, seen: 0 }], o)).length) return id;
  }
  return null;
}

export interface DeskAnswer extends Answer {
  /** Goes up with every change, for spotting one made meanwhile. */
  rev: number;
  /** The number of the text shown here. */
  version: number;
  live: number | null;
  draft: number | null;
  /** The next check that publishing the draft would set. `checkOn` is the one that counts now. */
  draftCheckOn: string | null;
  updatedAt: string;
  checkedBy: string | null;
}

interface DeskRow extends TextRow {
  rev: number;
  version: number;
  live_version: number | null;
  draft_version: number | null;
  checked_on: string | null;
  checked_by: string | null;
  check_on: string | null;
  draft_check_on: string | null;
  updated_at: string;
}

const toDesk = (r: DeskRow): DeskAnswer => ({
  id: r.id, ...toText(r), checkedOn: r.checked_on, checkOn: r.check_on, checkedBy: r.checked_by, rev: r.rev, version: r.version, live: r.live_version, draft: r.draft_version, draftCheckOn: r.draft_check_on, updatedAt: r.updated_at,
});
const NEWEST = '(SELECT max(n.id) FROM answer_versions n WHERE n.answer_id = a.id)';
// For an answer that's off the site with no draft: what readers saw last, else its newest text.
const LAST = `coalesce((SELECT l.version_id FROM answer_log l WHERE l.answer_id = a.id AND l.what = 'published' ORDER BY l.id DESC LIMIT 1), ${NEWEST})`;
const DESK = `SELECT a.id, a.rev, v.id AS version, a.live_version, a.draft_version, a.checked_on, a.checked_by, a.check_on, CASE WHEN a.draft_version IS NOT NULL THEN v.check_on END AS draft_check_on, a.updated_at, ${TEXT}
  FROM answers a JOIN answer_versions v ON v.id = coalesce(a.draft_version, a.live_version, ${LAST})`;

/** Every answer as staff see it: its draft if it has one, else what's on the site, else what was there last. */
export async function deskAnswers(db: Database): Promise<DeskAnswer[]> {
  return (await db.prepare(`${DESK} ORDER BY a.sort, a.id`).all<DeskRow>()).results.map(toDesk);
}

export async function deskAnswer(db: Database, id: string): Promise<DeskAnswer | null> {
  const row = await db.prepare(`${DESK} WHERE a.id = ?`).bind(id).first<DeskRow>();
  return row ? toDesk(row) : null;
}

export interface VersionRow extends AnswerText {
  version: number;
  how: VersionHow;
  at: string;
  actor: string;
}

/** One of the texts an answer has had, however old. */
export async function versionOf(db: Database, id: string, version: number): Promise<VersionRow | null> {
  if (!Number.isInteger(version)) return null;
  const r = await db
    .prepare(`SELECT v.id AS version, v.how, v.at, v.actor, ${TEXT} FROM answer_versions v WHERE v.answer_id = ? AND v.id = ?`)
    .bind(id, version)
    .first<TextRow & { version: number; how: VersionHow; at: string; actor: string }>();
  return r && { version: r.version, how: r.how, at: r.at, actor: r.actor, ...toText(r) };
}

/** The next check the text shown on the desk has, or would set. */
export const nextCheck = (a: DeskAnswer): string | null => (a.draft ? a.draftCheckOn : a.checkOn);

export interface LogRow {
  at: string;
  actor: string;
  what: 'published' | 'drafted' | 'dropped' | 'hidden' | 'checked' | 'dated';
  version_id: number | null;
  /** How that text came to be. */
  how: VersionHow | null;
}

/** Everything that has happened to an answer, newest first. */
export async function logOf(db: Database, id: string): Promise<LogRow[]> {
  return (await db.prepare('SELECT l.at, l.actor, l.what, l.version_id, v.how FROM answer_log l LEFT JOIN answer_versions v ON v.id = l.version_id WHERE l.answer_id = ? ORDER BY l.id DESC').bind(id).all<LogRow>()).results;
}

/**
 * The steps that don't change an answer's words. `rev` is the one the person saw, so a button pressed on
 * an old page does nothing. Returns whether it happened.
 */
export async function actOn(db: Database, id: string, what: 'publish' | 'drop' | 'hide' | 'check' | 'date', rev: number, o: { actor: string; at: string; today: string; checkOn?: string | null }): Promise<boolean> {
  const [logged, needs, text, set, values] = ({
    publish: ['published', '(a.draft_version IS NOT NULL OR a.live_version IS NULL)', `coalesce(a.draft_version, ${LAST})`, `live_version = coalesce(a.draft_version, ${LAST}), draft_version = NULL, checked_on = ?, checked_by = ?,
      check_on = CASE WHEN a.draft_version IS NULL THEN a.check_on ELSE (SELECT d.check_on FROM answer_versions d WHERE d.id = a.draft_version) END`, [o.today, o.actor]],
    drop: ['dropped', 'a.draft_version IS NOT NULL', 'a.draft_version', 'draft_version = NULL', []],
    hide: ['hidden', 'a.live_version IS NOT NULL', 'a.live_version', 'live_version = NULL', []],
    check: ['checked', 'a.live_version IS NOT NULL', 'a.live_version', 'checked_on = ?, checked_by = ?, check_on = ?', [o.today, o.actor, o.checkOn ?? null]],
    date: ['dated', 'a.live_version IS NOT NULL', 'a.live_version', 'check_on = ?', [o.checkOn ?? null]],
  } as const)[what];
  const same = `a.id = ? AND ${needs} AND a.rev = ?`;
  // The log goes first, while the row still shows whether the step applies and which text it's about.
  // Both happen or neither does.
  const [done] = await db.batch<{ id: number }>([
    db.prepare(`INSERT INTO answer_log (answer_id, at, actor, what, version_id) SELECT a.id, ?, ?, ?, ${text} FROM answers a WHERE ${same} RETURNING id`).bind(o.at, o.actor, logged, id, rev),
    db.prepare(`UPDATE answers AS a SET ${set}, rev = a.rev + 1, updated_at = ? WHERE ${same}`).bind(...values, o.at, id, rev),
  ]);
  return done.results.length > 0;
}

// ---- Bringing a file in ----------------------------------------------------------------------

export interface ImportPlan {
  added: Answer[];
  changed: Array<{ answer: Answer; before: DeskAnswer; fields: string[] }>;
  same: number;
}

export const FIELD_NAMES: Record<keyof AnswerText, string> = { question: 'question', topic: 'topic', body: 'answer', tags: 'tags', words: 'search words', homes: 'kinds of homes', sources: 'sources' };

/** A change a draft can't hold, because publishing one counts as checking it. */
export const LAST_CHECKED = 'last checked';

/** Which parts of an answer's text differ. */
export function changedFields(a: AnswerText, b: AnswerText): string[] {
  return (Object.keys(FIELD_NAMES) as Array<keyof AnswerText>).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k])).map((k) => FIELD_NAMES[k]);
}

/** What a file would change. Answers it doesn't mention stay as they are, and so does a date it leaves out. */
export function planImport(file: Answer[], have: DeskAnswer[]): ImportPlan {
  const plan: ImportPlan = { added: [], changed: [], same: 0 };
  for (const answer of file) {
    const before = have.find((h) => h.id === answer.id);
    if (!before) {
      plan.added.push(answer);
      continue;
    }
    const text = changedFields(answer, before);
    const checkOn = answer.checkOn ?? nextCheck(before);
    // New words nobody has checked yet don't keep the old date.
    const checkedOn = answer.checkedOn ?? (text.length ? null : before.checkedOn);
    const fields = [...text, ...(answer.checkedOn && checkedOn !== before.checkedOn ? [LAST_CHECKED] : []), ...(checkOn !== nextCheck(before) ? ['check again'] : [])];
    if (fields.length) plan.changed.push({ answer: { ...answer, checkOn, checkedOn }, before, fields });
    else plan.same += 1;
  }
  return plan;
}

// ---- What readers send -----------------------------------------------------------------------

export interface NoteRow {
  id: number;
  answer_id: string | null;
  text: string;
  at: string;
}

/** The most notes kept waiting, so a flood can't fill the desk. */
const NOTES_WAITING = 300;

/** Keeps a reader's note, unless too many are already waiting. */
export async function addNote(db: Database, answerId: string | null, text: string, at: string): Promise<boolean> {
  const [added] = await db.batch<{ id: number }>([
    db.prepare('INSERT INTO answer_notes (answer_id, text, at) SELECT ?, ?, ? WHERE (SELECT count(*) FROM answer_notes WHERE done_at IS NULL) < ? RETURNING id').bind(answerId, text, at, NOTES_WAITING),
  ]);
  return added.results.length > 0;
}

export async function openNotes(db: Database): Promise<NoteRow[]> {
  return (await db.prepare('SELECT id, answer_id, text, at FROM answer_notes WHERE done_at IS NULL ORDER BY id DESC').all<NoteRow>()).results;
}

/** What waits for someone who keeps the answers: notes nobody has gone through, and answers whose day to look again has come. */
export async function answersWaiting(db: Database, day: string): Promise<{ notes: number; due: number }> {
  return (await db
    .prepare('SELECT (SELECT COUNT(*) FROM answer_notes WHERE done_at IS NULL) AS notes, (SELECT COUNT(*) FROM answers WHERE live_version IS NOT NULL AND check_on <= ?) AS due')
    .bind(day)
    .first<{ notes: number; due: number }>())!;
}

export async function findNote(db: Database, id: number): Promise<NoteRow | null> {
  return Number.isInteger(id) ? db.prepare('SELECT id, answer_id, text, at FROM answer_notes WHERE id = ? AND done_at IS NULL').bind(id).first<NoteRow>() : null;
}

export async function noteDone(db: Database, id: number, actor: string, at: string): Promise<void> {
  if (Number.isInteger(id)) await db.prepare('UPDATE answer_notes SET done_at = ?, done_by = ? WHERE id = ? AND done_at IS NULL').bind(at, actor, id).run();
}
