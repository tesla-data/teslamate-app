import assert from 'node:assert/strict';
import test from 'node:test';
import { queryData, type QueryAction } from '../src/lib/server/data.ts';
import { DataError, grafanaBaseUrl } from '../src/lib/server/grafana.ts';
import type { GrafanaSource, DataParams } from '../src/lib/types.ts';

test('Grafana base URLs support public, private, Docker and proxy networks', () => {
  for (const base of ['https://example.org/grafana', 'http://grafana:3000', 'http://192.168.1.2', 'https://198.18.0.101', 'http://[::1]:3000']) {
    assert.equal(grafanaBaseUrl(base + '/'), base);
  }
  for (const invalid of ['file:///tmp', 'https://user:password@example.org', 'https://example.org/?key=x', 'invalid']) {
    assert.throws(() => grafanaBaseUrl(invalid), {status:400});
  }
});

interface FixtureQuery { refId: string; datasource: { uid: string }; rawSql: string }
type FixtureRows = Record<string, unknown>[];
function fixture(tables: Record<string, FixtureRows | ((sql: string) => FixtureRows)> = {}) {
  const requests: FixtureQuery[] = [];
  const batches: FixtureQuery[][] = [];
  const source: GrafanaSource = {
    url: 'https://grafana.example/prefix', key: 'test-only',
    async fetch(url, init) {
      assert.equal(new Headers(init.headers).get('authorization'), 'Bearer test-only');
      assert.equal(init.redirect, 'manual');
      if (url.endsWith('/api/datasources')) return Response.json([{ name: 'TeslaMate', type: 'postgres', uid: 'custom' }]);
      assert.equal(url, 'https://grafana.example/prefix/api/ds/query');
      assert.equal(typeof init.body, 'string');
      const { queries }: { queries: FixtureQuery[] } = JSON.parse(String(init.body));
      batches.push(queries);
      const results: Record<string, unknown> = {};
      for (const q of queries) {
        requests.push(q);
        assert.equal(q.datasource.uid, 'custom');
        const table = tables[q.refId] ?? [];
        const rows = typeof table === 'function' ? table(q.rawSql) : table;
        const names = Object.keys(rows[0] ?? {});
        results[q.refId] = { frames: [{ schema: { fields: names.map(name => ({ name })) },
          data: { values: names.map(name => rows.map(row => row[name])) } }] };
      }
      return Response.json({results});
    }
  };
  return { source, requests, batches };
}

test('monthly history decodes charging-only months and uses the requested local calendar', async () => {
  const {source, requests} = fixture({periods:[{records:JSON.stringify([
    {period:'2026-02', distance:0, duration:0, drives:0, charges:2, chargeEnergy:'34.5', whPerKm:null, averageOutsideTemperature:'-2.5'}
  ])}]});
  const {months} = await queryData('statsMonths', {car:7, timezone:'Asia/Shanghai'}, source);
  assert.deepEqual(months, [{period:'2026-02', distance:0, duration:0, drives:0, charges:2, chargeEnergy:34.5, whPerKm:null,
    averageOutsideTemperature:-2.5}]);
  assert.match(requests[0].rawSql, /charging_processes/);
  assert.match(requests[0].rawSql, /AT TIME ZONE 'Asia\/Shanghai'/);
  assert.doesNotMatch(requests[0].rawSql, /\bpositions\b/i);
  assert.match(requests[0].rawSql, /d\.outside_temp_avg/);
  assert.match(requests[0].rawSql, /charge_energy_added, outside_temp_avg, NULL\s+FROM charging_processes/);
  assert.match(requests[0].rawSql, /avg\(outside_temp_avg\) FILTER \(WHERE starts\)/i);
});

test('statistics archive queries both calendar grains over the same closed interval', async () => {
  const row = {distance:5, duration:15, drives:1, charges:0};
  const {source,requests} = fixture({
    months:[{records:JSON.stringify([{...row,period:'2026-01'}])}],
    days:[{records:JSON.stringify([{...row,period:'2026-01-31'}])}]
  });
  const params = {car:7,from:0,to:Date.UTC(2026,1,1),timezone:'UTC'};
  const archive = await queryData('statsArchive',params,source);
  assert.equal(archive.months[0].period,'2026-01');
  assert.equal(archive.days[0].period,'2026-01-31');
  assert.equal(requests.length,2);
  for (const q of requests) {
    assert.ok(q.rawSql.includes('start_date < (to_timestamp(' + params.to + ' / 1000.0)'));
    assert.ok(q.rawSql.includes('end_date >= (to_timestamp(0 / 1000.0)'));
  }
  await queryData('statsArchiveAccess',params,source);
  assert.match(requests.at(-1)!.rawSql,/LIMIT 0$/);
});

test('month day summaries use local temperature buckets and keep zero distinct from missing readings', async () => {
  const {source, requests} = fixture({periods:[{records:JSON.stringify([
    {period:'2026-03-02', distance:0, duration:0, drives:0, charges:1, averageOutsideTemperature:'0'},
    {period:'2026-03-01', distance:2, duration:5, drives:1, charges:0}
  ])}]});
  const {days} = await queryData('statsMonthDays', {car:7, from:0, to:60000, timezone:'Asia/Shanghai'}, source);
  assert.deepEqual(days.map(row => row.averageOutsideTemperature), [0, null]);
  assert.match(requests[0].rawSql, /date_trunc\('day', \(s\.start_date AT TIME ZONE 'UTC'\) AT TIME ZONE 'Asia\/Shanghai'\)/i);
  assert.doesNotMatch(requests[0].rawSql, /\bpositions\b/i);
});

test('month lists avoid the positions query and footprints aggregate 20-second buckets in one Grafana response', async () => {
  const charge = {kind:'charge', id:12, time:2000, lat:37, lon:-122, label:'车库', mode:'ac'};
  const {source, requests} = fixture({
    periods:[{records:'[]'}], markers:[{records:JSON.stringify([charge])}],
    buckets:[{records:JSON.stringify([[6000000,18000123,37.77594,-122.41795],[40000000,47000000,37.77594,-122.41795]])}],
    footprintTotals:[{distance:'135.75',charges:'2'}]
  });
  const params = {car:7, from:0, to:60000, timezone:'UTC'};
  assert.deepEqual(await queryData('statsMonthDays', params, source), {days:[]});
  assert.deepEqual(requests.splice(0).map(query=>query.refId), ['periods']);

  const {cells, markers, totals} = await queryData('statsMonthFootprint', params, source);
  assert.deepEqual(markers, [charge]);
  assert.deepEqual(cells, [{cell:'8828308281fffff', firstTime:6000, time:47000}]);
  assert.deepEqual(totals, {distance:135.75,charges:2});
  assert.deepEqual(requests.map(query=>query.refId), ['markers','buckets','footprintTotals']);
  const sql = requests[1].rawSql;
  assert.match(sql, /floor\(extract\(epoch FROM date\) \/ 20\)/i);
  assert.match(sql, /avg\(latitude\)/i);
  assert.match(sql, /avg\(longitude\)/i);
  assert.match(sql, /AND ideal_battery_range_km IS NOT NULL/i);
  assert.match(sql, /max\(date\)/i);
  assert.match(sql, /json_agg\(json_build_array/i);
  assert.doesNotMatch(sql, /drive_id IS NOT NULL|LIMIT/i);
  const totalsSql = requests[2].rawSql;
  assert.match(totalsSql, /sum\(distance\).*FROM drives/);
  assert.match(totalsSql, /count\(\*\).*FROM charging_processes/);
  assert.equal(totalsSql.match(/car_id = 7 AND end_date IS NOT NULL AND start_date >= .* AND start_date < /g)?.length,2);
  assert.doesNotMatch(totalsSql, /positions|latitude|longitude/);
  assert.deepEqual(await queryData('statsFootprintTotals', params, source), totals);
  assert.deepEqual(requests.at(-1), requests[2]);
});

test('day detail uses indexed observations and includes records overlapping midnight', async () => {
  const marker = {kind:'end', id:9, time:1100, lat:0, lon:0, label:'车库'};
  const {source, requests} = fixture({
    observations:[{id:1,micros:1000999,lat:0,lon:0,driveId:9,available:2},{id:2,micros:1100000,lat:0,lon:0,driveId:9,available:2}],
    markers:[{records:JSON.stringify([marker])}],
    drives:[{records:'[{"id":9,"start":900,"end":1100,"distance":1,"duration":2,"energy":"0.15"}]'}], charges:[{records:'[]'}]
  });
  const day = await queryData('statsDay',{car:7,from:1000,to:2000},source);
  assert.deepEqual(day.positions, [{time:1000,lat:0,lon:0,driveId:9},{time:1100,lat:0,lon:0,driveId:9}]);
  assert.deepEqual(day.markers,[marker]);
  assert.equal(day.drives[0].start,900);
  assert.equal(day.drives[0].duration,2);
  assert.equal(day.drives[0].energy,0.15);
  assert.match(requests.find(q=>q.refId==='drives')!.rawSql, /\* c\.efficiency END AS energy/);
  const observationSql = requests.find(q=>q.refId==='observations')!.rawSql;
  assert.match(observationSql, /AND ideal_battery_range_km IS NOT NULL/i);
  assert.doesNotMatch(observationSql, /avg\(/i);
  for (const {rawSql} of requests.filter(q => q.refId === 'drives' || q.refId === 'charges')) {
    assert.match(rawSql, /end_date >=/);
    assert.match(rawSql, /start_date </);
  }
});

test('each live query discovers the current Grafana datasource', async () => {
  const paths: string[] = [];
  const source: GrafanaSource = {url:'https://overview.example',key:'a',async fetch(url) {
    paths.push(new URL(url).pathname);
    if (url.endsWith('/api/datasources')) return Response.json([{type:'postgres',name:'TeslaMate',uid:'custom'}]);
    return Response.json({results:{vehicles:{frames:[]},overview:{frames:[]},stateHistory:{frames:[]}}});
  }};
  await queryData('vehicles',{},source);
  await queryData('overview',{car:1},source);
  await queryData('overview',{car:1},{...source,key:'b'});
  assert.deepEqual(paths,['/api/datasources','/api/ds/query','/api/datasources','/api/ds/query','/api/datasources','/api/ds/query']);
});

test('vehicles return rated Wh/km from the existing cars query', async () => {
  const {source, requests} = fixture({vehicles: [
    {id: 1, name: 'Model 3', model: '3', ratedWhPerKm: '132.5'},
    {id: 2, name: 'Model Y', model: 'Y', ratedWhPerKm: null}
  ]});
  assert.deepEqual(await queryData('vehicles', {}, source), {vehicles: [
    {id: 1, name: 'Model 3', model: '3', ratedWhPerKm: 132.5},
    {id: 2, name: 'Model Y', model: 'Y', ratedWhPerKm: null}
  ]});
  assert.deepEqual(requests.map(query => query.refId), ['vehicles']);
  assert.match(requests[0].rawSql, /efficiency\s*\*\s*1000\s+END\s+AS\s+"ratedWhPerKm"\s+FROM\s+cars/i);
});

test('overview includes decoded state intervals from the last 24 hours', async () => {
  const {source, requests} = fixture({
    overview: [{state:'online', soc:72, climateSetting:'21.5', insideTemperature:'24', temperature:8,
      odometer:'23000.5', trim:'LR', version:'2026.8.1', vin:'5YJ3E1EA0KF123456'}],
    stateHistory: [{state:'charging', start:'1', end:'2'}]
  });
  const overview = await queryData('overview', {car:7}, source);
  assert.equal(overview.soc, 72);
  assert.deepEqual(
    [overview.climateSetting, overview.insideTemperature, overview.temperature, overview.odometer, overview.trim, overview.version, overview.vin],
    [21.5, 24, 8, 23000.5, 'LR', '2026.8.1', '5YJ3E1EA0KF123456']
  );
  assert.ok(overview.stateHistory);
  assert.equal(overview.stateHistory.to - overview.stateHistory.from, 86400000);
  assert.deepEqual(overview.stateHistory.intervals, [{state:'charging',start:1,end:2}]);
  assert.deepEqual(requests.map(q=>q.refId), ['overview','stateHistory']);
  assert.match(requests[1].rawSql, /start_date >= .* AND start_date < /);
});

test('overview identifies the Grafana request that timed out', async () => {
  for (const phase of ['/api/datasources','/api/ds/query']) {
    const source: GrafanaSource = {url:'https://timeout.example',key:'fixture',fetch:async url => url.endsWith(phase)
      ? new Response(null,{status:504})
      : Response.json([{type:'postgres',name:'TeslaMate',uid:'custom'}])};
    await assert.rejects(queryData('overview',{car:1},source), error=>error instanceof DataError && error.status===504 && error.message.includes(phase));
  }
});

test('exactly two days includes detailed series and one millisecond longer fetches only map columns', async () => {
  const full = fixture();
  const params = { car: 7, from: 0, to: 172800000 };
  const trip = await queryData('trip', params, full.source);
  assert.deepEqual(Object.keys(trip).sort(), ['chargePoints', 'charges', 'drives', 'positions']);
  assert.match(full.requests.find(q=>q.refId==='positions')!.rawSql, /AND p\.ideal_battery_range_km IS NOT NULL/i);
  for (const refId of ['drives','charges']) {
    assert.match(full.requests.find(q=>q.refId===refId)!.rawSql, /end_date >= .* AND start_date < /i);
  }
  const longer = fixture();
  await queryData('trip', {...params, to: params.to + 1}, longer.source);
  assert.deepEqual(longer.requests.map(q => q.refId), ['positions']);
  assert.doesNotMatch(longer.requests[0].rawSql, /speed|power|temperature|charging_processes/i);
  assert.equal([...longer.requests[0].rawSql.matchAll(/AND ideal_battery_range_km IS NOT NULL/gi)].length,3);
});

test('driving history returns twenty records, a precise cursor and full-day totals', async () => {
  const {source, requests} = fixture({driveHistory: Array.from({length: 21}, (_, offset) => ({
    id: 100 - offset, start: 1700000000000, end: 1700000010000, startMicros: 1700000000000001,
    day: '2023-11-15', dayDistance: '58.2', dayWhPerKm: '142.5',
    duration: '12', energy: offset === 1 ? 0 : offset === 2 ? null : '1.5', dayAverageOutsideTemperature: '3.5'
  }))});
  const result = await queryData('drives', {car: 1, timezone: 'Asia/Shanghai'}, source);
  assert.equal(result.drives.length, 20);
  assert.deepEqual(result.next, {before: 1700000000000001, id: 81});
  assert.deepEqual(result.drives.slice(0, 3).map(({duration, energy}) => [duration, energy]),
    [[12, 1.5], [12, 0], [12, null]]);
  assert.deepEqual(result.drives.map(({day, dayDistance, dayWhPerKm}) => [day, dayDistance, dayWhPerKm]),
    Array.from({length: 20}, () => ['2023-11-15', 58.2, 142.5]));
  assert.match(requests[0].rawSql, /LIMIT 21/);
  assert.match(requests[0].rawSql, /min\(utc_start\).*max\(utc_end\)/);
  assert.equal(result.drives[0].dayAverageOutsideTemperature, 3.5);
  assert.doesNotMatch(requests[0].rawSql, /\bpositions\b/i);
  assert.match(requests[0].rawSql, /avg\(outside_temp_avg\)/i);
  assert.match(requests[0].rawSql, /outside_temp_avg, NULL\s+FROM charging_processes/);
  assert.match(requests[0].rawSql, /\* c\.efficiency END AS energy/);
  assert.match(requests[0].rawSql, /AT TIME ZONE 'Asia\/Shanghai'/);
  assert.doesNotMatch(requests[0].rawSql, /WHERE car_id = 1 AND end_date IS NOT NULL AND start_date >=/);
  await queryData('drives', {car: 1, page: 2, ...result.next}, source);
  assert.match(requests[1].rawSql, /\(start_date, id\) < \(timestamp 'epoch' \+ interval '1700000000000001 microseconds', 81\)/);
  assert.doesNotMatch(requests[1].rawSql, /OFFSET/);
});

test('charging history queries completed records by their exact ending time and ID', async () => {
  const {source, requests} = fixture({
    chargeDelta: Array.from({ length: 51 }, (_, id) =>
      ({id, start: 1000, end: 2000, endMicros: 2000001, mode: 'unknown', lat: '31.2', lon: '121.5'})),
  });
  const data = await queryData('chargeDelta', {car: 1}, source);
  assert.equal(data.chargeDelta.length, 51);
  assert.equal(data.chargeDelta[0].lat, 31.2);
  assert.equal(data.chargeDelta[0].lon, 121.5);
  assert.match(requests[0].rawSql, /FROM positions WHERE id = cp\.position_id LIMIT 1/);
  assert.match(requests[0].rawSql, /car_id = 1 AND end_date IS NOT NULL/);
  assert.doesNotMatch(requests[0].rawSql, /OFFSET (?!0\b)\d+|\(end_date, id\) >/);
  await queryData('chargeDelta', {car: 1, from: 2000001, id: 51}, source);
  assert.match(requests[1].rawSql, /\(end_date, id\) > \(timestamp 'epoch' \+ interval '2000001 microseconds', 51\)/);
  assert.equal(requests.length, 2);
});

test('charging history batches validated address lookups with the incremental query', async () => {
  const {source, requests, batches} = fixture({chargeAddresses:[{id:'4',address:'车库'},{id:7,address:null}]});
  const cursor = {car:1, from:2000001, id:51};
  await assert.rejects(queryData('chargeDelta', {...cursor, missingAddressIds:[4,-1]}, source), {status:400});
  assert.equal(requests.length, 0);
  const result = await queryData('chargeDelta', {...cursor, missingAddressIds:[4,7]}, source);
  assert.equal(batches.length, 1);
  assert.deepEqual(requests.map(q=>q.refId), ['chargeDelta','chargeAddresses']);
  assert.match(requests[1].rawSql, /cp\.id IN \(4, 7\)/);
  assert.deepEqual(result, {chargeDelta:[],chargeAddresses:[{id:4,address:'车库'},{id:7,address:null}]});
});

test('charging detail returns rated range endpoints, temperature and the recorded position', async () => {
  const {source, requests} = fixture({charge: [
    {id: 12, start: 1000, end: 2000, mode: 'dc', startSoc: 22, endSoc: 75,
      startRatedRange: '125.4', endRatedRange: '412.6', averageOutsideTemperature: '-2.5', lat:'31.234', lon:'121.567'}
  ]});
  const {charge} = await queryData('charge', {car: 7, id: 12}, source);
  assert.deepEqual([charge.startRatedRange, charge.endRatedRange], [125.4, 412.6]);
  assert.equal(charge.averageOutsideTemperature, -2.5);
  assert.deepEqual([charge.lat, charge.lon], [31.234, 121.567]);
  assert.match(requests[0].rawSql, /LEFT JOIN positions p ON p\.id = cp\.position_id/);
  assert.match(requests[0].rawSql, /cp\.outside_temp_avg AS "averageOutsideTemperature"/);
  assert.match(requests[0].rawSql, /cp\.start_rated_range_km AS "startRatedRange", cp\.end_rated_range_km AS "endRatedRange"/);
  assert.match(requests[0].rawSql, /car_id = 7 AND end_date IS NOT NULL AND id = 12/);
});

test('charge curves include each sample’s temperature, rated range, added energy and heater state', async () => {
  const {source, requests} = fixture({charge:[{id:12,start:1000,end:2000,mode:'dc'}],points:[
    {time:1000,chargeId:12,power:50,soc:22,temperature:'-1.2',ratedRange:'98.4',energyAdded:'0.04',heating:'1'},
    {time:2000,chargeId:12,power:0,soc:75,temperature:null,ratedRange:310,energyAdded:32.2,heating:0}
  ]});
  const {points} = await queryData('charge', {car:7,id:12}, source);
  assert.deepEqual(points.map(({temperature,ratedRange,energyAdded,heating})=>[temperature,ratedRange,energyAdded,heating]),
    [[-1.2,98.4,0.04,true],[null,310,32.2,false]]);
  assert.match(requests[1].rawSql, /c\.outside_temp AS temperature, c\.rated_battery_range_km AS "ratedRange"/);
  assert.match(requests[1].rawSql, /c\.charge_energy_added AS "energyAdded"/);
  assert.match(requests[1].rawSql, /CASE WHEN c\.battery_heater_on OR c\.battery_heater THEN 1 ELSE 0 END AS heating/);
});

test('updates include version usage and health based on charges before each update', async () => {
  const sample = {time: 0, energy: 30, efficiency: 0.15, soc: 50, odometer: null};
  const {source, requests} = fixture({
    updates: [
      {id: 3, time: 4000, startMicros: 4_000_000, version: '  2026.2 abc ', duration: '90', odometer: '1240.5', charges: '2', efficiency: '0.15'},
      {id: 2, time: 3000, startMicros: 3_000_000, version: ' \t ', duration: null, odometer: null, charges: 0, efficiency: '0.15'},
      {id: 4, time: 2500, startMicros: 2_500_000, version: null, duration: null, odometer: null, charges: 0, efficiency: '0.15'},
      {id: 1, time: 2000, startMicros: 2_000_000, version: '2026.1', duration: 1440, odometer: 1000, charges: 0, efficiency: '0.15'}
    ],
    battery: [
      {...sample, id: 1, endMicros: 1_000_000, ratedRange: 200},
      ...Array.from({length: 10}, (_, index) => ({...sample, id: index + 2, endMicros: 2_200_000 + index * 100_000, ratedRange: 160})),
      {...sample, id: 12, endMicros: 4_000_000, ratedRange: 250}
    ]
  });
  assert.deepEqual(await queryData('updates', {car: 7, to: 5000}, source), {updates: [
    {id: 3, time: 4000, version: '2026.2', duration: 90, odometer: 1240.5, charges: 2, batteryHealth: 80, fullRange: 320},
    {id: 1, time: 2000, version: '2026.1', duration: 1440, odometer: 1000, charges: 0, batteryHealth: 100, fullRange: 400}
  ]});
  assert.deepEqual(requests.map(request => request.refId), ['updates', 'battery']);
  assert.match(requests[0].rawSql, /lead\(start_date\).*\n\s*FROM updates[\s\S]*version ~ '\[\^\[:space:\]\]'/);
  assert.match(requests[0].rawSql, /date <= u\.start_date/);
  assert.match(requests[0].rawSql, /cp\.start_date >= u\.end_date AND cp\.start_date < u\.usage_end/);
});

test('incremental updates include the exact cursor before computing version usage', async () => {
  const update = {id: 7, time: 2000, startMicros: 2000001, version: '2026.2 hash', duration: 8, odometer: 1240.5, charges: 2, efficiency: 0.15};
  const {source, requests} = fixture({updates:[update]});
  assert.deepEqual(await queryData('updateDelta', {car:1, from:2000001, id:7, to:5000}, source),
    {updates:[{...update, version:'2026.2'}]});
  assert.deepEqual(requests.map(request => request.refId), ['updates']);
  assert.match(requests[0].rawSql, /\(start_date, id\) >= \(timestamp 'epoch' \+ interval '2000001 microseconds', 7\)\s*\), usage AS/);
});

test('drive and telemetry both select an individual vehicle and drive', async () => {
  const {source, requests} = fixture({drive: [{id: '12', from: '100', distance: '10.2', start: 1000, end: 2000,
    energy: '1.45', averageSpeed: '51', startSoc: '78', endSoc: '75', startRatedRange: '392.7', endRatedRange: '377.5',
    startOdometer: '23000.2', endOdometer: '23010.4'}], positions: [
    {time:2000, driveId:12, speed:25, distance:'1.2', ratedRange:'391.5', ratedEnergy:'0.17', elapsedSeconds:'120', energy:'0.18'}
  ]});
  const data = await queryData('drive', {car: 7, id: 12}, source);
  assert.equal(data.drive.id, 12);
  assert.equal(data.drive.from, '100');
  assert.equal(data.drive.distance, 10.2);
  assert.deepEqual(
    [data.drive.energy, data.drive.averageSpeed, data.drive.startSoc, data.drive.endSoc, data.drive.startRatedRange, data.drive.endRatedRange],
    [1.45, 51, 78, 75, 392.7, 377.5]);
  assert.match(requests[0].rawSql, /car_id = 7.+id = 12/);
  assert.match(requests[0].rawSql, /start_position\.id = d\.start_position_id/);
  assert.match(requests[0].rawSql, /end_position\.id = d\.end_position_id/);
  assert.deepEqual([data.drive.startOdometer, data.drive.endOdometer], [23000.2, 23010.4]);
  assert.match(requests[0].rawSql, /d\.start_km AS "startOdometer", d\.end_km AS "endOdometer"/);
  assert.match(requests[1].rawSql, /car_id = 7.+drive_id = 12/);
  assert.doesNotMatch(requests[1].rawSql, /WHERE[\s\S]*ideal_battery_range_km IS NOT NULL/i);
  const [point] = data.positions;
  assert.deepEqual([point.distance, point.ratedRange, point.ratedEnergy, point.elapsedSeconds, point.energy], [1.2,391.5,0.17,120,0.18]);
});

test('battery reports the available sample count and leaves unavailable readings null', async () => {
  const {source} = fixture();
  assert.deepEqual(await queryData('battery', { car: 1 }, source),
    {current: null, reference: null, samples: 0, lastSample: null, trend: [], health: null, range: null});
});

test('driving energy queries preserve negative range differences from regeneration', async () => {
  const {source, requests} = fixture({
    months:[{records:'[]'}], days:sql=>sql.includes('AS records') ? [{records:'[]'}] : [],
    drive:[{id:1,start:1000,end:2000,distance:2,energy:'-0.3'}],
    positions:[{time:2000,driveId:1,speed:25,energy:'-0.3',ratedEnergy:'-0.2'}]
  });
  const {drive,positions} = await queryData('drive',{car:1,id:1},source);
  assert.equal(drive.energy,-0.3);
  assert.equal(positions[0].energy,-0.3);
  assert.equal(positions[0].ratedEnergy,-0.2);
  await queryData('drives',{car:1},source);
  await queryData('stats',{car:1},source);
  await queryData('statsArchive',{car:1,from:0,to:60000},source);
  for (const {rawSql} of requests) {
    assert.doesNotMatch(rawSql,/greatest\(d\.start_(ideal|rated)_range_km/);
  }
});

test('invalid numeric parameters are rejected before any Grafana request', async () => {
  const invalid: [QueryAction, DataParams][] = [['drive', {car: 2,id: NaN}], ['drives', {car: 2, page: -1}],
    ['trip', {car: 1, from: 100, to: 60}]];
  for (const [action, params] of invalid) {
    const {source, requests} = fixture();
    await assert.rejects(queryData(action, params, source), {status: 400});
    assert.deepEqual(requests, []);
  }
});

test('a successful HTTP response carrying a per-query permission error cannot trigger stale fallback', async () => {
  const source: GrafanaSource = {
    url: 'https://grafana.example', key: 'test-only',
    fetch: async path => path.endsWith('/api/datasources')
      ? new Response(null, {status: 403})
      : Response.json({results: {vehicles: {error: 'permission denied', status: 403}}})
  };
  await assert.rejects(queryData('vehicles', {}, source), {status: 403});
});

test('overview reports a database statement timeout inside a successful Grafana response', async () => {
  const source: GrafanaSource = {url:'https://sql.example',key:'fixture',fetch:async url => url.endsWith('/api/datasources')
    ? Response.json([{type:'postgres',name:'TeslaMate',uid:'custom'}])
    : Response.json({results:{overview:{status:500,error:'canceling statement due to statement timeout'}}})};
  await assert.rejects(queryData('overview',{car:1},source),error=>error instanceof DataError && error.status===504 && error.message.includes('数据源返回超时'));
});

test('legacy Grafana tables and modern frames decode to the same vehicle contract', async () => {
  const source: GrafanaSource = {
    url: 'https://legacy.example', key: 'fixture',
    fetch: async url => url.endsWith('/api/datasources')
      ? Response.json([{type:'postgres',name:'TeslaMate',uid:'custom'}])
      : Response.json({results:{vehicles:{tables:[{
          columns:[{text:'id'},{text:'name'},{text:'model'}], rows:[['7','123','3']]
        }]}}})
  };
  const frames = fixture({vehicles: [{id: '7', name: '123', model: '3'}]});
  assert.deepEqual(await queryData('vehicles', {}, source), await queryData('vehicles', {}, frames.source));
});

test('malformed required numeric fields from Grafana are rejected at the boundary', async () => {
  const {source} = fixture({vehicles:[{id:'invalid',name:'Test',model:null}]});
  await assert.rejects(queryData('vehicles', {}, source), {status: 502});
});

test('footprint bounds include positions and completed sessions without map coordinates', async () => {
  const {source,requests} = fixture({footprintStart:[{time:'1000',endTime:'9000'}]});
  assert.deepEqual(await queryData('footprintStart',{car:7},source),{time:1000,endTime:9000});
  const sql = requests[0].rawSql;
  assert.match(sql,/least\(first_position,first_drive,first_charge\)/);
  assert.match(sql,/greatest\(last_position,last_drive,last_charge\)/);
  assert.match(sql,/min\(date\).*max\(date\)/);
  assert.match(sql,/min\(start_date\).*max\(start_date\).*FROM drives\s+WHERE car_id = 7 AND end_date IS NOT NULL/);
  assert.match(sql,/min\(start_date\).*max\(start_date\).*FROM charging_processes\s+WHERE car_id = 7 AND end_date IS NOT NULL/);
  const empty = fixture({footprintStart:[{time:null,endTime:null}]});
  assert.deepEqual(await queryData('footprintStart',{car:7},empty.source),{time:null,endTime:null});
});
