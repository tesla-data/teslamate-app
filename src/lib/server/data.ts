import { DataError, runQueries } from './grafana.ts';
import { historicalBatteryEstimates, summarizeBattery } from './battery.ts';
import { projections, type RowMap } from './rows.ts';
import { statistics } from './statistics.ts';
import type { DataMap, DataParams, GrafanaSource } from '../types.ts';
import {
  batteryRange, batterySessions, between, chargeAddresses, chargeDetail, chargeHistory, chargePoints, chargeRows, driveDetail, driveHistoryRows, driveRows,
  millis, overlap, overview, positions, stateHistory, updateHistory
} from './queries.ts';

const DAY = 86400000;
const DRIVE_PAGE_SIZE = 20;
const maxTime = 253402300799999;

type UpdateRow = RowMap['updates'][number] & {version: string};
export type QueryMap = Omit<DataMap, 'charges'> & {
  statsArchive: DataMap['statsMonths'] & DataMap['statsMonthDays'];
  statsArchiveAccess: {ok:true};
  statsFootprintAccess: {ok:true};
  statsFootprintTotals: DataMap['statsMonthFootprint']['totals'];
  batteryDelta: Pick<RowMap, 'battery' | 'latest'>;
  chargeDelta: Pick<RowMap, 'chargeDelta'> & Partial<Pick<RowMap, 'chargeAddresses'>>;
  updateDelta: {updates: UpdateRow[]};
};
export type QueryAction = keyof QueryMap;
export type QueryParams = DataParams & {missingAddressIds?: number[]};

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
  const explicit = ['positions', 'trip', 'statsMonth', 'statsMonthDays', 'statsMonthFootprint', 'statsFootprintTotals', 'statsDay'].includes(action);
  const from = integer(raw.from ?? (explicit ? undefined : 0), 'from', 0, maxTime);
  const to = integer(raw.to ?? (explicit ? undefined : now), 'to', 1, maxTime);
  if (to <= from) throw new DataError(400, '结束时间须晚于开始时间');
  return { from, to };
}

function requireRecord<T>(row: T | undefined, label: string): T {
  if (!row) throw new DataError(404, label + '不存在');
  return row;
}

function validUpdates(rows: RowMap['updates']): UpdateRow[] {
  return rows.flatMap(record => {
    const version = record.version?.trim().split(/\s+/, 1)[0];
    return version ? [{...record, version}] : [];
  });
}

export function queryData<A extends QueryAction>(action: A, raw: QueryParams, source: GrafanaSource): Promise<QueryMap[A]>;
export async function queryData(action: QueryAction, raw: QueryParams, source: GrafanaSource): Promise<QueryMap[QueryAction]> {
  async function query<K extends keyof RowMap>(namedSql: Record<K, string>): Promise<Pick<RowMap, K>> {
    const result = await runQueries(namedSql, source);
    const names = Object.keys(namedSql) as K[];
    return Object.fromEntries(names.map(name =>
      [name, result[name].map(row => projections[name](row))])) as Pick<RowMap, K>;
  }
  if (action === 'vehicles') {
    return query({ vehicles: `SELECT id, coalesce(nullif(name,''), model, 'Tesla') AS name, model,
      CASE WHEN efficiency > 0 THEN efficiency * 1000 END AS "ratedWhPerKm"
      FROM cars ORDER BY display_priority ASC, id` });
  }
  const car = integer(raw.car, 'car', 1, 2147483647);
  if (action === 'footprintStart') {
    const {footprintStart} = await query({footprintStart:`SELECT ${millis('least(first_position,first_drive,first_charge)')} AS time,
      ${millis('greatest(last_position,last_drive,last_charge)')} AS "endTime"
      FROM (SELECT min(date) AS first_position, max(date) AS last_position FROM positions WHERE car_id = ${car}
        AND ideal_battery_range_km IS NOT NULL AND latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180) p
      CROSS JOIN (SELECT min(start_date) AS first_drive, max(start_date) AS last_drive FROM drives
        WHERE car_id = ${car} AND end_date IS NOT NULL) d
      CROSS JOIN (SELECT min(start_date) AS first_charge, max(start_date) AS last_charge FROM charging_processes
        WHERE car_id = ${car} AND end_date IS NOT NULL) c`});
    return {time:footprintStart[0]?.time ?? null, endTime:footprintStart[0]?.endTime ?? null};
  }
  if (action === 'statsFootprintAccess') {
    await runQueries({
      positionsAccess:'SELECT latitude, longitude, date, ideal_battery_range_km FROM positions LIMIT 0',
      drivesAccess:'SELECT car_id, start_date, end_date, distance FROM drives LIMIT 0',
      chargesAccess:'SELECT car_id, start_date, end_date FROM charging_processes LIMIT 0'
    }, source);
    return {ok:true};
  }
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
        drive: driveDetail(car, id), positions: positions(car, { id }, false)
      });
      return { drive: requireRecord(drive[0], '行程'), positions: points };
    }
    const { charge, points } = await query({
      charge: chargeDetail(car, id), points: chargePoints(car, { id })
    });
    return { charge: requireRecord(charge[0], '充电记录'), points };
  }
  if (action === 'battery' || action === 'batteryDelta' || action === 'chargeDelta') {
    const cursor = action !== 'battery' && raw.from != null ? {
      endMicros: integer(raw.from, 'from', 0, Number.MAX_SAFE_INTEGER),
      id: integer(raw.id, 'id', 1, 2147483647)
    } : undefined;
    if (action === 'chargeDelta') {
      const chargeDelta = chargeHistory(car, cursor);
      if (!raw.missingAddressIds?.length) return query({chargeDelta});
      const ids = raw.missingAddressIds.map(id => integer(id, 'id', 1, 2147483647));
      return query({chargeDelta, chargeAddresses:chargeAddresses(car, ids)});
    }
    const delta = await query({ battery: batterySessions(car, cursor), latest: batteryRange(car) });
    return action === 'batteryDelta' ? delta : summarizeBattery(delta.battery, delta.latest[0]);
  }
  if (action === 'updateDelta') {
    const cursor = raw.from == null ? undefined : {
      startMicros: integer(raw.from, 'from', 0, Number.MAX_SAFE_INTEGER),
      id: integer(raw.id, 'id', 1, 2147483647)
    };
    const {updates} = await query({updates: updateHistory(car, readRange({to:raw.to}, action), cursor)});
    return {updates:validUpdates(updates)};
  }
  if (action === 'drives') {
    const page = integer(raw.page ?? 1, 'page', 1, 10000000);
    const zone = raw.timezone ?? 'UTC';
    if (!/^[A-Za-z0-9_+/.-]+$/.test(zone)) throw new DataError(400,'统计时区无效');
    const conditions: string[] = [];
    if (raw.from != null || raw.to != null) {
      const {from, to} = readRange(raw, action);
      conditions.push(between('start_date', from, to));
    }
    if (raw.before != null) {
      const before = integer(raw.before, 'before', 1, Number.MAX_SAFE_INTEGER);
      const id = integer(raw.id, 'id', 1, 2147483647);
      conditions.push(`(start_date, id) < (timestamp 'epoch' + interval '${before} microseconds', ${id})`);
    }
    const offset = raw.before == null && page > 1 ? ' OFFSET ' + (page - 1) * DRIVE_PAGE_SIZE : '';
    const {driveHistory: drives} = await query({
      driveHistory: driveHistoryRows(car, conditions.join(' AND ') || 'true', 'LIMIT ' + (DRIVE_PAGE_SIZE + 1) + offset, zone)
    });
    const hasMore = drives.length > DRIVE_PAGE_SIZE;
    const last = drives[DRIVE_PAGE_SIZE - 1];
    return {drives: drives.slice(0, DRIVE_PAGE_SIZE).map(({startMicros, ...drive}) => drive), hasMore, page,
      ...(hasMore && last ? {next: {before: last.startMicros, id: last.id}} : {})};
  }
  const range = readRange(raw, action);
  if (action === 'statsArchive' || action === 'statsArchiveAccess' || action === 'statsMonths' || action === 'statsMonth' || action === 'statsMonthDays' ||
      action === 'statsMonthFootprint' || action === 'statsFootprintTotals' || action === 'statsDay') {
    if (['statsMonth', 'statsMonthDays', 'statsMonthFootprint', 'statsFootprintTotals'].includes(action) && range.to - range.from > 32 * DAY) {
      throw new DataError(400,'月度统计的时间范围不能超过 32 天');
    }
    const zone = raw.timezone ?? 'UTC';
    if (!/^[A-Za-z0-9_+/.-]+$/.test(zone)) throw new DataError(400,'统计时区无效');
    return statistics(action, car, range, zone, source);
  }
  const interval = between('start_date', range.from, range.to);
  if (action === 'positions' || action === 'trip') {
    if (action === 'positions' || range.to - range.from > 2 * DAY) {
      return query({ positions: positions(car, range, true) });
    }
    return query({
      positions: positions(car, range, false), drives: driveRows(car, overlap(range)),
      charges: chargeRows(car, overlap(range)), chargePoints: chargePoints(car, range)
    });
  }
  if (action === 'stats') {
    const zone = raw.timezone ?? 'UTC';
    if (!/^[A-Za-z0-9_+/.-]+$/.test(zone)) throw new DataError(400,'统计时区无效');
    const midnight = `date_trunc('day', (d.start_date AT TIME ZONE 'UTC') AT TIME ZONE '${zone}') AT TIME ZONE '${zone}'`;
    const { days } = await query({ days: `SELECT ${millis(midnight)} AS time,
      count(*) AS drives, sum(d.duration_min) AS duration, sum(d.distance) AS distance,
      sum((d.start_ideal_range_km - d.end_ideal_range_km) * c.efficiency) AS energy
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
    const {updates, battery} = await query({updates: updateHistory(car, range), battery: batterySessions(car, undefined, range.to)});
    const versions = validUpdates(updates);
    const estimates = historicalBatteryEstimates(battery, versions.map(update => update.startMicros), versions[0]?.efficiency);
    return {updates: versions.map(({startMicros, efficiency, ...update}, index) => ({...update, ...estimates[index]}))};
  }
  throw new DataError(400, '未知查询');
}
