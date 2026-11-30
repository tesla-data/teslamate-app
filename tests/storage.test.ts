import { afterEach, beforeEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { Store } from '../src/lib/server/storage-types.ts';
import { getStore } from '../src/lib/server/storage/bun.ts';
import { r2Store } from '../src/lib/server/storage/r2.ts';

const keys = ['DATA_DIR', 'STORAGE_DRIVER', 'S3_BUCKET', 'S3_ENDPOINT', 'S3_REGION', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'];
let original: Record<string, string | undefined>;
let directory: string;
let server: Bun.Server<undefined> | null;

beforeEach(async () => {
  original = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  directory = await mkdtemp(join(tmpdir(), 'teslamate-store-'));
});

afterEach(async () => {
  server?.stop(true);
  server = null;
  for (const key of keys) {
    if (original[key] === undefined) delete process.env[key];
    else process.env[key] = original[key];
  }
  await rm(directory, { recursive: true, force: true });
});

async function checkStore(store: Store) {
  const key = 'shares/v1/demo';
  expect(await store.get(key)).toBeNull();
  await store.put(key, { count: 1 });
  expect(await store.get(key)).toEqual({ count: 1 });
  await store.put(key, { count: 2 });
  expect(await store.get(key)).toEqual({ count: 2 });
  await store.delete(key);
  expect(await store.get(key)).toBeNull();
}

test('local store persists snapshots and rejects paths outside the data directory', async () => {
  process.env.DATA_DIR = directory;
  process.env.STORAGE_DRIVER = 'file';
  await checkStore(getStore());
  await Promise.all([1, 2].map(id => getStore().put('cache/v1/key', {id})));
  const saved = await getStore().get<{id: number}>('cache/v1/key');
  expect(saved?.id === 1 || saved?.id === 2).toBe(true);
  await expect(getStore().put('../escape', {})).rejects.toThrow('Invalid storage key');
});

test('R2 binds JSON snapshots to the configured bucket', async () => {
  const objects = new Map<string,string>();
  await checkStore(r2Store({
    async get(key) { return objects.has(key) ? new Response(objects.get(key)) : null; },
    async put(key, value) { objects.set(key, value); },
    async delete(key) { objects.delete(key); }
  }));
});

test('S3 sends signed object operations and distinguishes missing objects', async () => {
  const objects = new Map<string,string>();
  const auth: (string | null)[] = [];
  server = Bun.serve({
    port: 0, hostname: '127.0.0.1',
    async fetch(request) {
      auth.push(request.headers.get('authorization'));
      const key = new URL(request.url).pathname;
      if (request.method === 'PUT') {
        objects.set(key, await request.text());
        return new Response(null);
      }
      if (request.method === 'DELETE') {
        objects.delete(key);
        return new Response(null, {status: 204});
      }
      if (objects.has(key)) return new Response(objects.get(key));
      return new Response('<Error><Code>NoSuchKey</Code></Error>', {status: 404});
    }
  });
  Object.assign(process.env, {
    STORAGE_DRIVER: 's3', S3_BUCKET: 'cache', S3_REGION: 'us-east-1', S3_ENDPOINT: server.url.origin,
    S3_ACCESS_KEY_ID: 'test', S3_SECRET_ACCESS_KEY: 'local-test'
  });
  await checkStore(getStore());
  expect(auth.every(value => value?.startsWith('AWS4-HMAC-SHA256 '))).toBe(true);
});
