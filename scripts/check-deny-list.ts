// Fails if any file in the repo (or, with --history, any past commit) contains a
// term from a private deny list: a real community's name, streets, people, domains.
//
// The list itself stays private. Give it one of these ways:
//   DENY_LIST="term one\nterm two" node scripts/check-deny-list.ts
//   node scripts/check-deny-list.ts --list ../my-settings/deny-list.txt
//
// Matches are reported by file, line and term NUMBER only, never the term itself,
// so the check's output is safe to show in a public CI log.
//
// One term per line, matched without regard to case. Lines starting with # are comments.
// A line starting with re: is a regular expression, for example re:\b555-01\d\d\b
//
// Flags:
//   --list <file>  read terms from a file
//   --history      also scan every commit's changes, author lines and messages
//   --require      fail when no list is given (use in CI on the main branch)

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const listIdx = args.indexOf('--list');
const listFile = listIdx >= 0 ? args[listIdx + 1] : process.env.DENY_LIST_FILE;
const raw = listFile ? readFileSync(listFile, 'utf8') : process.env.DENY_LIST || '';
const requireList = args.includes('--require');
const history = args.includes('--history');

type Matcher = (line: string) => boolean;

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
      return (line) => line.toLowerCase().includes(needle);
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

function git(gitArgs: string[]): string {
  return execFileSync('git', gitArgs, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
}

const hits: string[] = [];

function scanText(label: string, text: string) {
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    matchers.forEach((m, n) => {
      if (m(lines[i])) hits.push(`${label}:${i + 1} matches term #${n + 1}`);
    });
  }
}

const files = git(['ls-files', '-z', '--cached', '--others', '--exclude-standard']).split('\0').filter(Boolean);
for (const file of files) {
  let buf: Buffer;
  try {
    buf = readFileSync(file);
  } catch {
    continue; // deleted but still listed
  }
  if (buf.includes(0)) continue; // binary
  scanText(file, buf.toString('utf8'));
  matchers.forEach((m, n) => {
    if (m(file)) hits.push(`${file} (the file name) matches term #${n + 1}`);
  });
}

if (history) {
  let log = '';
  try {
    log = git(['log', '--all', '-p', '--format=commit %H%nauthor %an <%ae>%ncommitter %cn <%ce>%n%n%B']);
  } catch {
    log = ''; // no commits yet
  }
  scanText('history', log);
}

if (hits.length) {
  console.error(`Deny-list check FAILED: ${hits.length} match(es). Remove these before the code goes public:`);
  for (const h of hits.slice(0, 200)) console.error(`  ${h}`);
  if (hits.length > 200) console.error(`  ...and ${hits.length - 200} more`);
  process.exit(1);
}
console.log(`Deny-list check passed: ${files.length} files${history ? ' and full history' : ''}, ${matchers.length} terms.`);
