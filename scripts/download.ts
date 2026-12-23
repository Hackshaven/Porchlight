// Downloads for the scripts that read public records. Government servers drop connections now
// and then, so each file is tried a few times before giving up.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';

/** FEMA's National Flood Hazard Layer. Its layer 28 has the flood zones and layer 3 the map panels. */
export const FEMA = 'https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer';

const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** Downloads a file, unpacked if it was gzipped, or only its last `end` bytes. Null when there is no such file. */
export async function download(url: string, cache?: string, end?: number): Promise<Buffer | null> {
  const kept = cache && join(cache, createHash('sha256').update(`${url} ${end ?? ''}`.trim()).digest('hex').slice(0, 24));
  if (kept && existsSync(kept)) return readFileSync(kept);
  let problem = '';
  for (const wait of [0, 1000, 3000, 8000, 15_000, 30_000]) {
    if (wait) await pause(wait);
    try {
      const res = await fetch(url, { headers: end ? { range: `bytes=-${end}` } : {}, signal: AbortSignal.timeout(180_000) });
      if (res.status === 404) return null;
      if (res.ok) {
        const raw = Buffer.from(await res.arrayBuffer());
        const body = raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw;
        if (kept) writeFileSync(kept, body);
        return body;
      }
      problem = `it answered ${res.status}`;
    } catch (err) {
      problem = err instanceof Error ? (err.cause instanceof Error ? err.cause.message : err.message) : String(err);
    }
  }
  throw new Error(`${new URL(url).hostname} couldn't be read: ${problem}`);
}
