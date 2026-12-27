// A small zip writer, for the downloads the site puts together itself, and a reader for the
// spreadsheets people bring back (an .xlsx file is a zip). Files go in as they are, without
// compression, which every unzip tool reads.

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Text files as one zip, each dated `day` (YYYY-MM-DD). */
export function zipText(files: Array<{ path: string; text: string }>, day: string): Uint8Array<ArrayBuffer> {
  const [year, month, date] = day.split('-').map(Number);
  const dosDate = ((year - 1980) << 9) | (month << 5) | date;
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  const index: Uint8Array[] = [];
  let offset = 0;
  for (const file of files) {
    const name = encoder.encode(file.path);
    const bytes = encoder.encode(file.text);
    // The fields both headers share: version needed, flags (names are UTF-8), stored, time, date, checksum, sizes, name length.
    const shared = new DataView(new ArrayBuffer(24));
    shared.setUint16(0, 20, true);
    shared.setUint16(2, 0x0800, true);
    shared.setUint16(8, dosDate, true);
    shared.setUint32(10, crc32(bytes), true);
    shared.setUint32(14, bytes.length, true);
    shared.setUint32(18, bytes.length, true);
    shared.setUint16(22, name.length, true);
    const fields = new Uint8Array(shared.buffer);

    const local = new Uint8Array(30 + name.length);
    local.set([0x50, 0x4b, 3, 4]);
    local.set(fields, 4);
    local.set(name, 30);
    parts.push(local, bytes);

    const entry = new Uint8Array(46 + name.length);
    entry.set([0x50, 0x4b, 1, 2, 20, 0]);
    entry.set(fields, 6);
    new DataView(entry.buffer).setUint32(42, offset, true);
    entry.set(name, 46);
    index.push(entry);
    offset += local.length + bytes.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, index.reduce((n, e) => n + e.length, 0), true);
  end.setUint32(16, offset, true);

  const all = [...parts, ...index, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of all) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const LOCAL = 0x04034b50;
const ENTRY = 0x02014b50;
const END = 0x06054b50;

/** Opens a zip and gives a function that unpacks one of its files as text: null when it isn't there. Null when it's no zip. Unpacking throws when a file is damaged, locked or, with the ones before it, over `max` bytes. */
export function openZip(bytes: Uint8Array<ArrayBuffer>, max: number): ((path: string) => Promise<string | null>) | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The list of files is found from the end, where a comment of up to 65,535 bytes may follow it.
  let end = bytes.length - 22;
  for (const first = Math.max(0, end - 0xffff); end >= first && view.getUint32(end, true) !== END; ) end--;
  if (end < 0 || view.getUint32(end, true) !== END) return null;
  const entries = new Map<string, number>();
  let at = view.getUint32(end + 16, true);
  for (let n = view.getUint16(end + 10, true); n > 0 && at + 46 <= end && view.getUint32(at, true) === ENTRY; n--) {
    const name = view.getUint16(at + 28, true);
    entries.set(new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + name)), at);
    at += 46 + name + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  let left = max;
  return async (path) => {
    const entry = entries.get(path);
    if (entry === undefined) return null;
    const [locked, method, size, local] = [view.getUint16(entry + 8, true) & 1, view.getUint16(entry + 10, true), view.getUint32(entry + 20, true), view.getUint32(entry + 42, true)];
    if (locked || (method !== 0 && method !== 8) || local + 30 > bytes.length || view.getUint32(local, true) !== LOCAL) throw new Error(`${path} can't be unpacked`);
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const packed = bytes.subarray(start, start + size);
    const reader = (method ? new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw')) : new Blob([packed]).stream()).getReader();
    // What a file says its size is can be wrong, so what comes out is counted.
    const decoder = new TextDecoder();
    let text = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      left -= value.length;
      if (left < 0) {
        await reader.cancel().catch(() => {});
        throw new Error('too much to unpack');
      }
      text += decoder.decode(value, { stream: true });
    }
  };
}
