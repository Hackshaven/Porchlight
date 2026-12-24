// The AI helper as a download for people's own AI apps.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { crc32 } from 'node:zlib';
import { handle, type Env } from '../src/index.ts';
import { deskAnswer, packAnswers, saveVersions, type SaveOptions } from '../src/answers.ts';
import { SKILL_ANSWERS, skillProblems, type Skill } from '../src/skill.ts';
import type { Pack } from '../src/types.ts';
import { validatePack } from '../src/validate.ts';
import { zipText } from '../src/zip.ts';
import { testDatabase } from './helpers/d1.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const skill = pack.skill!;
const origin = 'https://demo.example';
const get = (path: string, env: Env = {}, p = pack) => handle(new Request(origin + path), env, p);

/** Reads a zip the way an unzip tool does: from the list at its end, checking each file's size and checksum. */
function unzip(bytes: Uint8Array): Map<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.length - 22;
  assert.equal(view.getUint32(end, true), 0x06054b50);
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  assert.equal(at + view.getUint32(end + 12, true), end, 'the list ends where the end record starts');
  const files = new Map<string, string>();
  for (let i = 0; i < count; i++) {
    assert.equal(view.getUint32(at, true), 0x02014b50);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    const local = view.getUint32(at + 42, true);
    assert.equal(view.getUint32(local, true), 0x04034b50);
    assert.deepEqual(bytes.subarray(local + 4, local + 30), bytes.subarray(at + 6, at + 32), `${name}: both headers say the same`);
    const data = bytes.subarray(local + 30 + nameLength, local + 30 + nameLength + size);
    assert.equal(crc32(data), view.getUint32(at + 16, true), name);
    files.set(name, new TextDecoder('utf-8', { fatal: true }).decode(data));
    at += 46 + nameLength;
  }
  return files;
}
const zipOf = async (res: Response) => unzip(new Uint8Array(await res.arrayBuffer()));

test('a zip holds its files, whatever is in them', () => {
  const files = [{ path: 'a/one.md', text: 'Hello.\n' }, { path: 'a/b/ñ.md', text: 'Ünïcode ✓' }, { path: 'a/empty.md', text: '' }];
  assert.deepEqual([...unzip(zipText(files, '2027-01-15'))], files.map((f) => [f.path, f.text]));
});

test('the helper downloads as a skill with the published answers in it', async () => {
  const res = await get('/ask/helper.zip');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'application/zip');
  assert.equal(res.headers.get('content-disposition'), 'attachment; filename="maple-commons-helper.zip"');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  const files = await zipOf(res);
  assert.deepEqual([...files.keys()], ['SKILL.md', 'references/requests.md', SKILL_ANSWERS].map((f) => `${skill.name}/${f}`));
  const main = files.get(`${skill.name}/SKILL.md`)!;
  assert.match(main, /^---\nname: maple-commons-helper\n/);
  assert.match(main, /https:\/\/demo\.example\/faq\.md/);
  assert.ok(main.includes(`version **${skill.version}**`));
  assert.match(files.get(`${skill.name}/${SKILL_ANSWERS}`)!, /A copy of https:\/\/demo\.example\/faq\.md from [\s\S]*After 6 PM the night before pickup/);
  for (const [name, text] of files) assert.doesNotMatch(text, /\{\{/, name);

  const elsewhere = await zipOf(await get('/ask/helper.zip', { SITE_URL: 'https://hoa.example.org/' }));
  assert.match(elsewhere.get(`${skill.name}/SKILL.md`)!, /https:\/\/hoa\.example\.org\/faq\.md/);
});

test('an answer edited on the desk is in the next download, and a draft never is', async () => {
  const db = testDatabase();
  const by = (publish: boolean): SaveOptions => ({ publish, how: 'typed', actor: 'manager@example.org', at: '2027-01-05T18:00:00Z', today: '2027-01-05' });
  await saveVersions(db, packAnswers(pack).answers.map((a) => ({ ...a, seen: 0 })), by(true));
  const id = 'when-can-trash-and-recycling-bins-go-out';
  const edit = async (body: string, publish: boolean) => {
    const a = (await deskAnswer(db, id))!;
    await saveVersions(db, [{ ...a, body, seen: a.rev }], by(publish));
  };
  await edit('After 7 PM.', true);
  await edit('After 8 PM.', false);
  for (const text of [(await zipOf(await get('/ask/helper.zip', { DB: db }))).get(`${skill.name}/${SKILL_ANSWERS}`)!, await (await get('/ask/helper.txt', { DB: db })).text()]) {
    assert.match(text, /After 7 PM\./);
    assert.doesNotMatch(text, /After [68] PM/);
  }
});

test('the same helper comes as one text file', async () => {
  const res = await get('/ask/helper.txt');
  assert.equal(res.headers.get('content-disposition'), 'attachment; filename="maple-commons-helper.txt"');
  const text = await res.text();
  assert.match(text, /^> \*\*Acorn in one file\*\*/);
  assert.doesNotMatch(text, /^name: /m, 'the lines for an app that installs skills are left out');
  for (const path of ['references/requests.md', SKILL_ANSWERS]) assert.ok(text.includes(`**File: \`${path}\`**`), path);
});

test('the answers say which version of the helper is current', async () => {
  const line = `Current Acorn version: ${skill.version}`;
  const text = await (await get('/faq.md')).text();
  assert.ok(text.indexOf(line) > 0 && text.indexOf(line) < text.indexOf('\n## '), 'near the top, before the first topic');
  assert.match(skill.files[0].text, /a line "Current Acorn version"/, 'SKILL.md looks for the same words');
  assert.doesNotMatch(await (await get('/faq')).text(), /Current Acorn version/);
  assert.doesNotMatch(await (await get('/faq.md', {}, { ...pack, skill: undefined })).text(), /Current Acorn version/);
});

test('the Ask page offers the download with the steps for each app', async () => {
  const body = await (await get('/ask')).text();
  assert.match(body, /id="add"/);
  assert.match(body, /href="\/ask\/helper\.zip"/);
  assert.match(body, /href="\/ask\/helper\.txt"/);
  for (const app of ['Claude', 'ChatGPT', 'Gemini', 'Another AI app', 'Update an older copy']) assert.ok(body.includes(`<summary>${app}</summary>`), app);
  assert.ok(body.includes(`Version ${skill.version}`));

  const without = { ...pack, skill: undefined };
  assert.doesNotMatch(await (await get('/ask', {}, without)).text(), /helper\.zip/);
  for (const path of ['/ask/helper.zip', '/ask/helper.txt']) assert.equal((await get(path, {}, without)).status, 404, path);
  assert.equal((await get('/ask/helper.exe')).status, 404);
  assert.equal((await handle(new Request(`${origin}/ask/helper.zip`, { method: 'POST', headers: { origin } }), {}, pack)).status, 405);
});

test('the build names what is wrong with a skill', () => {
  assert.deepEqual(skillProblems(skill), []);
  const main = skill.files[0].text;
  const wrong = (over: Partial<Skill>) => skillProblems({ ...skill, ...over }).join('\n');
  const file = (text: string, path = 'SKILL.md') => ({ files: [{ path, text }, ...skill.files.slice(1)] });
  assert.match(wrong({ files: skill.files.slice(1) }), /SKILL\.md is missing/);
  for (const version of ['', '1.2', '2026-13-01', '2026-12-24B']) assert.match(wrong({ version }), /must be a date/, version);
  assert.equal(wrong({ version: '2026-12-24b' }), '');
  assert.match(wrong({ name: 'Acorn Helper' }), /"name"/);
  assert.match(wrong(file(main.replace(/^description:.*$/m, 'description:'))), /"description"/);
  assert.match(wrong(file(main.replaceAll('{{version}}', '2026-12-24'))), /must say \{\{version\}\}/);
  assert.match(wrong(file(`${main}\n{{name}}`)), /\{\{name\}\} isn't one of/);
  assert.match(wrong(file(`${main}\nSee \`references/paint.md\`.`)), /mentions references\/paint\.md, which isn't there/);
  assert.match(wrong({ files: [...skill.files, { path: SKILL_ANSWERS, text: 'x' }] }), /give this file another name/);
  assert.ok(validatePack({ ...pack, skill: undefined }).some((p) => p.includes('community.assistant.skill')), 'a setting with no files behind it');
});
