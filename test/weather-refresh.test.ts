// Runs scripts/weather.ts from start to end, with made-up answers in place of NOAA's and FEMA's (test/helpers/noaa.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { snowAmounts, weatherFacts } from '../src/weather.ts';
import { testDatabase } from './helpers/d1.ts';

const script = fileURLToPath(new URL('../scripts/weather.ts', import.meta.url));
const stand = new URL('./helpers/noaa.ts', import.meta.url).href;
const year = new Date().getUTCFullYear();

test('a source that is down leaves its part as it was, and the rest is still brought in', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'weather-'));
  t.after(() => rmSync(dir, { recursive: true }));
  writeFileSync(join(dir, 'weather.json'), JSON.stringify({ at: [39, -103] }));
  const db = testDatabase();
  const refresh = async (env: Record<string, string> = {}) => {
    const have = [await db.prepare('SELECT id, value, through FROM weather_facts').all(), await db.prepare('SELECT day, kind, amount, detail FROM weather_days').all()];
    writeFileSync(join(dir, 'have.json'), JSON.stringify(have.map(({ results }) => ({ results }))));
    const run = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--import', stand, script, '--have', join(dir, 'have.json'), '--out', join(dir, 'out.sql')], { env: { ...process.env, PACK_DIR: dir, GITHUB_ACTIONS: '', ...env }, encoding: 'utf8' });
    const sql = run.stderr ? '' : readFileSync(join(dir, 'out.sql'), 'utf8');
    if (sql) db.exec(sql);
    return { ...run, sql };
  };
  const hail = async () => (await db.prepare("SELECT day FROM weather_days WHERE kind = 'hail' ORDER BY day").all<{ day: string }>()).results.map((r) => r.day);

  const first = await refresh();
  assert.equal(first.stderr, '');
  assert.equal(first.status, 0);
  const { facts } = await weatherFacts(db);
  assert.deepEqual(Object.keys(facts).sort(), ['flood', 'freeze', 'gauges', 'rain', 'season', 'storms', 'wind', 'work']);
  assert.ok(facts.season!.hot[0].days > 50);
  const snow = await snowAmounts(db);
  assert.equal(snow[0].day, `${year - 8}-01-09`, 'snow from before the first whole winter is kept');
  assert.ok(!facts.gauges!.winters.includes(year - 9), 'and that winter is not counted');
  assert.deepEqual(await hail(), [`${year - 2}-06-17`, `${year - 1}-06-17`]);

  // The next morning both years of storms have new files, but one of them and the normals can't be reached.
  db.exec(`DELETE FROM weather_days WHERE day = '${snow[1].day}'`);
  const next = await refresh({ STORMS: '2', DOWN: `normals|_d${year - 1}_` });
  assert.equal(next.stderr, '');
  assert.equal(next.status, 0);
  assert.match(next.stdout, /Kept as it was, freezes, heat and working days: .* the server hung up/);
  assert.match(next.stdout, /Kept as it was, hail and flood reports: .* the server hung up/);
  assert.deepEqual(await snowAmounts(db), snow, 'the snow came in without the temperatures');
  assert.deepEqual([...next.sql.matchAll(/weather_facts.*?(?:VALUES \('|id = ')(\w+)'/g)].map((m) => m[1]).sort(), ['flood', 'gauges', 'rain', 'season', 'wind']);
  assert.deepEqual((await weatherFacts(db)).facts.season!.hot, facts.season!.hot, 'the heat stays as it was');
  assert.deepEqual(await hail(), [`${year - 2}-06-17`, `${year - 1}-06-17`], 'no storm is added until every file is read');

  const back = await refresh({ STORMS: '2' });
  assert.equal(back.status, 0);
  assert.equal((await hail()).length, 4);

  const lost = await refresh({ DOWN: 'by_station' });
  assert.equal(lost.status, 1, 'without the gauges, the run says it failed');
  assert.deepEqual(await snowAmounts(db), snow);
});
