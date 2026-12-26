// Builds what the public demo needs (docs/demo.md): the made-up community in packs/demo,
// the database migrations and the demo's document library, in src/generated/demo.json.
//
// It always uses packs/demo, whatever PACK_DIR says, because the demo's staff desk is
// open to everyone. wrangler.demo.jsonc runs this before every start and deploy.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { demoWeather } from '../demo/weather.ts';
import type { LibraryManifest } from '../src/types.ts';
import { addDays } from '../src/weather-facts.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const packDir = join(root, 'packs', 'demo');
const env = { ...process.env, PACK_DIR: packDir };
const run = (script: string, ...args: string[]) => execFileSync(process.execPath, [join(root, 'scripts', script), ...args], { env, stdio: 'inherit' });

run('build-pack.ts');
const scratch = mkdtempSync(join(tmpdir(), 'porchlight-demo-'));
const libraryFile = join(scratch, 'library.sql');
run('build-library.ts', '--out', libraryFile);
const library = readFileSync(libraryFile, 'utf8');
rmSync(scratch, { recursive: true });

const migrationsDir = join(root, 'migrations');
const migrations = readdirSync(migrationsDir)
  .filter((f) => f.endsWith('.sql'))
  .sort()
  .map((f) => readFileSync(join(migrationsDir, f), 'utf8'));
const packFiles = readdirSync(packDir, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile())
  .map((f) => join(f.parentPath, f.name).slice(packDir.length + 1).replaceAll('\\', '/'))
  .sort();

// A visitor's copy is made by one version. When the tables, documents or samples change,
// a new version starts fresh copies instead of reading old ones.
const hash = createHash('sha256');
for (const part of [...migrations, library, readFileSync(join(root, 'demo', 'samples.ts'), 'utf8'), readFileSync(join(root, 'demo', 'reports.ts'), 'utf8'), readFileSync(join(root, 'demo', 'records.ts'), 'utf8'), readFileSync(join(root, 'demo', 'weather.ts'), 'utf8'), readFileSync(join(root, 'demo', 'neighbors.ts'), 'utf8'), readFileSync(join(root, 'demo', 'sandbox.ts'), 'utf8')]) hash.update(part).update('\0');

// Working out 26 years of weather takes about a second, too long for a page, so it's done here.
// The snow days run a year ahead, and a copy takes the ones up to its own day.
const today = new Date().toISOString().slice(0, 10);
const weather = { facts: demoWeather(today).facts, days: demoWeather(addDays(today, 400)).days };

const pack = JSON.parse(readFileSync(join(root, 'src', 'generated', 'pack.json'), 'utf8'));
// What the count of the demo's own visits calls each document, because the counter has no library.
const documents = (JSON.parse(readFileSync(join(packDir, 'library.json'), 'utf8')) as LibraryManifest).documents.map(({ id, title }) => ({ id, title }));
writeFileSync(join(root, 'src', 'generated', 'demo.json'), JSON.stringify({ pack, packFiles, migrations, library, documents, weather, version: hash.digest('hex').slice(0, 12) }));
console.log(`Built the demo: ${migrations.length} migrations, ${packFiles.length} files in the package.`);
