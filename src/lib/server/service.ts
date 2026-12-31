import { createHash } from 'node:crypto';
import { historicalBatteryEstimates, summarizeBattery, type BatterySession, type HistoricalBatteryEstimate } from './battery.ts';
import { compareSessions, type SessionCursor } from './session-cursor.ts';
import { DataError } from './errors.ts';
import { digest } from './digest.ts';
import { FootprintAccumulator, publicFootprint, footprintOverlaps } from '../footprint.ts';
import { isSharePath } from '../share-path.ts';

import type { Cached, DataAction, DataMap, DataParams, DayShareSnapshot, GrafanaSource, MonthShareSnapshot, FootprintPart, FootprintTotals, SharedRecord, ShareSnapshot } from '../types.ts';
import type { Store } from './storage-types.ts';
import type { queryData, QueryParams } from './data.ts';
import type { UpdateCursor } from './queries.ts';

export interface ServiceContext {
  store: Store;
  query: typeof queryData;
  fetch?: GrafanaSource['fetch'];
}

type Body = Record<string, unknown>;
type ShareRecord = { owner: string; data: ShareSnapshot };
type HistoryCache<T, Cursor = SessionCursor> = {credential: string; cursor?: Cursor; value: T; savedAt: number};
type BatteryCache = HistoryCache<DataMap['battery']> & {sessions: BatterySession[]};
type BatteryRefresh = {cache: BatteryCache} | {cache: BatteryCache | null; error: unknown};
type UpdatesCache = HistoryCache<DataMap['updates'], UpdateCursor>;
type PublicAction = Exclude<DataAction, 'trip'>;
type ServiceResult = FootprintPart | Cached<DataMap[PublicAction]> | {path:string} | {ok:true};

const HOUR = 3600000;
const publicActions = new Set<string>(['vehicles', 'footprintStart', 'overview', 'drives', 'drive', 'charges', 'charge', 'battery',
  'stats', 'statsMonths', 'statsMonth', 'statsMonthDays', 'statsMonthFootprint', 'statsDay', 'updates', 'positions'] satisfies PublicAction[]);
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
  for (const name of ['car', 'id', 'page', 'before'] as const) {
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

function cacheVehicleHash(connection: GrafanaSource, car: number | undefined) {
  return createHash('md5').update(connection.url + car).digest('hex');
}

function cacheDirectory(connection: GrafanaSource, car: number | undefined) {
  return 'cache/' + cacheVehicleHash(connection, car);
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

async function refreshBatteryCache(car: number, ctx: ServiceContext, connection: GrafanaSource): Promise<BatteryRefresh> {
  const key = cacheDirectory(connection, car) + '/battery.json';
  const credential = await digest([connection.url, car, connection.key]);
  return coalesced<BatteryRefresh>(key + '/' + credential, async () => {
    const saved = await ctx.store.get<BatteryCache>(key);
    const entry = saved?.credential === credential ? saved : null;
    let delta;
    try { delta = await ctx.query('batteryDelta', {car, from:entry?.cursor?.endMicros, id:entry?.cursor?.id}, connection); }
    catch (error) { return {cache:entry, error}; }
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
    const cache = {credential, sessions:merged, cursor, value, savedAt:Date.now()};
    await ctx.store.put<BatteryCache>(key, cache);
    return {cache};
  });
}

async function refreshBattery(car: number, ctx: ServiceContext, connection: GrafanaSource): Promise<Cached<DataMap['battery']>> {
  const result = await refreshBatteryCache(car, ctx, connection);
  return 'error' in result ? stale(result.cache, result.error) : result.cache.value;
}

async function refreshUpdates(car: number, ctx: ServiceContext, connection: GrafanaSource): Promise<Cached<DataMap['updates']>> {
  const key = cacheDirectory(connection, car) + '/updates.json';
  const credential = await digest([connection.url, car, connection.key]);
  return coalesced(key + '/' + credential, async () => {
    const saved = await ctx.store.get<UpdatesCache>(key);
    const entry = saved?.credential === credential ? saved : null;
    const cursor = entry?.cursor;
    try {
      const {updates} = await ctx.query('updateDelta', cursor ? {car, from:cursor.startMicros, id:cursor.id} : {car}, connection);
      const latest = updates[0];
      const history = new Map(entry?.value.updates.map(update => [update.id, update]));
      // Older cached rows only have a millisecond timestamp. Prefer the exact time for rows in the delta.
      const pending = new Map(entry?.value.updates.filter(update => update.fullRange === undefined)
        .map(update => [update.id, update.time * 1000]));
      for (const update of updates) {
        if (history.get(update.id)?.fullRange === undefined) pending.set(update.id, update.startMicros);
      }
      if (entry && !latest && pending.size === 0) return entry.value;
      const estimates = new Map<number, HistoricalBatteryEstimate>();
      if (pending.size) {
        const battery = await refreshBatteryCache(car, ctx, connection);
        if ('error' in battery) throw battery.error;
        const snapshots = historicalBatteryEstimates(battery.cache.sessions, [...pending.values()], latest?.efficiency);
        [...pending.keys()].forEach((id, index) => estimates.set(id, snapshots[index]));
      }
      const refreshed = updates.map(({startMicros, efficiency, ...update}) => {
        const previous = history.get(update.id);
        const estimate = estimates.get(update.id);
        history.delete(update.id);
        return {...update, batteryHealth:previous ? previous.batteryHealth : estimate?.batteryHealth ?? null,
          fullRange:previous?.fullRange ?? estimate?.fullRange ?? null};
      });
      const older = Array.from(history.values(), update => update.fullRange === undefined
        ? {...update, fullRange:estimates.get(update.id)?.fullRange ?? null} : update);
      const value = {updates:[...refreshed, ...older]};
      const next = latest ? {startMicros:latest.startMicros, id:latest.id} : cursor;
      await ctx.store.put<UpdatesCache>(key, {credential, cursor:next, value, savedAt:Date.now()});
      return value;
    } catch (error) { return stale(entry, error); }
  });
}

type ChargesCache = HistoryCache<DataMap['charges']> & {version:1};

async function refreshCharges(car: number, ctx: ServiceContext, connection: GrafanaSource): Promise<Cached<DataMap['charges']>> {
  const key = cacheDirectory(connection, car) + '/charge.json';
  const credential = await digest([connection.url, car, connection.key]);
  return coalesced(key + '/' + credential, async () => {
    const saved = await ctx.store.get<HistoryCache<DataMap['charges']> & Partial<Pick<ChargesCache, 'version'>>>(key);
    const previous = saved?.credential === credential ? saved : null;
    const entry = previous?.version === 1 ? previous : null;
    let cursor = entry?.cursor;
    const params: QueryParams = cursor ? {car, from:cursor.endMicros, id:cursor.id} : {car};
    if (entry && cursor) {
      // TeslaMate can resolve an address after the session has passed the sync cursor.
      const ids = entry.value.charges.filter(charge => !charge.address?.trim()).map(charge => charge.id);
      if (ids.length) params.missingAddressIds = ids;
    }
    let delta;
    try {
      delta = await ctx.query('chargeDelta', params, connection);
    } catch (error) { return stale(previous, error); }
    const resolved = delta.chargeAddresses?.filter(row => row.address?.trim()) ?? [];
    if (entry && !delta.chargeDelta.length && !resolved.length) return entry.value;

    const charges = new Map(entry?.value.charges.map(charge => [charge.id, charge]));
    for (const {id, address} of resolved) {
      const charge = charges.get(id);
      if (charge && !charge.address?.trim()) charges.set(id, {...charge, address});
    }
    for (const {endMicros, ...charge} of delta.chargeDelta) {
      const candidate = {endMicros, id:charge.id};
      if (!cursor || compareSessions(candidate, cursor) > 0) cursor = candidate;
      charges.set(charge.id, charge);
    }
    const value = {charges:Array.from(charges.values()).sort((a, b) => b.start - a.start || b.id - a.id)};
    await ctx.store.put<ChargesCache>(key, {version:1, credential, cursor, value, savedAt:Date.now()});
    return value;
  });
}

// Local midnight can be skipped or repeated. Find the first instant belonging
// to the requested calendar month, including in timezones with DST transitions.
function startOfCurrentMonth(now: number, timezone: string) {
  const calendar = new Intl.DateTimeFormat('en', {timeZone:timezone, year:'numeric', month:'numeric'});
  const month = calendar.format(now);
  let low = now - 32 * 24 * HOUR, high = now;
  while (low < high) {
    const mid = low + Math.floor((high - low) / 2);
    if (calendar.format(mid) === month) high = mid;
    else low = mid + 1;
  }
  return low;
}

type StatsArchive = DataMap['statsMonths'] & DataMap['statsMonthDays'];
const STATS_CACHE_VERSION = 2;
type StatsCache = StatsArchive & {version:number; credential:string; timezone:string; through:number};

async function archivedStats(params: DataParams, through: number, ctx: ServiceContext, connection: GrafanaSource) {
  const timezone = params.timezone ?? 'UTC';
  const key = cacheDirectory(connection, params.car) + '/stats.json';
  const credential = await digest([connection.url,params.car,connection.key]);
  return coalesced(key + '/' + credential + '/' + timezone + '/' + through, async () => {
    const saved = await ctx.store.get<StatsCache>(key).catch(() => null);
    const entry = saved?.version === STATS_CACHE_VERSION && saved.credential === credential && saved.timezone === timezone &&
      Number.isSafeInteger(saved.through) && saved.through >= 0 && saved.through <= through &&
      Array.isArray(saved.months) && Array.isArray(saved.days) ? saved : null;
    if (entry?.through === through) return entry;

    const added = await ctx.query('statsArchive',{car:params.car,timezone,from:entry?.through ?? 0,to:through},connection);
    const next: StatsCache = {version:STATS_CACHE_VERSION,credential,timezone,through,
      months:[...added.months,...(entry?.months ?? [])],days:[...added.days,...(entry?.days ?? [])]};
    await ctx.store.put(key,next).catch(() => {});
    return next;
  });
}

function calendarMonth({from,to,timezone}: DataParams) {
  if (from == null || to == null) return null;
  const calendar = new Intl.DateTimeFormat('en-CA', {timeZone:timezone ?? 'UTC',year:'numeric',month:'2-digit'});
  const monthAt = (time: number) => {
    const parts = calendar.formatToParts(time);
    return [Number(parts.find(part => part.type === 'year')?.value),
      Number(parts.find(part => part.type === 'month')?.value)] as const;
  };
  const [year,month] = monthAt(from);
  const [nextYear,nextMonth] = monthAt(to);
  if (year > 9999 || nextYear * 12 + nextMonth !== year * 12 + month + 1 ||
      calendar.format(from - 1) === calendar.format(from) ||
      calendar.format(to - 1) === calendar.format(to)) return null;
  return {year:String(year).padStart(4,'0'),month:String(month).padStart(2,'0'),from,to};
}

const FOOTPRINT_CACHE_VERSION = 4;
type FootprintCache = HistoryCache<Omit<DataMap['statsMonthFootprint'],'totals'> & {totals?:FootprintTotals}> & {version:number;from:number;to:number};
async function monthFootprint(
  period: NonNullable<ReturnType<typeof calendarMonth>>, params: DataParams, refresh: boolean,
  ctx: ServiceContext, connection: GrafanaSource, checkedCars?: Set<number>
) {
  const {year,month,from,to} = period;
  const path = cacheDirectory(connection, params.car) + '/footprints/' + year + '/' + month + '.json';
  const credential = await digest([connection.url,params.car,connection.key]);
  const readCache = async () => {
    const cached = await ctx.store.get<FootprintCache>(path).catch(() => null);
    return cached?.version === FOOTPRINT_CACHE_VERSION && cached.credential === credential && cached.from === from && cached.to === to &&
      (cached.savedAt >= to || (Date.now() < to && Date.now() - cached.savedAt < 300_000)) &&
      Array.isArray(cached.value?.cells) && Array.isArray(cached.value?.markers) ? cached : null;
  };
  const load = (backfill = false) => coalesced(path + '/' + credential + '/' + from + '/' + to, async () => {
    const cached = backfill ? await readCache() : null;
    const totals = cached?.value.totals;
    if (cached && totals) return {value:{...cached.value,totals},status:'cached' as const,reusedMap:true};
    const savedAt = cached?.savedAt ?? Date.now();
    const value = cached ? {...cached.value,totals:await ctx.query('statsFootprintTotals',params,connection)} :
      await ctx.query('statsMonthFootprint',params,connection);
    // The footprint stays usable if cache storage is temporarily unavailable.
    const status = await ctx.store.put<FootprintCache>(path,{version:FOOTPRINT_CACHE_VERSION,credential,from,to,value,savedAt})
      .then(()=> cached ? 'cached' as const : 'saved' as const, ()=> 'unsaved' as const);
    return {value,status,reusedMap:cached !== null};
  });
  if (!refresh) {
    const cached = await readCache();
    if (cached) {
      // A Grafana token may have been revoked since this month's data was saved.
      if (!checkedCars?.has(params.car!)) {
        await ctx.query('statsFootprintAccess',{car:params.car},connection);
        checkedCars?.add(params.car!);
      }
      const {totals} = cached.value;
      if (!totals) return load(true);
      return {value:{...cached.value,totals},status:'cached' as const};
    }
  }
  const result = await load();
  // An explicit refresh still rebuilds the map if it joined an older cache's totals backfill.
  return refresh && result.reusedMap ? load() : result;
}

export function handleAction(action: 'footprintPart', body: Body, ctx: ServiceContext): Promise<FootprintPart>;
export function handleAction(action: 'share', body: Body, ctx: ServiceContext): Promise<{path:string}>;
export function handleAction(action: 'revoke', body: Body, ctx: ServiceContext): Promise<{ok:true}>;
export function handleAction<A extends PublicAction>(action: A, body: Body, ctx: ServiceContext): Promise<Cached<DataMap[A]>>;
export function handleAction(action: string, body: Body, ctx: ServiceContext): Promise<ServiceResult>;
export async function handleAction(action: string, body: Body, ctx: ServiceContext): Promise<ServiceResult> {
  if (!isPublicAction(action) && action !== 'share' && action !== 'footprintPart' && action !== 'revoke') throw fail(404,'接口不存在');
  if (!body || typeof body.url !== 'string' || typeof body.key !== 'string' || !body.key.trim() || /[\r\n]/.test(body.key))
    throw fail(400, '请填写实例 URL 和 API key');
  const connection = {url: body.url.trim().replace(/\/+$/, ''), key: body.key.trim(), fetch: ctx.fetch};
  const owner = () => digest(['share-owner', connection.url, connection.key]);
  if (action === 'revoke') {
    if (!isSharePath(body.path)) throw fail(404,'分享链接不存在');
    const key = body.path.slice(1);
    const entry = await ctx.store.get<ShareRecord>(key);
    if (!entry || entry.owner !== await owner()) throw fail(404,'分享链接不存在');
    await ctx.store.delete(key);
    return {ok:true};
  }
  const params = paramsFor(action === 'charges' ? {car:body.car} : body);
  if ((action.startsWith('stats') || action === 'drives' || action === 'footprintPart' || action === 'share') && body.timezone != null) {
    if (typeof body.timezone !== 'string') throw fail(400,'统计时区无效');
    try { params.timezone = new Intl.DateTimeFormat('en',{timeZone:body.timezone}).resolvedOptions().timeZone; }
    catch { throw fail(400,'统计时区无效'); }
  }
  if (action !== 'vehicles' && !params.car) throw fail(400, '请选择车辆');
  if (action === 'charges') return refreshCharges(params.car!, ctx, connection);
  if (action === 'battery') return refreshBattery(params.car!, ctx, connection);
  if (action === 'updates' && params.from == null && params.to == null) return refreshUpdates(params.car!, ctx, connection);
  if (action === 'statsMonths' && params.from == null && params.to == null) {
    const now = Date.now();
    const through = startOfCurrentMonth(now,params.timezone ?? 'UTC');
    const [archive,current] = await Promise.all([
      archivedStats(params,through,ctx,connection),
      ctx.query('statsMonths',{...params,from:through,to:Math.max(now,through+1)},connection)
    ]);
    return {months:[...current.months,...archive.months]};
  }
  if (action === 'statsMonth' || action === 'statsMonthDays' || action === 'statsMonthFootprint') {
    const period = params.to != null && params.to <= Date.now() ? calendarMonth(params) : null;
    if (period) {
      if (action === 'statsMonthFootprint') return (await monthFootprint(period,params,body.refresh === true,ctx,connection)).value;
      const through = startOfCurrentMonth(Date.now(),params.timezone ?? 'UTC');
      const [archive,map] = await Promise.all([
        archivedStats(params,through,ctx,connection),
        action === 'statsMonth' ? monthFootprint(period,params,body.refresh === true,ctx,connection) : undefined,
        ctx.query('statsArchiveAccess',params,connection)
      ]);
      const month = period.year + '-' + period.month + '-';
      return {days:archive.days.filter(day => day.period.startsWith(month)),...map?.value};
    }
  }
  if (action === 'footprintPart') {
    const period = calendarMonth(params);
    if (!period || period.from > Date.now()) throw fail(400,'请选择有效月份');
    const {value,status} = await monthFootprint(period,params,false,ctx,connection);
    return {...publicFootprint(value),status};
  }
  if (action !== 'share') return ctx.query(action, params, connection);

  const {kind} = body;
  const {car,id,from,to,timezone} = params;
  const directory = 's/' + cacheVehicleHash(connection, car);
  const identity = await owner();
  let key: string;
  let load: () => Promise<ShareSnapshot>;
  if ((kind === 'drive' || kind === 'charge') && id) {
    key = recordShareKey(directory,kind,id);
    load = () => querySharedRecord(kind,{car,id},ctx,connection);
  } else if (kind === 'day' && from != null && to != null) {
    const day = sharedDay(from,to,timezone);
    key = directory + '/s/' + day.slice(2).replaceAll('-','') + '.json';
    load = () => daySnapshot(day,{car,from,to,timezone},ctx,connection,directory,identity);
  } else if (kind === 'footprint' && from != null && to != null) {
    const zone = timezone ?? 'UTC';
    if (from !== startOfCurrentMonth(from,zone) || to !== startOfCurrentMonth(to,zone) ||
        from > Date.now() || startOfCurrentMonth(to-1,zone) > Date.now()) throw fail(400,'请选择完整的月份范围');
    const monthName = (instant:number) => new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit'}).format(instant);
    const firstMonth = monthName(from), lastMonth = monthName(to-1);
    const all = body.all === true;
    const hash = all ? createHash('md5').update(connection.url + connection.key).digest('hex') : cacheVehicleHash(connection,car);
    key = 's/' + hash + '/f/' + firstMonth.replace('-','') + '-' + lastMonth.replace('-','');
    load = async () => {
      const cars = all ? (await ctx.query('vehicles',{},connection)).vehicles.map(v=>v.id) : [car!];
      const boundsByCar = [];
      for (const id of cars) {
        boundsByCar.push({id,bounds:await ctx.query('footprintStart',{car:id},connection)});
      }
      const result = new FootprintAccumulator();
      const checkedCars = new Set<number>();
      for (let start=from; start<to;) {
        const end = startOfCurrentMonth(start + 40*24*HOUR,zone);
        const range = {from:start,to:end,timezone:zone};
        const period = calendarMonth(range)!;
        for (const {id,bounds} of boundsByCar) {
          if (!footprintOverlaps(bounds,start,end)) continue;
          const {value} = await monthFootprint(period,{...range,car:id},false,ctx,connection,checkedCars);
          result.add(publicFootprint(value));
        }
        start = end;
      }
      return {kind:'footprint',firstMonth,lastMonth,...result.snapshot()};
    };
  } else if (kind === 'month') {
    const period = calendarMonth(params);
    if (!period) throw fail(400, '请选择完整的一个月');
    key = directory + '/f/' + period.year + period.month + '.json';
    load = () => monthSnapshot(period,params,ctx,connection);
  } else throw fail(400, '分享范围无效');
  const updateSnapshot = kind === 'day' || kind === 'month' || kind === 'footprint';
  const entry = await ctx.store.get<ShareRecord>(key);
  if (entry && entry.owner !== identity) throw fail(409,'此分享地址已被其他连接使用');
  if (!entry || updateSnapshot) {
    const data = await load();
    const current = await ctx.store.get<ShareRecord>(key);
    if (current && current.owner !== identity) throw fail(409,'此分享地址已被其他连接使用');
    if (!current || updateSnapshot) await ctx.store.put<ShareRecord>(key,{owner:identity,data});
  }
  return {path:'/' + key};
}

function recordShareKey(directory: string, kind: SharedRecord['kind'], id: number) {
  return directory + '/' + kind[0] + '/' + id + '.json';
}

async function querySharedRecord(kind: SharedRecord['kind'], params: DataParams, ctx: ServiceContext,
  connection: GrafanaSource): Promise<SharedRecord> {
  return kind==='drive' ? {kind,...await ctx.query('drive',params,connection)} :
    {kind,...await ctx.query('charge',params,connection)};
}

async function daySnapshot(day: string, params: DataParams & {from:number;to:number},
  ctx: ServiceContext, connection: GrafanaSource, directory: string, identity: string): Promise<DayShareSnapshot> {
  const [daily,{days}] = await Promise.all([
    ctx.query('statsDay',params,connection),
    ctx.query('statsMonthDays',params,connection)
  ]);
  const targets = [
    ...daily.drives.map(({id})=>({kind:'drive' as const,id})),
    ...daily.charges.map(({id})=>({kind:'charge' as const,id}))
  ];
  const records: Record<string,SharedRecord> = {};
  // Bound concurrent upstream queries while collecting complete sessions, including those that cross midnight.
  const batchSize = 4;
  for (let start=0; start<targets.length; start+=batchSize) {
    await Promise.all(targets.slice(start,start+batchSize).map(async ({kind,id})=>{
      const existing = await ctx.store.get<ShareRecord>(recordShareKey(directory,kind,id));
      records[kind+'-'+id] = existing?.owner===identity && existing.data.kind===kind ? existing.data :
        await querySharedRecord(kind,{car:params.car,id},ctx,connection);
    }));
  }
  const {from,to} = params;
  return {kind:'day',day,from,to,...daily,summary:days.find(row=>row.period===day),records};
}

async function monthSnapshot(period: NonNullable<ReturnType<typeof calendarMonth>>, params: DataParams,
  ctx: ServiceContext, connection: GrafanaSource): Promise<MonthShareSnapshot> {
  const month = period.year + '-' + period.month;
  const [{months}, {cells,markers}] = await Promise.all([
    ctx.query('statsMonths',params,connection),
    period.to <= Date.now() ? monthFootprint(period,params,false,ctx,connection).then(result=>result.value) :
      ctx.query('statsMonthFootprint',params,connection)
  ]);
  const row = months.find(row => row.period === month);
  const summary = row && {distance:row.distance,duration:row.duration,chargeEnergy:row.chargeEnergy,
    whPerKm:row.whPerKm,averageOutsideTemperature:row.averageOutsideTemperature};
  return {
    kind:'month', month, summary,
    cells:cells.map(({cell}) => cell),
    charges:markers.filter(marker => marker.kind === 'charge')
      .map(({lat,lon,mode}) => ({lat,lon,mode:mode ?? 'unknown'}))
  };
}

function sharedDay(from: number, to: number, timeZone = 'UTC') {
  const calendar = new Intl.DateTimeFormat('sv-SE',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'});
  const day = calendar.format(from);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || calendar.format(from-1) === day ||
      calendar.format(to-1) !== day || calendar.format(to) === day) throw fail(400,'请选择完整的一天');
  return day;
}

export async function readShare(path: string, store: Store): Promise<ShareSnapshot | null> {
  return isSharePath(path) ? (await store.get<ShareRecord>(path.slice(1)))?.data ?? null : null;
}
