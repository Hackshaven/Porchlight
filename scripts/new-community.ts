// Starts a community's private settings folder from starter/ (docs/setup.md).
//
//   npm run new-community -- ../maple-settings --name "Maple Commons Owners Association" \
//     --short "Maple Commons" --place "Example City, Colorado" --time-zone America/Denver --law us-co
//
// --name, --short and --place are needed. Leave out --law when packs/law has nothing for your state.

import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(import.meta.dirname, '..');

export interface NewCommunity {
  name: string;
  short: string;
  place: string;
  timeZone?: string;
  law?: string;
}

/** A name for addresses and Cloudflare, such as "maple-commons". */
export function slugOf(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f'’]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
}

/** Where a path really is, past any links, whether or not its last folders exist yet. */
function realPath(path: string): string {
  let there = path;
  while (!existsSync(there) && dirname(there) !== there) there = dirname(there);
  return join(realpathSync.native(there), relative(there, path));
}

/** What stops a folder from being started, if anything. */
export function problems(target: string, c: Partial<NewCommunity>, laws: string[]): string[] {
  const out: string[] = [];
  for (const [flag, value] of [['--name', c.name], ['--short', c.short], ['--place', c.place]]) if (!value?.trim()) out.push(`${flag} is missing`);
  if (c.short && !slugOf(c.short)) out.push('--short needs some plain letters or digits, for the names of things in Cloudflare');
  if (c.law && !laws.includes(c.law)) out.push(`--law ${c.law} isn't in packs/law (${laws.join(', ')}). Leave it out until there is one for your state`);
  if (c.timeZone) {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: c.timeZone });
    } catch {
      out.push(`--time-zone ${c.timeZone} isn't a time zone. Use a name such as America/Chicago`);
    }
  }
  const inside = relative(realPath(root), realPath(target));
  // Another drive on Windows gives a whole path back. A folder can also be named "..settings".
  const outside = inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside);
  if (!outside) out.push(`${target} is inside this public repository. Put it beside it, such as ../my-settings`);
  // A new repository cloned from GitHub has only a .git folder and is a fine place.
  else if (existsSync(target) && (!statSync(target).isDirectory() || readdirSync(target).some((f) => f !== '.git'))) out.push(`${target} already has something in it`);
  return out;
}

/** The files that hold the starter's stand-in names. */
const NAMED = ['README.md', 'wrangler.jsonc', 'pack/community.json', 'pack/faq.md'];

export function start(target: string, c: NewCommunity, version: string): void {
  cpSync(join(root, 'starter'), target, { recursive: true });
  const id = slugOf(c.short);
  for (const file of NAMED) {
    const path = join(target, file);
    const as = (text: string) => (/\.jsonc?$/.test(file) ? JSON.stringify(text).slice(1, -1) : text);
    const words: Record<string, string> = { 'Your Community Owners Association': c.name, 'Your Community': c.short, 'Your City, State': c.place, 'your-community': id };
    writeFileSync(path, readFileSync(path, 'utf8').replace(/Your Community Owners Association|Your Community|Your City, State|your-community/g, (word) => as(words[word].trim())));
  }
  const community = join(target, 'pack', 'community.json');
  const text = readFileSync(community, 'utf8');
  const extra = [c.law && `  "lawPack": ${JSON.stringify(c.law)},\n`, c.timeZone && `  "timeZone": ${JSON.stringify(c.timeZone)},\n`].filter(Boolean).join('');
  writeFileSync(community, text.replace('  "homeTypes"', () => `${extra}  "homeTypes"`));
  writeFileSync(join(target, 'porchlight.ref'), `${version}\n`);
  writeFileSync(
    join(target, 'deny-list.txt'),
    `# Words that must never reach the public Porchlight repository, one on each line: names of the
# community, its streets and its people, web and email addresses. Someone who also works on
# Porchlight runs its deny-list check with this file before every push (AGENTS.md there).
${[...new Set([c.name.trim(), c.short.trim(), id])].join('\n')}
`,
  );
}

/** The release this copy of Porchlight is, or its commit when it's between releases. */
function thisVersion(): string {
  const git = (...args: string[]) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try {
    return git('tag', '--points-at', 'HEAD', '--list', 'v*').split('\n')[0] || git('rev-parse', 'HEAD');
  } catch {
    // Downloaded as a zip file, which only a release is.
    return `v${(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string }).version}`;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const option = (flag: string) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
  const folder = args[0]?.startsWith('--') ? undefined : args[0];
  const laws = readdirSync(join(root, 'packs', 'law'), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  const c = { name: option('--name'), short: option('--short'), place: option('--place'), timeZone: option('--time-zone'), law: option('--law') };
  const target = folder && resolve(folder);
  const wrong = target ? problems(target, c, laws) : ['Say which folder to make, such as ../my-settings'];
  if (wrong.length) {
    console.error(`${wrong.map((w) => `- ${w}`).join('\n')}\n\nnpm run new-community -- ../my-settings --name "Maple Commons Owners Association" --short "Maple Commons" --place "Example City, Colorado" [--time-zone America/Denver] [--law us-co]`);
    process.exit(1);
  }
  start(target!, c as NewCommunity, thisVersion());
  console.log(`Made ${target}. Next, from that folder:\n\n  scripts/preview.sh\n\nThen carry on with step 2 of docs/setup.md.`);
}
