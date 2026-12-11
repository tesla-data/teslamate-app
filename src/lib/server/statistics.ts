import { latLngToCell } from 'h3-js';
import type { GrafanaSource, Point } from '../types.ts';
import { connectGrafana, DataError, type GrafanaRow } from './grafana.ts';
import { between, chargerMode, chargeRows, dateAt, driveRows, micros, overlap } from './queries.ts';
import { projections, type RowMap } from './rows.ts';

type Range = {from:number; to:number};
type Cursor = {micros:number; id:number};
const PAGE_SIZE = 8192;
const FOOTPRINT_BUCKET_SECONDS = 20;

function periodRows(car: number, zone: string, range: Range, grain: 'day' | 'month') {
  const bucket = (date: string) => `date_trunc('${grain}', (${date} AT TIME ZONE 'UTC') AT TIME ZONE '${zone}')`;
  // A session belongs to its start period. Later periods it touches remain navigable
  // without counting the session again in the calendar summaries.
  return `WITH sessions AS (
    SELECT d.start_date, d.end_date, 'drive' AS kind, d.distance, d.duration_min AS duration, NULL::numeric AS added,
      d.outside_temp_avg, CASE WHEN d.distance > 0 AND c.efficiency > 0
        AND d.start_ideal_range_km IS NOT NULL AND d.end_ideal_range_km IS NOT NULL
        THEN (d.start_ideal_range_km - d.end_ideal_range_km) * c.efficiency END AS energy
    FROM drives d JOIN cars c ON c.id = d.car_id WHERE d.car_id = ${car} AND ${overlap(range)}
    UNION ALL
    SELECT start_date, end_date, 'charge', NULL, NULL, charge_energy_added, outside_temp_avg, NULL
    FROM charging_processes WHERE car_id = ${car} AND ${overlap(range)}
  ), activity AS (
    SELECT s.*, period, period = ${bucket('s.start_date')} AND ${between('s.start_date', range.from, range.to)} AS starts
    FROM sessions s CROSS JOIN LATERAL generate_series(
      ${bucket(`greatest(s.start_date, ${dateAt(range.from)})`)},
      ${bucket(`least(s.end_date, ${dateAt(range.to)} - interval '1 microsecond')`)},
      interval '1 ${grain}') AS periods(period)
  ) SELECT to_char(activity.period, '${grain === 'month' ? 'YYYY-MM' : 'YYYY-MM-DD'}') AS period,
    coalesce(sum(distance) FILTER (WHERE starts), 0) AS distance,
    coalesce(sum(duration) FILTER (WHERE starts), 0) AS duration,
    count(*) FILTER (WHERE starts AND kind = 'drive') AS drives,
    count(*) FILTER (WHERE starts AND kind = 'charge') AS charges,
    CASE WHEN count(*) FILTER (WHERE starts AND kind = 'charge') = 0 THEN 0
         ELSE sum(added) FILTER (WHERE starts) END AS "chargeEnergy",
    1000 * sum(energy) FILTER (WHERE starts) / nullif(sum(distance) FILTER (WHERE starts AND energy IS NOT NULL), 0) AS "whPerKm",
    avg(outside_temp_avg) FILTER (WHERE starts) AS "averageOutsideTemperature"
  FROM activity GROUP BY activity.period ORDER BY activity.period DESC`;
}

function markerRows(car: number, range: Range, includeMode: boolean) {
  function endpoint(kind: 'start' | 'end' | 'charge') {
    const charge = kind === 'charge';
    const prefix = charge ? '' : kind + '_';
    const stamp = kind === 'end' ? 's.end_date' : 's.start_date';
    const label = {start:'行程起点', end:'行程终点', charge:'充电地点'}[kind];
    return `SELECT '${kind}' AS kind, s.id, floor(extract(epoch FROM ${stamp}) * 1000)::bigint AS time,
      p.latitude AS lat, p.longitude AS lon, coalesce(g.name, a.name, a.road, a.city, '${label}') AS label,
      ${charge && includeMode ? "coalesce(charger.mode, 'unknown')" : 'NULL::text'} AS mode
      FROM ${charge ? 'charging_processes' : 'drives'} s JOIN positions p ON p.id = s.${prefix}position_id
      LEFT JOIN geofences g ON g.id = s.${prefix}geofence_id LEFT JOIN addresses a ON a.id = s.${prefix}address_id
      ${charge && includeMode ? chargerMode('s.id') : ''}
      WHERE s.car_id = ${car} AND s.end_date IS NOT NULL AND ${between(stamp, range.from, range.to)}
        AND p.latitude BETWEEN -90 AND 90 AND p.longitude BETWEEN -180 AND 180`;
  }
  return [endpoint('start'),endpoint('end'),endpoint('charge')].join(' UNION ALL ') + ' ORDER BY time, id, kind';
}

const validCoordinates = 'latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180';

function driveObservations(car: number, {from,to}: Range, cursor?: Cursor) {
  const after = cursor ? `AND (date, id) > (timestamp 'epoch' + interval '${cursor.micros} microseconds', ${cursor.id})` : '';
  // Count the bounded lookahead so a smaller Grafana row limit cannot masquerade as EOF.
  return `SELECT id, ${micros('date')} AS micros, lat, lon, "driveId", count(*) over () AS available
    FROM (
      SELECT id, date, latitude AS lat, longitude AS lon, drive_id AS "driveId"
      FROM positions WHERE car_id = ${car} AND ${between('date',from,to)} ${after}
        AND ideal_battery_range_km IS NOT NULL AND ${validCoordinates} AND drive_id IS NOT NULL
      ORDER BY date, id LIMIT ${PAGE_SIZE + 1}
    ) observations ORDER BY date, id LIMIT ${PAGE_SIZE}`;
}

function footprintRows(car: number, {from,to}: Range) {
  // Pack up to 32 days of compact buckets into a single Grafana row. This
  // avoids recomputing the monthly GROUP BY for each Grafana result page.
  return `WITH buckets AS (
    SELECT floor(extract(epoch FROM date) / ${FOOTPRINT_BUCKET_SECONDS})::bigint AS bucket,
      ${micros('min(date)')} AS first_micros, ${micros('max(date)')} AS micros, avg(latitude) AS lat,
      avg(longitude) + CASE WHEN max(longitude) - min(longitude) > 180
        THEN 360.0 * count(*) FILTER (WHERE longitude < 0) / count(*) ELSE 0 END AS lon
    FROM positions WHERE car_id = ${car} AND ${between('date',from,to)}
      AND ideal_battery_range_km IS NOT NULL AND ${validCoordinates}
    GROUP BY 1
  ) SELECT coalesce(json_agg(json_build_array(first_micros, micros, lat::double precision,
    (CASE WHEN lon > 180 THEN lon - 360 ELSE lon END)::double precision) ORDER BY bucket), '[]'::json)::text AS records
  FROM buckets`;
}

function footprintTotalsRows(car: number, {from,to}: Range) {
  const sessions = `car_id = ${car} AND end_date IS NOT NULL AND ${between('start_date',from,to)}`;
  return `SELECT (SELECT coalesce(sum(distance), 0) FROM drives WHERE ${sessions}) AS distance,
    (SELECT count(*) FROM charging_processes WHERE ${sessions}) AS charges`;
}

// Small record sets travel as a single table field so Grafana cannot truncate a
// month of markers or a calendar independently of the paginated GPS observations.
function records(sql: string) {
  return `SELECT coalesce(json_agg(r), '[]'::json)::text AS records FROM (${sql}) r`;
}
function readRecords(tables: Record<string,GrafanaRow[]>, key: string): unknown[] {
  const raw = tables[key][0]?.records;
  let parsed: unknown;
  try { parsed = typeof raw === 'string' ? JSON.parse(raw) : null; } catch { parsed = null; }
  if (!Array.isArray(parsed)) throw new DataError(502, 'Grafana 统计记录格式无效');
  return parsed;
}
function unpack<K extends 'periods' | 'markers' | 'drives' | 'charges'>(tables: Record<string,GrafanaRow[]>, key: K, table: string = key): RowMap[K] {
  return readRecords(tables,table).map(row => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw new DataError(502, 'Grafana 统计记录格式无效');
    return projections[key](row as GrafanaRow);
  }) as RowMap[K];
}
function footprint(tables: Record<string,GrafanaRow[]>) {
  const cells = new Map<string,{cell:string;firstTime:number;time:number}>();
  for (const row of readRecords(tables,'buckets')) {
    if (!Array.isArray(row) || row.length !== 4 || !Number.isSafeInteger(row[0]) ||
        !Number.isSafeInteger(row[1]) || !Number.isFinite(row[2]) || !Number.isFinite(row[3])) throw new DataError(502, 'Grafana 足迹坐标格式无效');
    const [firstMicros,micros,lat,lon] = row;
    const cell = latLngToCell(lat,lon,8);
    const time = Math.floor(micros / 1000);
    const firstTime = Math.floor(firstMicros / 1000);
    const previous = cells.get(cell);
    cells.set(cell,{cell,firstTime:Math.min(firstTime,previous?.firstTime ?? firstTime),time:Math.max(time,previous?.time ?? time)});
  }
  return {cells:Array.from(cells.values()), markers:unpack(tables,'markers'),
    totals:projections.footprintTotals(tables.footprintTotals[0] ?? {})};
}

type StatsAction = 'statsArchive' | 'statsArchiveAccess' | 'statsMonths' | 'statsMonth' | 'statsMonthDays' | 'statsMonthFootprint' | 'statsFootprintTotals' | 'statsDay';

export async function statistics(action: StatsAction, car: number, range: Range, zone: string, source: GrafanaSource) {
  const query = await connectGrafana(source);
  if (action === 'statsArchiveAccess') {
    await query({access:periodRows(car,zone,range,'day') + ' LIMIT 0'});
    return {ok:true} as const;
  }
  if (action === 'statsArchive') {
    const rows = await query({months:records(periodRows(car,zone,range,'month')),days:records(periodRows(car,zone,range,'day'))});
    return {months:unpack(rows,'periods','months'),days:unpack(rows,'periods','days')};
  }
  const periods = () => records(periodRows(car,zone,range,action === 'statsMonths' ? 'month' : 'day'));
  if (action === 'statsMonths' || action === 'statsMonthDays') {
    const rows = await query({periods:periods()});
    const stats = unpack(rows,'periods');
    return action === 'statsMonths' ? {months:stats} : {days:stats};
  }
  if (action === 'statsFootprintTotals') {
    const rows = await query({footprintTotals:footprintTotalsRows(car,range)});
    return projections.footprintTotals(rows.footprintTotals[0] ?? {});
  }
  const markers = records(markerRows(car,range,action !== 'statsDay'));
  if (action !== 'statsDay') {
    const map = {markers,buckets:footprintRows(car,range),footprintTotals:footprintTotalsRows(car,range)};
    if (action === 'statsMonthFootprint') return footprint(await query(map));
    const rows = await query({periods:periods(),...map});
    return {days:unpack(rows,'periods'),...footprint(rows)};
  }
  const result = await query({
    drives:records(driveRows(car,overlap(range))), charges:records(chargeRows(car,overlap(range))),
    markers, observations:driveObservations(car,range)
  });
  const positions: Point[] = [];
  let page = result.observations;
  let cursor: Cursor | undefined;
  while (page.length > 0) {
    let available = 0;
    for (const row of page) {
      const observation = projections.observations(row);
      const {lat,lon,id,micros,driveId} = observation;
      if (!Number.isSafeInteger(id) || !Number.isSafeInteger(micros) ||
          (cursor && (micros < cursor.micros || (micros === cursor.micros && id <= cursor.id)))) {
        throw new DataError(502, 'Grafana 位置分页游标无效');
      }
      cursor = {id,micros};
      available = observation.available;
      if (driveId != null) positions.push({time:Math.floor(micros / 1000),lat,lon,driveId});
    }
    if (page.length >= available) break;
    page = (await query({observations:driveObservations(car,range,cursor)})).observations;
  }
  return {positions, drives:unpack(result,'drives'), charges:unpack(result,'charges'), markers:unpack(result,'markers')};
}
