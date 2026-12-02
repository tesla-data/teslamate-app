import type { Store } from '../storage-types.ts';
import { decodeJson, encodeJson, storageEncoding } from './json.ts';

interface Bucket {
  get(key: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer> } | null>;
  put(key: string, value: string | Uint8Array<ArrayBuffer>, options: {httpMetadata: {contentType: string; contentEncoding?: string}}): Promise<unknown>;
  delete(key: string): Promise<void>;
}

export function r2Store(bucket: Bucket): Store {
  if (!bucket) throw new Error('Configure the TESLAMATE_STORE R2 binding');
  return {
    async get<T>(key: string) {
      const object = await bucket.get(key);
      return object ? decodeJson<T>(key, new Uint8Array(await object.arrayBuffer())) : null;
    },
    async put(key, value) {
      await bucket.put(key, await encodeJson(key, value), {
        httpMetadata: { contentType: 'application/json', contentEncoding: storageEncoding(key) }
      });
    },
    async delete(key) {
      await bucket.delete(key);
    }
  };
}
