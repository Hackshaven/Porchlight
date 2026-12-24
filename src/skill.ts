// The AI helper as a download for people's own AI apps: an Agent Skill, which is a folder with a
// SKILL.md and guides that Claude, ChatGPT and Gemini can all install (docs/ask.md).
//
// src/skill-build.ts puts its files together when the pack is built. The published answers go in when
// someone downloads it, so a new copy is never behind the site, and nothing has to be uploaded anywhere.

import type { Pack } from './types.ts';
import { showDate } from './clocks.ts';
import { zipText } from './zip.ts';

/** Where the published answers go in the download. The other files point here. */
export const SKILL_ANSWERS = 'references/faq.md';

/** A date, with a letter for a later version on the same day: 2027-01-15 or 2027-01-15b. */
export const SKILL_VERSION = /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])[a-z]?$/;

export interface SkillFile {
  /** From the skill's folder, such as "references/meetings.md". */
  path: string;
  text: string;
}

export interface Skill {
  /** The folder and file name, and the "name" in SKILL.md. */
  name: string;
  version: string;
  /** SKILL.md first. */
  files: SkillFile[];
}

const FRONT = /^---\n([\s\S]*?)\n---\n+/;

/** What would keep an AI app from taking the skill, or a copy from working once it's in. */
export function skillProblems(skill: Skill): string[] {
  const problems: string[] = [];
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(skill.name) || skill.name.length > 64) problems.push('community.assistant.skill.name must be lower case letters, digits and dashes, 64 characters or fewer');
  if (!SKILL_VERSION.test(skill.version)) problems.push('community.assistant.skill.version must be a date such as 2027-01-15, with a letter after it for a second version that day');
  const description = /^description: (.+)$/m.exec(FRONT.exec(skill.files.find((f) => f.path === 'SKILL.md')?.text ?? '')?.[1] ?? '')?.[1] ?? '';
  if (!description || description.length > 1024) problems.push('the helper\'s description, which an AI app reads to know when to use it, must be 1,024 characters or fewer; shorten community.name or community.place');
  const have = new Set([SKILL_ANSWERS, ...skill.files.map((f) => f.path)]);
  for (const f of skill.files) for (const [path] of f.text.matchAll(/\breferences\/[\w.-]+\.\w+/g)) if (!have.has(path)) problems.push(`the helper's ${f.path} mentions ${path}, which isn't there`);
  return [...new Set(problems)];
}

/** The line in /faq.md that tells a copy in someone's AI app whether there is a newer one. */
export function versionLine(pack: Pack): string {
  return pack.skill && pack.community.assistant ? `Current ${pack.community.assistant.name} version: ${pack.skill.version}` : '';
}

/** The skill's files with this site's address, its version and the published answers in place. */
function filled(skill: Skill, site: string, answers: string, day: string): SkillFile[] {
  const own = skill.files.map((f) => ({ path: f.path, text: f.text.replaceAll('{{version}}', skill.version).replaceAll('{{site}}', site) }));
  return [...own, { path: SKILL_ANSWERS, text: `*A copy of ${site}/faq.md from ${showDate(day)}.*\n\n${answers}` }];
}

/** The download for an AI app that takes skills. `answers` is the text of /faq.md. */
export function skillZip(skill: Skill, site: string, answers: string, day: string): Uint8Array<ArrayBuffer> {
  return zipText(filled(skill, site, answers, day).map((f) => ({ path: `${skill.name}/${f.path}`, text: f.text })), day);
}

/** The same in one text file, for an AI app that doesn't. */
export function skillText(skill: Skill, helper: string, site: string, answers: string, day: string): string {
  const [main, ...rest] = filled(skill, site, answers, day);
  return [
    `> **${helper} in one file**, for AI apps that can't install a skill. Add this file to a new project or chat, or paste all of it. Where it says to open a file in \`references/\`, go to the part further down with that name.`,
    main.text.replace(FRONT, '').trim(),
    ...rest.map((f) => `---\n\n**File: \`${f.path}\`**\n\n${f.text.trim()}`),
  ].join('\n\n') + '\n';
}
