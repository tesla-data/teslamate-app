import { env } from 'cloudflare:workers';
import { r2Store } from './r2.ts';
import type { Store } from '../storage-types.ts';

export function getStore(): Store {
  return r2Store(env.TESLAMATE_STORE);
}
