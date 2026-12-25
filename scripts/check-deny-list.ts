// Fails if any file in the repo (or, with --history, any past commit) contains a
// term from a private deny list: a real community's name, streets, people, domains.
//
// The list itself stays private. Give it one of these ways:
//   DENY_LIST="term one\nterm two" node scripts/check-deny-list.ts
//   node scripts/check-deny-list.ts --list ../my-settings/deny-list.txt
//
// Matches are reported by file, line and term NUMBER only, never the term itself,
// so the check's output is safe to show in a public CI log. A file whose name matches isn't named.
// In pictures, PDFs and other binary files it reads the plain words between the data, such as a
// photo's caption, but not what is compressed or drawn.
//
// One term per line, matched without regard to case. Lines starting with # are comments.
// A line starting with re: is a regular expression, for example re:\b555-01\d\d\b
//
// Flags:
//   --list <file>  read terms from a file
//   --history      also scan every version of every file, and each commit's author lines and message
//   --require      fail when no list is given (use in CI on the main branch)

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const listIdx = args.indexOf('--list');
const listFile = listIdx >= 0 ? args[listIdx + 1] : process.env.DENY_LIST_FILE;
const raw = listFile ? readFileSync(listFile, 'utf8') : process.env.DENY_LIST || '';
const requireList = args.includes('--require');
const history = args.includes('--history');

/** `literal` is on for plain words, which can be looked for in a whole file at once. */
type Matcher = ((line: string) => boolean) & { literal?: boolean; letters?: number };

export function parseTerms(text: string): Matcher[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .map((term): Matcher => {
      if (term.startsWith('re:')) {
        const re = new RegExp(term.slice(3), 'i');
        return (line) => re.test(line);
      }
      const needle = term.toLowerCase();
      return Object.assign((line: string) => line.toLowerCase().includes(needle), { literal: true, letters: needle.length });
    });
}

const matchers = parseTerms(raw);
if (matchers.length === 0) {
  const msg = 'No deny list given (set DENY_LIST or pass --list).';
  if (requireList) {
    console.error(`${msg} Failing because --require was set.`);
    process.exit(1);
  }
  console.warn(`${msg} Skipping the check.`);
  process.exit(0);
}

function git(gitArgs: string[], input?: string): Buffer {
  return execFileSync('git', gitArgs, { input, maxBuffer: 1024 * 1024 * 1024 });
}

const hits: string[] = [];

/**
 * A run of letters this long in a binary file is words. A shorter one is often chance, so in those only plain
 * terms of SHORT letters or more count: three letters turn up by themselves in most pictures.
 */
const WORDS = 8;
const SHORT = 4;

/** A file's lines. For a binary file, the runs of words in it, accents included, also when they're stored two bytes a letter. */
function linesOf(bytes: Buffer): string[] {
  if (!bytes.includes(0)) return bytes.toString('utf8').split('\n');
  const raw = bytes.toString('latin1');
  const wide = raw.match(/[\x20-\x7e\xc0-\xff](?:\0[\x20-\x7e\xc0-\xff]){3,}/g) || [];
  return [...(bytes.toString('utf8').match(/[\x20-\x7e\p{L}\p{M}\p{P}]{4,}/gu) || []), ...wide.map((w) => w.replaceAll('\0', ''))];
}

function scan(label: string, lines: string[], binary = false) {
  const where = binary ? 'piece of text' : 'line';
  // Most files have none of the terms, so look at the whole text before each line.
  const all = lines.join('\n');
  matchers.forEach((m, n) => {
    if (m.literal && !m(all)) return;
    lines.forEach((line, i) => {
      if (binary && line.length < WORDS && !(m.letters && m.letters >= SHORT)) return;
      if (m(line)) hits.push(`${label}, ${where} ${i + 1}, matches term #${n + 1}`);
    });
  });
}

const named = new Set<string>();

/** Scans a file's name. Says only that one matches, because the name would show the term. */
function scanName(name: string, note = ''): boolean {
  const terms = matchers.flatMap((m, n) => (m(name) ? [n + 1] : []));
  if (!named.has(name)) for (const n of terms) hits.push(`The name of a file${note} matches term #${n}`);
  named.add(name);
  return terms.length > 0;
}

function scanFile(name: string, bytes: Buffer, note = '') {
  scan(`${scanName(name, note) ? 'A file whose name matches' : name}${note}`, linesOf(bytes), bytes.includes(0));
}

const files = git(['ls-files', '-z', '--cached', '--others', '--exclude-standard']).toString('utf8').split('\0').filter(Boolean);
for (const file of files) {
  let bytes: Buffer;
  try {
    bytes = readFileSync(file);
  } catch {
    continue; // deleted but still listed
  }
  scanFile(file, bytes);
}

/** Every version of every file in every commit, merges included: git keeps each one once. */
function* pastFiles(): Generator<[id: string, name: string, bytes: Buffer]> {
  const named = new Map<string, string>();
  for (const line of git(['rev-list', '--all', '--objects']).toString('utf8').split('\n')) {
    const [, id, name] = /^([0-9a-f]+) (.+)$/.exec(line) || [];
    if (id) named.set(id, name);
  }
  // Read a few hundred at a time, so a long history doesn't have to fit in memory.
  const ids = [...named.keys()];
  for (let i = 0; i < ids.length; i += 300) {
    const out = git(['cat-file', '--batch'], ids.slice(i, i + 300).join('\n') + '\n');
    for (let at = 0; at < out.length; ) {
      const end = out.indexOf(10, at);
      const [id, type, size] = out.toString('utf8', at, end).split(' ');
      at = end + 1;
      if (type === 'blob') yield [id, named.get(id)!, out.subarray(at, at + Number(size))];
      at += Number(size) + 1;
    }
  }
}

if (history && git(['rev-list', '--all', '-n', '1']).length) {
  for (const [id, name, bytes] of pastFiles()) scanFile(name, bytes, ` in history (${id.slice(0, 10)})`);
  // A file that only moved is the same file to git, so names are read on their own.
  for (const name of git(['log', '--all', '-m', '-z', '--name-only', '--format=']).toString('utf8').split('\0')) scanName(name.trim(), ' in history');
  for (const commit of git(['log', '--all', '-z', '--format=%H%n%an <%ae>%n%cn <%ce>%n%B']).toString('utf8').split('\0')) {
    const [id, ...lines] = commit.split('\n');
    if (id) scan(`Commit ${id.slice(0, 10)}`, lines);
  }
}

if (hits.length) {
  console.error(`Deny-list check FAILED: ${hits.length} match(es). Remove these before the code goes public:`);
  for (const h of hits.slice(0, 200)) console.error(`  ${h}`);
  if (hits.length > 200) console.error(`  ...and ${hits.length - 200} more`);
  process.exit(1);
}
console.log(`Deny-list check passed: ${files.length} files${history ? ' and full history' : ''}, ${matchers.length} terms.`);
