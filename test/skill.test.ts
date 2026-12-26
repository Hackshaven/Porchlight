// The AI helper as a download for people's own AI apps.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { crc32 } from 'node:zlib';
import { handle, type Env } from '../src/index.ts';
import { FILE_LIMITS } from '../src/files.ts';
import { deskAnswer, packAnswers, saveVersions, type SaveOptions } from '../src/answers.ts';
import { SKILL_ANSWERS, skillProblems, type Skill } from '../src/skill.ts';
import { buildSkill, type SkillPack } from '../src/skill-build.ts';
import { markdownIn } from '../scripts/helper.ts';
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
  assert.deepEqual([...files.keys()], [...skill.files.map((f) => f.path), SKILL_ANSWERS].map((f) => `${skill.name}/${f}`));
  assert.equal(skill.files[0].path, 'SKILL.md');
  const main = files.get(`${skill.name}/SKILL.md`)!;
  assert.match(main, /^---\nname: maple-commons-helper\n/);
  assert.match(main, /https:\/\/demo\.example\/faq\.md/);
  assert.ok(main.includes(`version **${skill.version}**`));
  assert.match(files.get(`${skill.name}/${SKILL_ANSWERS}`)!, /A copy of https:\/\/demo\.example\/faq\.md from [\s\S]*After 6 PM the night before pickup/);
  for (const [name, text] of files) assert.doesNotMatch(text, /\{\{/, name);

  const elsewhere = await zipOf(await get('/ask/helper.zip', { SITE_URL: 'https://hoa.example.org/' }));
  assert.match(elsewhere.get(`${skill.name}/SKILL.md`)!, /https:\/\/hoa\.example\.org\/faq\.md/);
});

test('board members hear how to connect their AI only where the site takes one', async () => {
  const on: Env = { DB: testDatabase(), AGENT_HOST: 'agents.example.org', AGENT_ACCESS_AUD: 'agents' };
  const main = async (env: Env) => (await zipOf(await get('/ask/helper.zip', env))).get(`${skill.name}/SKILL.md`)!;
  const steps = /1\. On a computer, open https:\/\/demo\.example\/desk\/board\/agents and sign in/;
  const [withIt, without] = [await main(on), await main({ DB: testDatabase() })];
  assert.match(withIt, steps);
  assert.match(withIt, /work only for people the board has let in/);
  assert.match(await (await get('/ask/helper.txt', on)).text(), steps);
  // The address itself stays on the page behind the sign-in.
  assert.doesNotMatch(withIt, /agents\.example\.org/);
  assert.match(without, /those take the board's sign-in, and that you don't have them\.\n- \*\*Stay neutral/);
  assert.doesNotMatch(without, /desk\/board|Add to Claude/);

  const ask = async (env: Env) => (await get('/ask', env)).text();
  assert.match(await ask(on), /For board members<\/summary>[^\n]*href="\/desk\/board\/agents#connect"/);
  assert.doesNotMatch(await ask({ DB: testDatabase() }), /For board members/);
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
  for (const path of ['references/send-a-request.md', SKILL_ANSWERS]) assert.ok(text.includes(`**File: \`${path}\`**`), path);
});

test('the answers say which version of the helper is current', async () => {
  const line = `Current Acorn version: ${skill.version}`;
  const text = await (await get('/faq.md')).text();
  assert.ok(text.indexOf(line) > 0 && text.indexOf(line) < text.indexOf('\n## '), 'near the top, before the first topic');
  assert.match(skill.files[0].text, /a line "Current Acorn version: /, 'SKILL.md looks for the same words');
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

const shared = markdownIn(new URL('../skill', import.meta.url).pathname);
const textOf = (built: Skill, path: string) => built.files.find((f) => f.path === path)?.text ?? '';

test('the guides are filled in from the pack', () => {
  const { skill: built, problems } = buildSkill(pack, shared, []);
  assert.deepEqual(problems, []);
  const main = textOf(built, 'SKILL.md');
  assert.match(main, /^---\nname: maple-commons-helper\ndescription: Unofficial helper for residents of Maple Commons, a made-up neighborhood/);
  assert.match(main, /Sam Rivera \(Example Property Management\), manager@example\.org, 555-0100, or the owner portal at https:\/\/example\.org\/portal\./);
  assert.match(textOf(built, 'references/exterior-changes.md'), /a rowhome or a detached house[\s\S]*at least 45 days[\s\S]*\{\{site\}\}\/forms\/exterior-change/);
  assert.match(textOf(built, 'references/who-fixes-what.md'), /### Roof\n\n- Rowhome: shared\. The association replaces shingles\..* Source: Demo Declaration 2\.1\.\n- Detached house: the owner\./);
  assert.match(textOf(built, 'references/paint-colors.md'), /\*\*Building A\*\* \(2, 4, 6, 8 Orchard Lane\): Body: River Stone \(DEMO-101\);/);
  assert.match(main, /never send the person to Sam Rivera with it\. The link \{\{site\}\}\/request\?to=board/);
  assert.match(main, /If you can't open these files.*For a concern about Sam Rivera or the management company, give \{\{site\}\}\/request\?to=board instead/);
  assert.match(textOf(built, 'references/send-a-request.md'), /If the link doesn't work.*When it's about Sam Rivera or the management company, give \{\{site\}\}\/request\?to=board/);
  const limits = /up to (\d+) files of (\d+) MB each/.exec(textOf(built, 'references/send-a-request.md'))!;
  assert.deepEqual([Number(limits[1]), Number(limits[2]) * 1_000_000], [FILE_LIMITS.perSend, FILE_LIMITS.eachBytes]);
  for (const f of built.files) {
    assert.deepEqual([...f.text.matchAll(/\{\{([^}]*)\}\}/g)].filter(([, w]) => !['site', 'version', '#agents', '/agents'].includes(w)), [], f.path);
    assert.doesNotMatch(f.text, /\n{3}|undefined|\(\)|\S {2}/, f.path);
  }
});

test('a community with almost nothing in its pack still gets a whole helper', () => {
  const bare: SkillPack = {
    community: { ...pack.community, id: 'elm-court', name: 'Elm Court HOA', shortName: 'Elm Court', place: 'Example City: East Side', homeTypes: [{ id: 'house', label: 'House' }], contacts: { emergency: 'Then call the board.' }, clocks: {}, signIn: undefined, assistant: { name: 'Twig', skill: { version: '2027-01-15' } } },
  };
  const { skill: built, problems } = buildSkill(bare, shared, []);
  assert.deepEqual([...problems, ...skillProblems(built)], []);
  assert.equal(built.name, 'elm-court-helper');
  const all = built.files.map((f) => f.text).join('\n');
  assert.doesNotMatch(all, /paint-colors|\/explorer|\/library|\/signin|to=board|or the management company|call the board at|The chart/);
  assert.match(all, /where to go next: the request form at \{\{site\}\}\/request\./);
  assert.match(all, /send the person to the board\./);
  assert.match(all, /\{\{site\}\}\/request\?kind=architectural/);
  assert.match(all, /the board can say how long it usually takes\./);
  const quoted = /^description: (".*")$/m.exec(all)?.[1];
  assert.match(JSON.parse(quoted!), /^Unofficial helper .*Example City: East Side/, 'a colon would end a plain line, so this one is quoted');
});

test('a manager with only an email or a phone is still a manager', () => {
  for (const manager of [{ email: 'manager@example.org' }, { phone: '555-0100' }]) {
    const { skill: built } = buildSkill({ ...pack, community: { ...pack.community, contacts: { ...pack.community.contacts, manager } } }, shared, []);
    const main = textOf(built, 'SKILL.md');
    assert.ok(main.includes(`where to go next: the manager, ${Object.values(manager)[0]}, or the owner portal`));
    assert.match(main, /never send the person to the manager with it\. The link \{\{site\}\}\/request\?to=board/);
  }
});

test("a community's notes go into the guide of the same name, and win", () => {
  const notes = [{ path: 'general.md', text: 'Ask {{manager}} about the pond.\n' }, { path: 'meetings.md', text: '- Meetings are at {{site}}/p/our-story.\n' }];
  const { skill: built, problems } = buildSkill(pack, shared, notes);
  assert.deepEqual(problems, []);
  assert.match(textOf(built, 'SKILL.md'), /## In Maple Commons\n\nWhere this part differs from the rest, this part is right\.\n\nAsk Sam Rivera about the pond\.\n\n## Your version/);
  assert.match(textOf(built, 'references/meetings.md'), /## In Maple Commons[\s\S]*\{\{site\}\}\/p\/our-story\.\n$/);
  assert.doesNotMatch(textOf(built, 'references/getting-started.md'), /## In Maple Commons/);

  assert.match(buildSkill(pack, shared, [{ path: 'pool.md', text: 'x' }]).problems.join(), /skill\/pool\.md isn't the name of a guide; use one of exterior-changes\.md, general\.md/);
  assert.match(buildSkill(pack, shared, [{ path: 'general.md', text: 'Call {{plumber}}.' }]).problems.join(), /\{\{plumber\}\} in SKILL\.md isn't a word the helper knows/);
});

test('the build names what is wrong with a skill', () => {
  assert.deepEqual(skillProblems(skill), []);
  const wrong = (over: Partial<Skill>) => skillProblems({ ...skill, ...over }).join('\n');
  const main = (text: string) => ({ files: [{ path: 'SKILL.md', text }, ...skill.files.slice(1)] });
  for (const version of ['', '1.2', '2026-13-01', '2026-12-24B']) assert.match(wrong({ version }), /must be a date/, version);
  assert.equal(wrong({ version: '2026-12-24b' }), '');
  assert.match(wrong({ name: 'Acorn Helper' }), /skill\.name must be lower case/);
  assert.match(wrong(main(skill.files[0].text.replace(/^description:.*$/m, `description: ${'x'.repeat(1025)}`))), /1,024 characters/);
  assert.match(wrong(main(`${skill.files[0].text}\nSee \`references/pond.md\`.`)), /mentions references\/pond\.md, which isn't there/);
  assert.ok(validatePack({ ...pack, skill: undefined }).some((p) => p.includes('community.assistant.skill')), 'a setting the build made nothing from');
});

test('the helper points to the residents\' calendar only when there is one', async () => {
  const files = await zipOf(await get('/ask/helper.zip'));
  for (const name of ['meetings', 'getting-started']) assert.match(files.get(`${skill.name}/references/${name}.md`)!, /https:\/\/demo\.example\/calendar /, name);
  assert.match(files.get(`${skill.name}/references/meetings.md`)!, /https:\/\/demo\.example\/calendar\.ics\n/);
  const { calendar: _, ...community } = pack.community;
  const without = buildSkill({ ...pack, community } as SkillPack, shared, []).skill;
  for (const f of without.files) assert.doesNotMatch(f.text, /\/calendar\b/, f.path);
});
