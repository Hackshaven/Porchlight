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
  assert.match(r.stderr, /a\.md:2 matches term #1/);
  assert.doesNotMatch(r.stderr + r.stdout, /secret acres/i);
});

test('--require fails without a list; otherwise it skips', () => {
  const dir = repoWith({ 'a.md': 'x' });
  assert.equal(run(dir, '', ['--require']).status, 1);
  assert.equal(run(dir, '').status, 0);
});
