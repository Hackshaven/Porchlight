import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

const script = resolve(import.meta.dirname, '..', 'scripts', 'check-deny-list.ts');

function repoWith(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'deny-'));
  execFileSync('git', ['init', '-q'], { cwd: dir });
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return dir;
}

function run(dir: string, list: string, extra: string[] = []) {
  return spawnSync(process.execPath, [script, ...extra], { cwd: dir, env: { ...process.env, DENY_LIST: list }, encoding: 'utf8' });
}

test('passes when no term appears', () => {
  const dir = repoWith({ 'a.md': 'Maple Commons demo' });
  const r = run(dir, 'Secret Acres\nre:\\bSmith St\\b');
  assert.equal(r.status, 0, r.stderr);
});

test('fails on a match and never prints the term', () => {
  const dir = repoWith({ 'a.md': 'line one\nWelcome to secret acres!' });
  const r = run(dir, '# comment\nSecret Acres');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /a\.md, line 2, matches term #1/);
  assert.doesNotMatch(r.stderr + r.stdout, /secret acres/i);
});

test('--require fails without a list; otherwise it skips', () => {
  const dir = repoWith({ 'a.md': 'x' });
  assert.equal(run(dir, '', ['--require']).status, 1);
  assert.equal(run(dir, '').status, 0);
});

const git = (dir: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=Pat Example', '-c', 'user.email=pat@example.org', ...args], { cwd: dir, stdio: 'pipe' });
const commit = (dir: string, message: string) => (git(dir, 'add', '-A'), git(dir, 'commit', '-qm', message));

test('--history finds what a later commit or a merge changed, and passes when nothing is there', () => {
  const dir = repoWith({ 'a.md': 'one' });
  assert.equal(run(dir, 'Secret Acres', ['--history']).status, 0, 'before the first commit');
  commit(dir, 'Start');
  git(dir, 'checkout', '-qb', 'side');
  writeFileSync(join(dir, 'b.md'), 'two');
  commit(dir, 'Side');
  git(dir, 'checkout', '-q', '-');
  writeFileSync(join(dir, 'a.md'), 'one, changed');
  commit(dir, 'Main');
  assert.equal(run(dir, 'Secret Acres', ['--history']).status, 0);
  // words that only the merge itself put in, and the next commit took out
  git(dir, 'merge', '-q', '--no-commit', '--no-ff', 'side');
  writeFileSync(join(dir, 'a.md'), 'one\nsecret acres');
  commit(dir, 'Merge');
  writeFileSync(join(dir, 'a.md'), 'one');
  commit(dir, 'Tidy');
  assert.equal(run(dir, 'Secret Acres').status, 0, 'the files as they are now are clean');
  const r = run(dir, 'Secret Acres', ['--history']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /a\.md in history \([0-9a-f]{10}\), line 2, matches term #1/);
  assert.match(run(dir, 'Nobody\nPat Example', ['--history']).stderr, /Commit [0-9a-f]{10}, line 1, matches term #2/);
});

test('words inside pictures count, and a file name that matches is not shown', () => {
  const dir = repoWith({ 'plan.png': '\0\x01\x02tEXtTitle\0Welcome to Secret Acres\0\x03', 'wide.pdf': [...'Secret Acres map'].join('\0') });
  const r = run(dir, 'Secret Acres');
  assert.match(r.stderr, /plan\.png, piece of text \d, matches term #1/);
  assert.match(r.stderr, /wide\.pdf, piece of text 1, matches term #1/);
  const short = repoWith({ 'a.png': '\0\x01tEXt\0Oaks\0\x03', 'b.png': '\0\x01Señora Peñas\0', 'c.png': `\0\x01${[...'Peñas'].join('\0')}\0`, 'd.png': '\0\x01xOa\x02' });
  writeFileSync(join(short, 'c.png'), Buffer.from(`\x01\x02${[...'Peñas'].join('\0')}\0`, 'latin1'));
  const found = run(short, 'oaks\nPeñas\nxoa').stderr;
  assert.match(found, /a\.png, piece of text \d, matches term #1/, 'a short word on its own');
  assert.match(found, /b\.png, piece of text \d, matches term #2/, 'an accent');
  assert.match(found, /c\.png, piece of text \d, matches term #2/, 'an accent, two bytes a letter');
  assert.doesNotMatch(found, /d\.png/, 'three letters may be chance');
  const named = run(repoWith({ 'secret-acres.md': 'nothing here' }), 'Secret-Acres');
  assert.equal(named.status, 1);
  assert.match(named.stderr, /The name of a file matches term #1/);
  assert.doesNotMatch(named.stderr + named.stdout, /secret-acres/i);

  const moved = repoWith({ 'plan.md': 'nothing here' });
  commit(moved, 'Start');
  for (const [from, to] of [['plan.md', 'secret-acres.md'], ['secret-acres.md', 'plan.md']]) {
    git(moved, 'mv', from, to);
    commit(moved, 'Move it');
  }
  assert.match(run(moved, 'Secret-Acres', ['--history']).stderr, /The name of a file in history matches term #1/);
});
