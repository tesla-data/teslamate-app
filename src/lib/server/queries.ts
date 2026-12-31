import type { SessionCursor } from './session-cursor.ts';

// All interpolated IDs, epochs and page numbers originate in data.ts's integer validators.
type Interval = { from: number; to: number };
type Selection = { id: number } | Interval;
export const millis = (field: string) => `(extract(epoch from ${field}) * 1000)::bigint`;
export const micros = (field: string) => `(extract(epoch from ${field}) * 1000000)::bigint`;
export const dateAt = (ms: number) => `(to_timestamp(${ms} / 1000.0) AT TIME ZONE 'UTC')`;
export const between = (field: string, from: number, to: number) =>
  `${field} >= ${dateAt(from)} AND ${field} < ${dateAt(to)}`;
export const overlap = ({from,to}: Interval) =>
  `end_date >= ${dateAt(from)} AND start_date < ${dateAt(to)}`;

export function driveRows(car: number, condition: string, paging = '', extraColumns = '', extraJoins = '') {
  // Limit the driving rows before looking up labels, leave positions out of the list query.
  return `SELECT d.id, ${millis('d.start_date')} AS start, ${millis('d.end_date')} AS "end",
    d.distance, d.duration_min AS duration, d.speed_max AS "maxSpeed", d.power_max AS "maxPower",
    CASE WHEN c.efficiency > 0 AND d.start_ideal_range_km IS NOT NULL AND d.end_ideal_range_km IS NOT NULL
      THEN (d.start_ideal_range_km - d.end_ideal_range_km) * c.efficiency END AS energy,
    coalesce(g1.name, a1.name, a1.road, a1.city) AS "from",
    coalesce(g2.name, a2.name, a2.road, a2.city) AS "to"${extraColumns}
    FROM (SELECT * FROM drives WHERE car_id = ${car} AND end_date IS NOT NULL AND ${condition}
          ORDER BY start_date DESC, id DESC ${paging}) d
    LEFT JOIN cars c ON c.id = d.car_id
    LEFT JOIN geofences g1 ON g1.id = d.start_geofence_id
    LEFT JOIN geofences g2 ON g2.id = d.end_geofence_id
    LEFT JOIN addresses a1 ON a1.id = d.start_address_id
    LEFT JOIN addresses a2 ON a2.id = d.end_address_id
    ${extraJoins}
    ORDER BY d.start_date DESC, d.id DESC`;
}

export function driveDetail(car: number, id: number) {
  return driveRows(car, `id = ${id}`, '', `,
    d.distance * 3600 / nullif(coalesce(nullif(d.duration_min, 0) * 60, extract(epoch FROM d.end_date - d.start_date)), 0) AS "averageSpeed",
    start_position.battery_level AS "startSoc", end_position.battery_level AS "endSoc",
    d.start_rated_range_km AS "startRatedRange", d.end_rated_range_km AS "endRatedRange",
    d.start_km AS "startOdometer", d.end_km AS "endOdometer"`,
    `LEFT JOIN positions start_position ON start_position.id = d.start_position_id
    LEFT JOIN positions end_position ON end_position.id = d.end_position_id`);
}

export function driveHistoryRows(car: number, condition: string, paging: string, zone: string) {
  // Read each session table once for the page's calendar span, including the
  // complete first and last local days even when the page ends mid-day.
  return `WITH recent AS (
    ${driveRows(car, condition, paging, ', d.start_date, ' + micros('d.start_date') + ' AS "startMicros"')}
  ), dated AS (
    SELECT recent.*, ((start_date AT TIME ZONE 'UTC') AT TIME ZONE '${zone}')::date AS local_day FROM recent
  ), page_days AS (
    SELECT DISTINCT local_day, (local_day::timestamp AT TIME ZONE '${zone}') AT TIME ZONE 'UTC' AS utc_start,
      ((local_day + 1)::timestamp AT TIME ZONE '${zone}') AT TIME ZONE 'UTC' AS utc_end FROM dated
  ), bounds AS (
    SELECT min(utc_start) AS utc_start, max(utc_end) AS utc_end FROM page_days
  ), sessions AS MATERIALIZED (
    SELECT d.start_date, d.distance, d.outside_temp_avg,
      CASE WHEN d.distance > 0 AND c.efficiency > 0
        AND d.start_ideal_range_km IS NOT NULL AND d.end_ideal_range_km IS NOT NULL
        THEN (d.start_ideal_range_km - d.end_ideal_range_km) * c.efficiency END AS energy
    FROM drives d JOIN cars c ON c.id = d.car_id CROSS JOIN bounds
    WHERE d.car_id = ${car} AND d.end_date IS NOT NULL
      AND d.start_date >= bounds.utc_start AND d.start_date < bounds.utc_end
    UNION ALL
    SELECT start_date, NULL, outside_temp_avg, NULL
    FROM charging_processes CROSS JOIN bounds
    WHERE car_id = ${car} AND end_date IS NOT NULL
      AND start_date >= bounds.utc_start AND start_date < bounds.utc_end
  ), days AS (
    SELECT local_day, sum(distance) AS distance,
      1000 * sum(energy) / nullif(sum(distance) FILTER (WHERE energy IS NOT NULL), 0) AS wh_per_km,
      avg(outside_temp_avg) AS average_temperature
    FROM page_days LEFT JOIN sessions ON start_date >= utc_start AND start_date < utc_end
    GROUP BY local_day
  ) SELECT dated.*, to_char(dated.local_day, 'YYYY-MM-DD') AS day,
    days.distance AS "dayDistance", days.wh_per_km AS "dayWhPerKm", days.average_temperature AS "dayAverageOutsideTemperature"
  FROM dated JOIN days USING (local_day) ORDER BY dated.start_date DESC, dated.id DESC`;
}

export function chargerMode(sessionId: 'cp.id' | 's.id' = 'cp.id') {
  // Keep the LIMIT outside the session lookup: TeslaMate indexes the session
  // and date separately. A date-first scan can walk other cars' entire histories.
  return `LEFT JOIN LATERAL (
    SELECT CASE WHEN c.fast_charger_present THEN 'dc'
                WHEN c.fast_charger_present IS FALSE OR c.charger_phases > 0 THEN 'ac'
                WHEN c.charger_phases = 0 AND c.charger_power > 0 THEN 'dc' END AS mode
    FROM (
      SELECT id, date, fast_charger_present, charger_phases, charger_power
      FROM charges WHERE charging_process_id = ${sessionId}
        AND charger_power > 0 AND (fast_charger_present IS NOT NULL OR charger_phases IS NOT NULL)
      OFFSET 0
    ) c
    ORDER BY c.date, c.id LIMIT 1
  ) charger ON true`;
}

const chargeAddress = `coalesce(nullif(trim(g.name), ''), nullif(trim(a.name), ''),
    nullif(trim(a.road), ''), nullif(trim(a.city), ''))`;
const chargeAddressJoins = 'LEFT JOIN geofences g ON g.id = cp.geofence_id LEFT JOIN addresses a ON a.id = cp.address_id';

export function chargeAddresses(car: number, ids: number[]) {
  return `SELECT cp.id, ${chargeAddress} AS address
    FROM charging_processes cp ${chargeAddressJoins}
    WHERE cp.car_id = ${car} AND cp.end_date IS NOT NULL AND cp.id IN (${ids.join(', ')})`;
}

export function chargeRows(car: number, condition: string, extraColumns = '', extraJoins = '') {
  return `SELECT cp.id, ${millis('cp.start_date')} AS start, ${millis('cp.end_date')} AS "end",
    cp.charge_energy_added AS energy, cp.charge_energy_used AS "meterEnergy", cp.cost,
    cp.duration_min AS duration, cp.start_battery_level AS "startSoc", cp.end_battery_level AS "endSoc"${extraColumns},
    ${chargeAddress} AS address, coalesce(charger.mode,'unknown') AS mode
    FROM (SELECT * FROM charging_processes WHERE car_id = ${car} AND end_date IS NOT NULL AND ${condition}) cp
    ${chargeAddressJoins}
    ${extraJoins}
    ${chargerMode()} ORDER BY cp.start_date DESC, cp.id DESC`;
}

const chargeCoordinates = 'p.latitude AS lat, p.longitude AS lon';
const chargePosition = 'LEFT JOIN positions p ON p.id = cp.position_id';

export function chargeDetail(car: number, id: number) {
  return chargeRows(car, `id = ${id}`, `,
    cp.start_rated_range_km AS "startRatedRange", cp.end_rated_range_km AS "endRatedRange",
    cp.outside_temp_avg AS "averageOutsideTemperature", ${chargeCoordinates}`, chargePosition);
}

const afterSession = (cursor: SessionCursor) =>
  `(end_date, id) > (timestamp 'epoch' + interval '${cursor.endMicros} microseconds', ${cursor.id})`;

export interface UpdateCursor {startMicros: number; id: number}

export function chargeHistory(car: number, cursor?: SessionCursor) {
  // Fetch one coordinate pair by PK per session, including on a full history refresh.
  return chargeRows(car, cursor ? afterSession(cursor) : 'true',
    `, ${micros('cp.end_date')} AS "endMicros", ${chargeCoordinates}`,
    'LEFT JOIN LATERAL (SELECT latitude, longitude FROM positions WHERE id = cp.position_id LIMIT 1) p ON true');
}

export function positions(car: number, selection: Interval, mapOnly: boolean): string;
export function positions(car: number, selection: { id: number }, mapOnly: false): string;
export function positions(car: number, selection: Selection, mapOnly: boolean) {
  if (mapOnly) {
    if ('id' in selection) throw new TypeError('地图查询需要时间范围');
    const { from, to } = selection;
    // Aggregate a narrow key per time bucket before fetching coordinates. A hash
    // aggregate can scan the selected period without sorting all its position rows.
    const stride = Math.max(1, Math.ceil((to - from) / 10000));
    const scope = `car_id = ${car} AND drive_id IS NOT NULL AND ${between('date', from, to)}
      AND ideal_battery_range_km IS NOT NULL AND latitude IS NOT NULL AND longitude IS NOT NULL`;
    return `WITH chosen AS (
      SELECT min(id) AS id FROM positions WHERE ${scope}
        GROUP BY floor((extract(epoch FROM date) * 1000 - ${from}) / ${stride})
      UNION (SELECT id FROM positions WHERE ${scope} ORDER BY date DESC LIMIT 1)
      UNION (SELECT id FROM positions WHERE ${scope} ORDER BY date ASC LIMIT 1)
    ) SELECT ${millis('p.date')} AS time, p.latitude AS lat, p.longitude AS lon, p.drive_id AS "driveId"
      FROM chosen JOIN positions p ON p.id = chosen.id ORDER BY p.date`;
  }
  const scope = 'id' in selection ? `p.drive_id = ${selection.id}` :
    `${between('p.date', selection.from, selection.to)} AND p.ideal_battery_range_km IS NOT NULL`;
  return sampled(`SELECT ${millis('p.date')} AS time, p.latitude AS lat, p.longitude AS lon, p.drive_id AS "driveId",
    p.speed, p.power, p.battery_level AS soc, p.elevation, p.outside_temp AS temperature,
    p.rated_battery_range_km AS "ratedRange",
    CASE WHEN c.efficiency > 0 AND d.start_rated_range_km IS NOT NULL AND p.rated_battery_range_km IS NOT NULL
      THEN (d.start_rated_range_km - p.rated_battery_range_km) * c.efficiency END AS "ratedEnergy",
    CASE WHEN p.odometer >= d.start_km THEN p.odometer - d.start_km END AS distance,
    extract(epoch FROM p.date - d.start_date) AS "elapsedSeconds",
    CASE WHEN c.efficiency > 0 AND d.start_ideal_range_km IS NOT NULL AND p.ideal_battery_range_km IS NOT NULL
      THEN (d.start_ideal_range_km - p.ideal_battery_range_km) * c.efficiency END AS energy
    FROM positions p JOIN drives d ON d.id = p.drive_id JOIN cars c ON c.id = p.car_id
    WHERE p.car_id = ${car} AND p.drive_id IS NOT NULL AND ${scope}`, 14000);
}

function sampled(sql: string, budget: number) {
  return `WITH numbered AS (
    SELECT observations.*, row_number() over (order by time) AS rn, count(*) over () AS n
    FROM (${sql}) observations
  ) SELECT * FROM numbered
    WHERE rn = n OR (rn - 1) % greatest(ceil(n::numeric / ${budget})::bigint, 1) = 0
    ORDER BY rn`;
}

export function chargePoints(car: number, selection: Selection) {
  return sampled(`SELECT ${millis('c.date')} AS time, cp.id AS "chargeId", c.charger_power AS power,
    c.battery_level AS soc, c.charger_voltage AS voltage, c.charger_actual_current AS current,
    c.outside_temp AS temperature, c.rated_battery_range_km AS "ratedRange",
    c.charge_energy_added AS "energyAdded", CASE WHEN c.battery_heater_on OR c.battery_heater THEN 1 ELSE 0 END AS heating
    FROM charging_processes cp JOIN charges c ON c.charging_process_id = cp.id
    WHERE cp.car_id = ${car} AND ${'id' in selection ? 'cp.id = ' + selection.id : between('c.date', selection.from, selection.to)}`, 10000);
}

export function batterySessions(car: number, cursor?: SessionCursor, before?: number) {
  const boundary = cursor ? `AND ${afterSession(cursor)}` : '';
  const cutoff = before === undefined ? '' : `AND end_date < ${dateAt(before)}`;
  // OFFSET 0 keeps the session filter below the top-one sort, as in chargerMode.
  return `SELECT s.id, ${micros('s.end_date')} AS "endMicros",
    ${millis("date_trunc('day',s.end_date)")} AS time, s.charge_energy_added AS energy,
    CASE WHEN s.duration_min > 10 AND s.end_battery_level <= 95 THEN
      round((s.charge_energy_added / nullif(s.end_rated_range_km - s.start_rated_range_km, 0))::numeric, 3)
    END AS efficiency, r.rated_battery_range_km AS "ratedRange", r.usable_battery_level AS soc,
    (SELECT p.odometer FROM positions p WHERE p.id = s.position_id) AS odometer
    FROM charging_processes s LEFT JOIN LATERAL (
      SELECT rated_battery_range_km, usable_battery_level FROM (
        SELECT id, date, rated_battery_range_km, usable_battery_level FROM charges
        WHERE charging_process_id = s.id AND usable_battery_level > 0 AND rated_battery_range_km > 0
        OFFSET 0
      ) samples ORDER BY date DESC, id DESC LIMIT 1
    ) r ON true
    WHERE s.car_id = ${car} AND s.end_date IS NOT NULL AND s.charge_energy_added > 0 ${boundary} ${cutoff}`;
}

export function updateHistory(car: number, {from, to}: Interval, cursor?: UpdateCursor) {
  const until = dateAt(to);
  // Revisit the latest cached version so its usage can be refreshed or closed.
  const boundary = cursor ? `AND (start_date, id) >= (timestamp 'epoch' + interval '${cursor.startMicros} microseconds', ${cursor.id})` : '';
  return `WITH versions AS (
    SELECT id, start_date, end_date, version,
      lead(start_date) over (ORDER BY start_date, id) AS next_update
    FROM updates WHERE car_id = ${car} AND end_date IS NOT NULL AND version ~ '[^[:space:]]' ${boundary}
  ), usage AS (
    SELECT *, least(coalesce(next_update, ${until}), ${until}) AS usage_end
    FROM versions WHERE ${between('start_date', from, to)}
  ) SELECT u.id, ${millis('u.start_date')} AS time, ${micros('u.start_date')} AS "startMicros", u.version,
    greatest(extract(epoch FROM u.usage_end - u.end_date) / 60, 0) AS duration,
    reading.odometer, (SELECT efficiency FROM cars WHERE id = ${car}) AS efficiency,
    (SELECT count(*) FROM charging_processes cp WHERE cp.car_id = ${car} AND cp.end_date IS NOT NULL
      AND cp.start_date >= u.end_date AND cp.start_date < u.usage_end AND cp.end_date <= u.usage_end) AS charges
  FROM usage u LEFT JOIN LATERAL (
    SELECT odometer FROM positions WHERE car_id = ${car} AND date <= u.start_date
      AND ideal_battery_range_km IS NOT NULL AND odometer IS NOT NULL
    ORDER BY date DESC LIMIT 1
  ) reading ON true ORDER BY u.start_date DESC, u.id DESC`;
}

function latestReadings(car: number) {
  // TeslaMate indexes (car_id, date) for complete polled positions only.
  return `WITH latest_position AS (
    SELECT odometer, inside_temp, driver_temp_setting, date, coalesce(usable_battery_level,battery_level) AS soc,
      rated_battery_range_km AS range, outside_temp AS temperature FROM positions
    WHERE car_id = ${car} AND ideal_battery_range_km IS NOT NULL
    ORDER BY date DESC LIMIT 1
  ), latest_session AS (
    SELECT id, start_date, end_date FROM charging_processes WHERE car_id = ${car} ORDER BY start_date DESC LIMIT 1
  ), latest_charge AS (
    SELECT sample.* FROM latest_session cp
    CROSS JOIN LATERAL (
      SELECT c.date, coalesce(c.usable_battery_level,c.battery_level) AS soc,
        c.rated_battery_range_km AS range, c.outside_temp AS temperature
      FROM charges c WHERE c.charging_process_id = cp.id AND c.date >= cp.start_date
      ORDER BY c.date DESC LIMIT 1
    ) sample
    WHERE cp.end_date IS NULL OR cp.end_date >= coalesce((SELECT date FROM latest_position), '-infinity'::timestamp)
  ), reading AS (
    SELECT date, soc, range, temperature FROM (
      SELECT date,soc,range,temperature FROM latest_position UNION ALL SELECT * FROM latest_charge
    ) observations ORDER BY date DESC LIMIT 1
  )`;
}

export function batteryRange(car: number) {
  return `${latestReadings(car)} SELECT car.efficiency, reading.soc, reading.range
    FROM cars car LEFT JOIN reading ON true WHERE car.id = ${car}`;
}

export function overview(car: number) {
  return `${latestReadings(car)}, latest_tire_pressure AS (
    SELECT tpms_pressure_fl AS "pressureFL", tpms_pressure_fr AS "pressureFR",
      tpms_pressure_rl AS "pressureRL", tpms_pressure_rr AS "pressureRR"
    FROM positions WHERE drive_id = (
      SELECT id FROM drives WHERE car_id = ${car} AND end_date IS NOT NULL AND distance > 1
      ORDER BY end_date DESC, id DESC LIMIT 1
    ) AND (tpms_pressure_fl IS NOT NULL OR tpms_pressure_fr IS NOT NULL
      OR tpms_pressure_rl IS NOT NULL OR tpms_pressure_rr IS NOT NULL)
    ORDER BY date DESC, id DESC LIMIT 1
  ) SELECT
    (SELECT state FROM states WHERE car_id = ${car} ORDER BY start_date DESC LIMIT 1) AS state,
    (SELECT version FROM updates WHERE car_id = ${car} AND end_date IS NOT NULL AND version IS NOT NULL
      ORDER BY start_date DESC, id DESC LIMIT 1) AS version,
    car.vin, car.trim_badging AS trim,
    (SELECT odometer FROM latest_position) AS odometer, ${millis('reading.date')} AS time,
    (SELECT driver_temp_setting FROM latest_position) AS "climateSetting",
    (SELECT inside_temp FROM latest_position) AS "insideTemperature",
    reading.soc, reading.range, reading.temperature, latest_tire_pressure.*
    FROM cars car LEFT JOIN reading ON true LEFT JOIN latest_tire_pressure ON true WHERE car.id = ${car}`;
}

export function stateHistory(car: number, from: number, to: number) {
  const sources = [
    ['states', 'state::text'], ['drives', "'driving'"],
    ['charging_processes', "'charging'"], ['updates', "'updating'"]
  ];
  // Fetch starts in the window and the last start before it in each source.
  const rows = sources.map(([table, state]) => `
    SELECT ${state} AS state, start_date, end_date FROM ${table}
      WHERE car_id = ${car} AND ${between('start_date', from, to)}
    UNION ALL
    (SELECT ${state} AS state, start_date, end_date FROM ${table}
      WHERE car_id = ${car} AND start_date < ${dateAt(from)}
      ORDER BY start_date DESC LIMIT 1)`).join(' UNION ALL ');
  return `SELECT state, ${millis(`greatest(start_date, ${dateAt(from)})`)} AS start,
    ${millis(`least(coalesce(end_date, ${dateAt(to)}), ${dateAt(to)})`)} AS "end"
    FROM (${rows}) history
    WHERE (end_date IS NULL OR end_date > greatest(start_date, ${dateAt(from)}))`;
}
