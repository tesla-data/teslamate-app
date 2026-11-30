import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { sveltekit } from '@sveltejs/kit/vite';

const localPath = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig(async ({ mode }) => {
  const worker = mode === 'worker';
  const adapter = worker
    ? await import('@sveltejs/adapter-cloudflare')
    : await import('@sveltejs/adapter-bun');

  return {
    resolve: {
      alias: {
        '$lib': localPath('./src/lib'),
        '#runtime-store': localPath(`./src/lib/server/storage/${worker ? 'worker' : 'bun'}.ts`)
      }
    },
    plugins: [sveltekit({ adapter: adapter.default() })]
  };
});
