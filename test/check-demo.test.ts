// The check that runs after the demo is published (scripts/check-demo.ts), on the demo as it is here. It looks
// for words on the pages, so a page that changes would otherwise fail it only once the demo is out.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { demo } from '../demo/worker.ts';
import { setup } from './helpers/demo.ts';

test('the check after publishing passes on the demo as it is', async (t) => {
  // The first call turns the question into search words, and the second writes the answer.
  const AI = { run: async (_: string, input: Record<string, unknown>) => ({ response: JSON.stringify(input).includes('You turn') ? 'fence' : 'Up to five feet [1].' }) };
  const { env } = setup({ AI, ASSETS: { fetch: async () => new Response('no', { status: 404 }) } });
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const headers = Object.entries(req.headers).filter((h): h is [string, string] => typeof h[1] === 'string');
    const answer = await demo(new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined }), env);
    res.writeHead(answer.status, [...answer.headers].flat());
    res.end(Buffer.from(await answer.arrayBuffer()));
  }).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const check = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', fileURLToPath(new URL('../scripts/check-demo.ts', import.meta.url)), `http://127.0.0.1:${(server.address() as AddressInfo).port}`]);
  t.after(() => check.kill());
  let said = '';
  for (const stream of [check.stdout, check.stderr]) stream.on('data', (part) => { said += part; });
  // A page without its words gets two more tries, 15 seconds apart. Here the first one tells.
  await Promise.race([once(check, 'close'), new Promise<void>((done) => check.stdout.on('data', () => { if (said.includes('Trying again')) done(); }))]);
  assert.deepEqual(said.match(/^FAIL .*$/gm), null);
  assert.equal(check.exitCode, 0, said);
});
