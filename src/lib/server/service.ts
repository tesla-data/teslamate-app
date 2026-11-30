import { createHash } from 'node:crypto';
import { summarizeBattery, type BatterySession } from './battery.ts';
import { compareSessions, type SessionCursor } from './session-cursor.ts';
import { DataError } from './errors.ts';
import { digest } from './digest.ts';

import type { Cached, DataAction, DataMap, DataParams, GrafanaSource, TripSnapshot } from '../types.ts';
import type { Store } from './storage-types.ts';
import type { QueryMap, queryData } from './data.ts';

export interface ServiceContext {
  store: Store;
  query: typeof queryData;
  fetch?: GrafanaSource['fetch'];
}

type Body = Record<string, unknown>;
type ShareRecord = { owner: string; data: TripSnapshot };
type CacheEntry<T> = { value: T; savedAt: number; expires: number };
type HistoryCache<T> = {credential: string; cursor?: SessionCursor; value: T; savedAt: number};
type BatteryCache = HistoryCache<DataMap['battery']> & {sessions: BatterySession[]};
type PublicAction = Exclude<DataAction, 'trip'>;
type ServiceResult = Cached<DataMap[PublicAction]> | {path:string} | {ok:true};

const HOUR = 3600000;
const TTL = {updates: 300} satisfies Partial<Record<keyof QueryMap, number>>;
type CacheAction = keyof typeof TTL;
const publicActions = new Set<string>(['vehicles', 'overview', 'drives', 'drive', 'charges', 'charge', 'battery', 'stats', 'updates', 'positions'] satisfies PublicAction[]);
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

function isPublicAction(action: string): action is PublicAction {
  return publicActions.has(action);
}

function cacheDirectory(connection: GrafanaSource, car: number | undefined) {
  return 'cache/' + createHash('md5').update(connection.url + car).digest('hex');
}

async function coalesced<T>(key: string, load: () => Promise<T>): Promise<T> {
  // workerd binds pending I/O to the request that initiated it.
  if (typeof Bun === 'undefined') return load();
  const pending = inFlight.get(key);
  if (pending) return pending as Promise<T>;
  const promise = load();
  inFlight.set(key, promise);
  try { return await promise; }
  finally { inFlight.delete(key); }
}

function stale<T>(entry: {value: T; savedAt: number} | null, error: unknown): Cached<T> {
  if (entry && error instanceof Error && 'status' in error && typeof error.status === 'number' &&
      [502, 503, 504].includes(error.status)) {
    return {...entry.value, _cache:{stale:true, savedAt:entry.savedAt}};
  }
  throw error;
}

async function cached<A extends CacheAction>(action: A, params: DataParams, ctx: ServiceContext, connection: GrafanaSource): Promise<Cached<QueryMap[A]>> {
  const hash = await digest([connection.url, connection.key, action, params]);
  const key = cacheDirectory(connection, params.car) + '/' + hash + '.json';
  return coalesced(key, async () => {
    const entry = await ctx.store.get<CacheEntry<QueryMap[A]>>(key);
    if (entry && entry.expires > Date.now()) return entry.value;
    let value;
    try { value = await ctx.query(action, params, connection); }
    catch (error) { return stale(entry, error); }
    const savedAt = Date.now();
    await ctx.store.put(key, {value, savedAt, expires: savedAt + TTL[action]*1000});
    return value;
  });
}

async function refreshBattery(car: number, ctx: ServiceContext, connection: GrafanaSource): Promise<Cached<DataMap['battery']>> {
  const key = cacheDirectory(connection, car) + '/battery.json';
  const credential = await digest([connection.url, car, connection.key]);
  return coalesced(key + '/' + credential, async () => {
    const saved = await ctx.store.get<BatteryCache>(key);
    const entry = saved?.credential === credential ? saved : null;
    let delta;
    try { delta = await ctx.query('batteryDelta', {car, from:entry?.cursor?.endMicros, id:entry?.cursor?.id}, connection); }
    catch (error) { return stale(entry, error); }
    const sessions = new Map(entry?.sessions.map(session => [session.id, session]));
    let cursor = entry?.cursor;
    for (const session of delta.battery) {
      sessions.set(session.id, session);
      if (cursor == null || compareSessions(session, cursor) > 0) {
        cursor = {endMicros:session.endMicros, id:session.id};
      }
    }
    const merged = Array.from(sessions.values());
    const value = summarizeBattery(merged, delta.latest[0]);
    await ctx.store.put<BatteryCache>(key, {credential, sessions:merged, cursor, value, savedAt:Date.now()});
    return value;
  });
}

async function refreshCharges(car: number, ctx: ServiceContext, connection: GrafanaSource): Promise<Cached<DataMap['charges']>> {
  const key = cacheDirectory(connection, car) + '/charge.json';
  const credential = await digest([connection.url, car, connection.key]);
  return coalesced(key + '/' + credential, async () => {
    const saved = await ctx.store.get<HistoryCache<DataMap['charges']>>(key);
    const entry = saved?.credential === credential ? saved : null;
    let cursor = entry?.cursor;
    let delta;
    try {
      delta = await ctx.query('chargeDelta', cursor ? {car, from:cursor.endMicros, id:cursor.id} : {car}, connection);
    } catch (error) { return stale(entry, error); }
    if (entry && delta.chargeDelta.length === 0) return entry.value;

    const charges = new Map(entry?.value.charges.map(charge => [charge.id, charge]));
    for (const {endMicros, ...charge} of delta.chargeDelta) {
      const candidate = {endMicros, id:charge.id};
      if (!cursor || compareSessions(candidate, cursor) > 0) cursor = candidate;
      charges.set(charge.id, charge);
    }
    const value = {charges:Array.from(charges.values()).sort((a, b) => b.start - a.start || b.id - a.id)};
    await ctx.store.put<HistoryCache<DataMap['charges']>>(key, {credential, cursor, value, savedAt:Date.now()});
    return value;
  });
}

export function handleAction(action: 'share', body: Body, ctx: ServiceContext): Promise<{path:string}>;
export function handleAction(action: 'revoke', body: Body, ctx: ServiceContext): Promise<{ok:true}>;
export function handleAction<A extends PublicAction>(action: A, body: Body, ctx: ServiceContext): Promise<Cached<DataMap[A]>>;
export function handleAction(action: string, body: Body, ctx: ServiceContext): Promise<ServiceResult>;
export async function handleAction(action: string, body: Body, ctx: ServiceContext): Promise<ServiceResult> {
  if (!isPublicAction(action) && action !== 'share' && action !== 'revoke') throw fail(404,'接口不存在');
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
  const params = paramsFor(action === 'charges' ? {car:body.car} : body);
  if (action === 'stats' && body.timezone != null) {
    if (typeof body.timezone !== 'string') throw fail(400,'统计时区无效');
    try { params.timezone = new Intl.DateTimeFormat('en',{timeZone:body.timezone}).resolvedOptions().timeZone; }
    catch { throw fail(400,'统计时区无效'); }
  }
  if (action !== 'vehicles' && !params.car) throw fail(400, '请选择车辆');
  if (action === 'charges') return refreshCharges(params.car!, ctx, connection);
  if (action === 'battery') return refreshBattery(params.car!, ctx, connection);
  if (action === 'updates') return cached(action, params, ctx, connection);
  if (action !== 'share') return ctx.query(action, params, connection);

  const {kind} = body;
  let data: TripSnapshot;
  if (kind === 'drive' && params.id) {
    data = { ...await ctx.query('drive', {car: params.car, id: params.id}, connection), kind };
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
