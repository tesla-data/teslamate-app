import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { S3Options } from 'bun';
import type { Store } from '../storage-types.ts';
import { decodeJson, encodeJson, storageEncoding } from './json.ts';

function codeOf(error: unknown): unknown {
  return error && typeof error === 'object' && 'code' in error ? error.code : undefined;
}

// Windows can briefly lock a destination during simultaneous replacements.
// Keep the previous complete file visible until the atomic rename succeeds.
async function replaceFile(temp: string, target: string): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try { return await rename(temp, target); }
    catch (error) {
      const code = codeOf(error);
      if (process.platform !== 'win32' || (code !== 'EPERM' && code !== 'EBUSY') || attempt >= 5) throw error;
      await delay(10 * 2 ** attempt);
    }
  }
}

function fileStore(directory: string): Store {
  function filename(key: string) {
    if (!key.split('/').every(part => /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(part))) {
      throw new Error('Invalid storage key');
    }
    return join(directory, key);
  }

  return {
    async get<T>(key: string) {
      try {
        return await decodeJson<T>(key, await readFile(filename(key)));
      } catch (error) {
        if (codeOf(error) === 'ENOENT') return null;
        throw error;
      }
    },
    async put(key, value) {
      const target = filename(key);
      await mkdir(dirname(target), { recursive: true });
      const temp = target + '.' + crypto.randomUUID() + '.tmp';
      try {
        await writeFile(temp, await encodeJson(key, value), { flag: 'wx', mode: 0o600 });
        await replaceFile(temp, target);
      } finally {
        await rm(temp, { force: true });
      }
    },
    async delete(key) {
      await rm(filename(key), { force: true });
    }
  };
}

function s3Store(env: NodeJS.ProcessEnv, oss: boolean): Store {
  const bucket = env.S3_BUCKET;
  if (!bucket) throw new Error('Configure S3_BUCKET');
  if (oss && !env.S3_REGION) throw new Error('Configure S3_REGION for OSS');
  const options: S3Options = {
    bucket,
    region: env.S3_REGION,
    endpoint: env.S3_ENDPOINT,
    accessKeyId: env.S3_ACCESS_KEY_ID,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY,
    sessionToken: env.S3_SESSION_TOKEN
  };
  if (oss) {
    options.endpoint ??= `https://${bucket}.oss-${env.S3_REGION}.aliyuncs.com`;
    options.virtualHostedStyle = true;
  }
  const client = new Bun.S3Client(options);
  return {
    async get<T>(key: string) {
      try {
        // Bun decodes the S3 object's Content-Encoding before parsing JSON.
        return await client.file(key).json() as T;
      } catch (error) {
        const code = codeOf(error);
        if (code === 'NoSuchKey' || code === 'NotFound') return null;
        if (error && typeof error === 'object' && 'status' in error && error.status === 404) return null;
        throw error;
      }
    },
    async put(key, value) {
      await client.file(key).write(await encodeJson(key, value), {
        type: 'application/json', contentEncoding: storageEncoding(key)
      });
    },
    async delete(key) {
      await client.delete(key);
    }
  };
}

export function getStore(): Store {
  const env = process.env;
  switch (env.STORAGE_DRIVER || 'file') {
    case 'file': return fileStore(env.DATA_DIR || '.data');
    case 's3': return s3Store(env, false);
    case 'oss': return s3Store(env, true);
    default: throw new Error('STORAGE_DRIVER must be file, s3 or oss');
  }
}
