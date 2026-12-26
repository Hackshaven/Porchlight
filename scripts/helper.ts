// Writes out the AI helper that people download, so you can read what it will say (docs/ask.md).
//
//   PACK_DIR=../my-settings/pack node scripts/helper.ts --out /tmp/helper
//
// With --board it writes the guide to board work instead, which only an AI agent signed in to the
// board room can read (docs/agents.md).
//
// The site's address, the version and the published answers go in at download, so they aren't here.
// Two of these folders can be compared to see whether a change needs a new version.

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildBoardGuide, buildSkill, type SkillPack } from '../src/skill-build.ts';
import type { SkillFile } from '../src/skill.ts';

/** Every Markdown file in a folder and the ones under it. None when there is no such folder. */
export function markdownIn(dir: string): SkillFile[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile() && f.name.endsWith('.md'))
    .map((f) => join(f.parentPath, f.name))
    .sort()
    .map((file) => ({ path: relative(dir, file).replaceAll('\\', '/'), text: readFileSync(file, 'utf8').replace(/\r\n?/g, '\n') }));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const packDir = resolve(process.env.PACK_DIR || join(root, 'packs', 'demo'));
  const out = process.argv[process.argv.indexOf('--out') + 1];
  if (!process.argv.includes('--out') || !out) {
    console.error('Say where to put it: node scripts/helper.ts --out <folder>');
    process.exit(1);
  }
  const json = (name: string) => (existsSync(join(packDir, name)) ? JSON.parse(readFileSync(join(packDir, name), 'utf8')) : undefined);
  const pack: SkillPack = { community: json('community.json'), maintenance: json('maintenance.json'), paint: json('paint.json'), forms: json('forms.json')?.forms, library: json('library.json'), board: json('board.json') };
  const forBoard = process.argv.includes('--board');
  if (forBoard ? !pack.board : !pack.community?.assistant?.skill) {
    console.log(forBoard ? 'This community has no board room (board.json).' : 'This community doesn\'t offer the helper as a download (community.assistant.skill).');
  } else {
    const folder = forBoard ? 'skill-board' : 'skill';
    const [shared, notes] = [markdownIn(join(root, folder)), markdownIn(join(packDir, folder))];
    const { skill, problems } = (forBoard ? buildBoardGuide : buildSkill)(pack, shared, notes);
    for (const p of problems) console.error(`  - ${p}`);
    if (problems.length) process.exit(1);
    for (const f of skill.files) {
      mkdirSync(dirname(join(out, f.path)), { recursive: true });
      writeFileSync(join(out, f.path), f.text);
    }
    console.log(`Wrote ${skill.files.length} files to ${out}`);
  }
}
