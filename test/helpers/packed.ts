// A zip with its files compressed, the way spreadsheet programs save a workbook.

import { crc32, deflateRawSync } from 'node:zlib';

export function packed(files: Array<{ path: string; text: string }>): Uint8Array<ArrayBuffer> {
  const [parts, index]: Buffer[][] = [[], []];
  let offset = 0;
  for (const f of files) {
    const [name, bytes] = [Buffer.from(f.path), Buffer.from(f.text)];
    const small = deflateRawSync(bytes);
    const shared = Buffer.alloc(26);
    shared.writeUInt16LE(20, 0);
    // Bit 3: the sizes come after the data, as Excel writes them, so only the list at the end has them.
    shared.writeUInt16LE(8, 2);
    shared.writeUInt16LE(8, 4);
    const sizes = Buffer.alloc(12);
    sizes.writeUInt32LE(crc32(bytes), 0);
    sizes.writeUInt32LE(small.length, 4);
    sizes.writeUInt32LE(bytes.length, 8);
    shared.writeUInt16LE(name.length, 22);
    parts.push(Buffer.from('PK\x03\x04', 'latin1'), shared, name, small, Buffer.from('PK\x07\x08', 'latin1'), sizes);
    const entry = Buffer.alloc(46);
    entry.write('PK\x01\x02\x14\x00', 0, 'latin1');
    shared.copy(entry, 6, 0, 10);
    sizes.copy(entry, 16);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(offset, 42);
    index.push(entry, name);
    offset += 46 + name.length + small.length;
  }
  const list = Buffer.concat(index);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 0, 'latin1');
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(list.length, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...parts, list, end]));
}
