import { DataError, runQueries } from './grafana.ts';
import { estimatedFullRange } from '../range.ts';
import { projections, type RowMap } from './rows.ts';
import type { DataMap, DataParams, GrafanaSource } from '../types.ts';
import {
  batteryRange, batterySessions, between, chargePoints, chargeRows, chargeTotals, driveRows,
  millis, overview, positions, stateHistory
} from './queries.ts';

const DAY = 86400000;
const PAGE_SIZE = 50;
const maxTime = 253402300799999;

export type QueryMap = Omit<DataMap, 'charges'> & {
  chargeList: Omit<DataMap['charges'], 'totals'>;
  chargeStats: Pick<DataMap['charges'], 'totals'>;
};
export type QueryAction = keyof QueryMap;

function integer(value: unknown, name: string, min: number, max: number): number {
  if (!['number', 'string'].includes(typeof value) || !/^\d+$/.test(String(value))) {
    throw new DataError(400, name + ' 参数无效');
  }
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < min || n > max) throw new DataError(400, name + ' 超出范围');
  return n;
}

function readRange(raw: DataParams, action: QueryAction) {
  const now = Date.now();
  const share = ['positions', 'trip'].includes(action);
  const from = integer(raw.from ?? (share ? undefined : action === 'drives' ? now - 30 * DAY : 0), 'from', 0, maxTime);
  const to = integer(raw.to ?? (share ? undefined : now), 'to', 1, maxTime);
  if (to <= from) throw new DataError(400, '结束时间须晚于开始时间');
  return { from, to };
}

function requireRecord<T>(row: T | undefined, label: string): T {
  if (!row) throw new DataError(404, label + '不存在');
  return row;
}

export function queryData<A extends QueryAction>(action: A, raw: DataParams, source: GrafanaSource): Promise<QueryMap[A]>;
export async function queryData(action: QueryAction, raw: DataParams, source: GrafanaSource): Promise<QueryMap[QueryAction]> {
  async function query<K extends keyof RowMap>(namedSql: Record<K, string>): Promise<Pick<RowMap, K>> {
    const result = await runQueries(namedSql, source);
    const names = Object.keys(namedSql) as K[];
    return Object.fromEntries(names.map(name =>
      [name, result[name].map(row => projections[name](row))])) as Pick<RowMap, K>;
  }
  if (action === 'vehicles') {
    return query({ vehicles: `SELECT id, coalesce(nullif(name,''), model, 'Tesla') AS name, model
      FROM cars ORDER BY display_priority ASC, id` });
  }
  const car = integer(raw.car, 'car', 1, 2147483647);
  if (action === 'overview') {
    const to = Date.now();
    const from = to - DAY;
    const { overview: [snapshot], stateHistory: intervals } = await query({
      overview: overview(car), stateHistory: stateHistory(car, from, to)
    });
    return { ...snapshot, stateHistory: {from, to, intervals} };
  }
  if (action === 'drive' || action === 'charge') {
    const id = integer(raw.id, 'id', 1, 2147483647);
    if (action === 'drive') {
      const { drive, positions: points } = await query({
        drive: driveRows(car, 'id = ' + id), positions: positions(car, { id }, false)
      });
      return { drive: requireRecord(drive[0], '行程'), positions: points };
    }
    const { charge, points } = await query({
      charge: chargeRows(car, 'id = ' + id), points: chargePoints(car, { id })
    });
    return { charge: requireRecord(charge[0], '充电记录'), points };
  }
  if (action === 'battery') {
    const { battery, latest } = await query({ battery: batterySessions(car), latest: batteryRange(car) });
    const { current = null, reference = null, samples = 0, lastSample = null } = battery[0] ?? {};
    const health = current != null && reference != null && reference > 0 ? current / reference * 100 : null;
    const trend = battery.flatMap(({ time, capacity, odometer }) =>
      time != null && capacity != null ? [{ time, capacity, odometer }] : []);
    const sample = latest[0];
    const range = sample ? estimatedFullRange(sample) : null;
    return { current, reference, health, samples, lastSample, range, trend };
  }
  const range = readRange(raw, action);
  const interval = between('start_date', range.from, range.to);
  if (action === 'drives' || action === 'chargeList') {
    const page = integer(raw.page ?? 1, 'page', 1, 10000000);
    const paging = 'LIMIT ' + (PAGE_SIZE + 1) + ' OFFSET ' + (page - 1) * PAGE_SIZE;
    if (action === 'drives') {
      const { drives } = await query({ drives: driveRows(car, interval, paging) });
      return { drives: drives.slice(0, PAGE_SIZE), hasMore: drives.length > PAGE_SIZE, page };
    }
    const { charges } = await query({ charges: chargeRows(car, interval, paging) });
    return { charges: charges.slice(0, PAGE_SIZE), hasMore: charges.length > PAGE_SIZE, page };
  }
  if (action === 'chargeStats') {
    const { totals: rows } = await query({ totals: chargeTotals(car, interval) });
    const totals = { total: 0, ac: 0, dc: 0, unknown: 0 };
    for (const { mode, energy } of rows) {
      totals[mode] += energy;
      totals.total += energy;
    }
    return { totals };
  }
  if (action === 'positions' || action === 'trip') {
    if (action === 'positions' || range.to - range.from > 2 * DAY) {
      return query({ positions: positions(car, range, true) });
    }
    return query({
      positions: positions(car, range, false), drives: driveRows(car, interval),
      charges: chargeRows(car, interval), chargePoints: chargePoints(car, range)
    });
  }
  if (action === 'stats') {
    const zone = raw.timezone ?? 'UTC';
    if (!/^[A-Za-z0-9_+/.-]+$/.test(zone)) throw new DataError(400,'统计时区无效');
    const midnight = `date_trunc('day', (d.start_date AT TIME ZONE 'UTC') AT TIME ZONE '${zone}') AT TIME ZONE '${zone}'`;
    const { days } = await query({ days: `SELECT ${millis(midnight)} AS time,
      count(*) AS drives, sum(d.duration_min) AS duration, sum(d.distance) AS distance,
      sum(greatest(d.start_ideal_range_km - d.end_ideal_range_km, 0) * c.efficiency) AS energy
      FROM drives d JOIN cars c ON c.id = d.car_id
      WHERE d.car_id = ${car} AND d.end_date IS NOT NULL AND ${interval}
      GROUP BY 1 ORDER BY 1` });
    const sums = { distance: 0, duration: 0, drives: 0, energy: 0 };
    for (const row of days) {
      for (const key of ['distance', 'duration', 'drives', 'energy'] as const) sums[key] += row[key] ?? 0;
    }
    return { ...sums, days };
  }
  if (action === 'updates') {
    return query({ updates: `SELECT ${millis('start_date')} AS time, version,
      extract(epoch from end_date - start_date) / 60 AS duration FROM updates
      WHERE car_id = ${car} AND ${interval} ORDER BY start_date DESC` });
  }
  throw new DataError(400, '未知查询');
}
