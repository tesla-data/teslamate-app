import { DataError } from './errors.ts';
import { digest } from './digest.ts';

import type { Cached, DataAction, DataMap, DataParams, GrafanaSource, TripSnapshot } from '../types.ts';
import type { Store } from './storage-types.ts';
import type { queryData } from './data.ts';

export interface ServiceContext {
  store: Store;
  query: typeof queryData;
  fetch?: GrafanaSource['fetch'];
}

type Body = Record<string, unknown>;
type ShareRecord = { owner: string; data: TripSnapshot };
type CacheEntry<T> = { value: T; savedAt: number; expires: number };
type CacheAction = Exclude<DataAction, 'trip'>;
type ServiceResult = Cached<DataMap[CacheAction]> | {path:string} | {ok:true};

const HOUR = 3600000;
const TTL = {vehicles: 300, overview: 30, drives: 120, drive: 3600, charges: 180, charge: 3600, battery: 1800, stats: 180, updates: 300, positions: 300} satisfies Record<CacheAction, number>;
const inFlight = new Map<string, Promise<unknown>>();

export function fail(status: number, message: string) {
  return new DataError(status, message);
}

function milliseconds(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > 8640000000000000)
    throw fail(400, '时间参数无效');
  return value;
}

function paramsFor(body: Body): DataParams {
  const params: DataParams = {};
  for (const name of ['car', 'id', 'page'] as const) {
    if (body[name] == null) continue;
    const n = Number(body[name]);
    if (!Number.isSafeInteger(n) || n <= 0) throw fail(400, '车辆或记录编号无效');
    params[name] = n;
  }
  for (const name of ['from', 'to'] as const) if (body[name] != null) params[name] = milliseconds(body[name]);
  if (params.from != null && params.to != null && params.to <= params.from) throw fail(400, '结束时间须晚于开始时间');
  return params;
}

function isCacheAction(action: string): action is CacheAction {
  return Object.hasOwn(TTL, action);
}

async function cached<A extends CacheAction>(action: A, params: DataParams, ctx: ServiceContext, connection: GrafanaSource): Promise<Cached<DataMap[A]>> {
  const hash = await digest([connection.url, connection.key, action, params]);
  const key = 'cache/v1/' + hash;
  const entry = await ctx.store.get<CacheEntry<DataMap[A]>>(key);
  if (entry && entry.expires > Date.now()) return entry.value;
  // workerd binds pending I/O to the request that initiated it.
  const coalesce = typeof Bun !== 'undefined';
  const pending = coalesce ? inFlight.get(key) : undefined;
  // The digest includes the action; concurrent callers of this key have the same response type.
  if (pending) return pending as Promise<Cached<DataMap[A]>>;
  const promise = (async (): Promise<Cached<DataMap[A]>> => {
    let value;
    try { value = await ctx.query(action, params, connection); }
    catch (e) {
      if (entry && e instanceof Error && 'status' in e && typeof e.status === 'number' && [502,503,504].includes(e.status)) return {...entry.value,_cache:{stale:true,savedAt:entry.savedAt}};
      throw e;
    }
    const savedAt = Date.now();
    await ctx.store.put(key, {value, savedAt, expires: savedAt + TTL[action]*1000});
    return value;
  })();
  if (!coalesce) return promise;
  inFlight.set(key, promise);
  try { return await promise; }
  finally { inFlight.delete(key); }
}

export function handleAction(action: 'share', body: Body, ctx: ServiceContext): Promise<{path:string}>;
export function handleAction(action: 'revoke', body: Body, ctx: ServiceContext): Promise<{ok:true}>;
export function handleAction<A extends CacheAction>(action: A, body: Body, ctx: ServiceContext): Promise<Cached<DataMap[A]>>;
export function handleAction(action: string, body: Body, ctx: ServiceContext): Promise<ServiceResult>;
export async function handleAction(action: string, body: Body, ctx: ServiceContext): Promise<ServiceResult> {
  if (!isCacheAction(action) && action !== 'share' && action !== 'revoke') throw fail(404,'接口不存在');
  if (!body || typeof body.url !== 'string' || typeof body.key !== 'string' || !body.key.trim() || /[\r\n]/.test(body.key))
    throw fail(400, '请填写实例 URL 和 API key');
  const connection = {url: body.url.trim().replace(/\/+$/, ''), key: body.key.trim(), fetch: ctx.fetch};
  const owner = () => digest(['share-owner', connection.url, connection.key]);
  if (action === 'revoke') {
    const path = shareKey(body.token);
    const entry = path && await ctx.store.get<ShareRecord>(path);
    if (!path || !entry || entry.owner !== await owner()) throw fail(404,'分享链接不存在');
    await ctx.store.delete(path);
    return {ok:true};
  }
  const params = paramsFor(body);
  if (action === 'stats' && body.timezone != null) {
    // Normalize aliases before hashing so equivalent zones reuse the cache.
    if (typeof body.timezone !== 'string') throw fail(400,'统计时区无效');
    try { params.timezone = new Intl.DateTimeFormat('en',{timeZone:body.timezone}).resolvedOptions().timeZone; }
    catch { throw fail(400,'统计时区无效'); }
  }
  if (action !== 'vehicles' && !params.car) throw fail(400, '请选择车辆');
  if (isCacheAction(action)) return cached(action, params, ctx, connection);

  const {kind} = body;
  let data: TripSnapshot;
  if (kind === 'drive' && params.id) {
    data = { ...await cached('drive', {car: params.car, id: params.id}, ctx, connection), kind };
  } else if ((kind === 'day' || kind === 'range') && params.from != null && params.to != null) {
    if (params.to - params.from > 48 * HOUR) {
      const {positions} = await ctx.query('positions', params, connection);
      data = {kind:'map', from:params.from, to:params.to,
        positions: positions.map(({time,lat,lon,driveId}) => ({time,lat,lon,...(driveId != null ? {driveId} : {})}))};
    } else {
      const {positions, drives, charges, chargePoints} = await ctx.query('trip', params, connection);
      if (!drives || !charges || !chargePoints) throw fail(502, '行程快照缺少明细');
      data = {kind, from:params.from, to:params.to, positions, drives, charges, chargePoints};
    }
  } else throw fail(400, '分享范围无效');
  const token = crypto.randomUUID();
  await ctx.store.put<ShareRecord>('shares/v1/' + token, {owner:await owner(),data});
  return {path:'/s/' + token};
}

function shareKey(token: unknown) {
  return typeof token === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(token) ? 'shares/v1/' + token : null;
}

export async function readShare(token: string, store: Store): Promise<TripSnapshot | null> {
  const key = shareKey(token);
  return key ? (await store.get<ShareRecord>(key))?.data ?? null : null;
}
