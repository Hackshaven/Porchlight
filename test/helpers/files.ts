// Made-up files and a bucket in memory, for tests of pages that take files.

import type { FileStore } from '../../src/files.ts';

export const enc = (s: string) => [...s].map((c) => c.charCodeAt(0));

/** A small PDF that passes the checks, with these objects in it. */
export function pdf(...objects: Array<string | Uint8Array>): Uint8Array {
  const parts = ['%PDF-1.7\n', ...objects, '\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n'].map((p) => (typeof p === 'string' ? new Uint8Array(enc(p)) : p));
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) (out.set(p, at), (at += p.length));
  return out;
}

export const file = (bytes: Uint8Array, name: string, type = 'application/octet-stream') => new File([bytes as Uint8Array<ArrayBuffer>], name, { type });

export function memoryStore(): FileStore & { items: Map<string, { bytes: Uint8Array; type?: string }> } {
  const items = new Map<string, { bytes: Uint8Array; type?: string }>();
  return {
    items,
    put: async (key, value, options) => void items.set(key, { bytes: value instanceof Uint8Array ? value : new Uint8Array(await new Response(value).arrayBuffer()), type: options?.httpMetadata?.contentType }),
    get: async (key, options) => {
      const item = items.get(key);
      const { offset = 0, length = Infinity } = options?.range || {};
      return item ? { body: new Blob([item.bytes.slice(offset, offset + length)]).stream(), size: item.bytes.length } : null;
    },
    delete: async (key) => void items.delete(key),
  };
}
