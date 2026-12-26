// Stands in for a county's table of recorded deeds when a test runs scripts/sales.ts: load it first,
// with --import. DEEDS is a file with the rows, and what the script asked for is added to ASKED. A table
// here gives back three rows at a time. Every deed is made up.

import { appendFileSync, readFileSync } from 'node:fs';

const MOST = 3;
let tries = 0;

globalThis.fetch = async (input, init) => {
  const body = new URLSearchParams(String(init?.body));
  appendFileSync(process.env.ASKED!, `${JSON.stringify({ url: String(input), method: init?.method, ...Object.fromEntries(body) })}\n`);
  if (process.env.DOWN) throw new Error('the server hung up');
  if (process.env.BUSY && !tries++) return new Response('busy', { status: 503 });
  if (process.env.WRONG) return Response.json({ error: { code: 400, message: "'Invalid field: DEED_NO' parameter is invalid" } });
  const asked = [...body.get('where')!.matchAll(/'([^']*)'/g)].map((m) => m[1]);
  const rows = (JSON.parse(readFileSync(process.env.DEEDS!, 'utf8')) as Array<Record<string, unknown>>).filter((r) => asked.includes(String(r.ACCOUNT_NO).trim()));
  return Response.json({ features: rows.slice(0, MOST).map((attributes) => ({ attributes })), ...(rows.length > MOST ? { exceededTransferLimit: true } : {}) });
};
// Waits between tries pass at once.
globalThis.setTimeout = ((work: () => void) => setImmediate(work)) as unknown as typeof setTimeout;
