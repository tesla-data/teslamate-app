import type { Store } from '../storage-types.ts';

interface Bucket {
  get(key: string): Promise<{ text(): Promise<string> } | null>;
  put(key: string, value: string, options: {httpMetadata: {contentType: string}}): Promise<unknown>;
  delete(key: string): Promise<void>;
}

export function r2Store(bucket: Bucket): Store {
  if (!bucket) throw new Error('Configure the TESLAMATE_STORE R2 binding');
  return {
    async get<T>(key: string) {
      const object = await bucket.get(key);
      return object ? JSON.parse(await object.text()) as T : null;
    },
    async put(key, value) {
      await bucket.put(key, JSON.stringify(value), { httpMetadata: { contentType: 'application/json' } });
    },
    async delete(key) {
      await bucket.delete(key);
    }
  };
}
