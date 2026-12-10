import { expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { batterySessions } from '../src/lib/server/queries.ts';

test('battery history seeks the last valid sample per session and keeps sessions without readings', () => {
  // SQLite expresses the per-session lateral lookup as a join on the selected sample ID.
  const query = batterySessions(7)
    .replace('LEFT JOIN LATERAL (', 'LEFT JOIN charges r ON r.id = (')
    .replace('SELECT rated_battery_range_km, usable_battery_level FROM (', 'SELECT id FROM (')
    .replace('OFFSET 0', 'LIMIT -1 OFFSET 0')
    .replace(') r ON true', ')')
    .replace('(extract(epoch from s.end_date) * 1000000)::bigint', 's.end_date * 1000000')
    .replace("(extract(epoch from date_trunc('day',s.end_date)) * 1000)::bigint", '0')
    .replace('::numeric', '');
  const db = new Database(':memory:');
  try {
    db.exec(`
      CREATE TABLE charging_processes(id INTEGER PRIMARY KEY, car_id INT, end_date INT, charge_energy_added REAL, position_id INT, duration_min INT DEFAULT 20, end_battery_level INT DEFAULT 90,
        end_rated_range_km REAL DEFAULT 150, start_rated_range_km REAL DEFAULT 50);
      CREATE TABLE charges(id INTEGER PRIMARY KEY, charging_process_id INT, date INT, rated_battery_range_km REAL, usable_battery_level INT);
      CREATE TABLE positions(id INTEGER PRIMARY KEY, odometer REAL);
      CREATE INDEX charges_date ON charges(date);
      CREATE INDEX charges_session ON charges(charging_process_id);
      INSERT INTO positions VALUES (1, 12000);
      INSERT INTO charging_processes(id,car_id,end_date,charge_energy_added,position_id) VALUES (1,7,10,20,1),(2,7,20,30,NULL),(3,7,30,20,NULL),
        (4,7,NULL,30,NULL),(5,7,40,1,NULL),(6,8,50,40,NULL);
      INSERT INTO charges VALUES (1,1,8,200,50),(2,1,7,120,50),(3,1,8,220,50),(4,1,9,0,90),
        (5,2,18,300,75),(6,2,19,350,0),(7,3,25,NULL,60),(8,4,30,300,90),(9,5,40,300,90);
      WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<50000)
      INSERT INTO charges SELECT 10+i,6,50+i,400,80 FROM n;
    `);
    const rows = db.query(query + ' ORDER BY s.id').all();
    expect(rows).toEqual([
      {id:1, endMicros:10000000, time:0, energy:20, efficiency:0.2, ratedRange:220, soc:50, odometer:12000},
      {id:2, endMicros:20000000, time:0, energy:30, efficiency:0.3, ratedRange:300, soc:75, odometer:null},
      {id:3, endMicros:30000000, time:0, energy:20, efficiency:0.2, ratedRange:null, soc:null, odometer:null},
      {id:5, endMicros:40000000, time:0, energy:1, efficiency:0.01, ratedRange:300, soc:90, odometer:null}
    ]);
    const plan = db.query<{detail:string}, []>('EXPLAIN QUERY PLAN ' + query).all();
    const steps = plan.map(row => row.detail).join('\n');
    expect(steps).toContain('SEARCH charges USING INDEX charges_session (charging_process_id=?)');
    expect(steps).not.toContain('USING INDEX charges_date');
  } finally {
    db.close();
  }
});
