import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';

const compress = promisify(gzip);
const decompress = promisify(gunzip);

export function storageEncoding(key: string) {
  return key.startsWith('cache/') ? 'gzip' : undefined;
}

export async function encodeJson(key: string, value: unknown) {
  const json = JSON.stringify(value);
  return storageEncoding(key) ? await compress(json) : json;
}

export async function decodeJson<T>(key: string, bytes: Uint8Array): Promise<T> {
  // Cache files created before compression was enabled still contain plain JSON.
  const compressed = storageEncoding(key) && bytes[0] === 0x1f && bytes[1] === 0x8b;
  const data = compressed ? await decompress(bytes) : bytes;
  return JSON.parse(new TextDecoder().decode(data)) as T;
}
