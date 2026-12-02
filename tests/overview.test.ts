import { expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { overview } from '../src/lib/server/queries.ts';

test('overview takes one pressure sample from the latest completed drive over 1 km for this car', () => {
  const db = new Database(':memory:');
  try {
    db.exec(`
      CREATE TABLE drives (id INTEGER, car_id INTEGER, end_date INTEGER, distance REAL);
      CREATE TABLE positions (id INTEGER, drive_id INTEGER, car_id INTEGER, date INTEGER,
        tpms_pressure_fl REAL, tpms_pressure_fr REAL, tpms_pressure_rl REAL, tpms_pressure_rr REAL);
      INSERT INTO drives VALUES (1,1,10,5), (2,1,20,1.01), (3,1,30,1), (4,2,40,8), (5,1,NULL,9);
      INSERT INTO positions VALUES
        (1,1,1,10,3,3,3,3), (2,2,1,19,2,2,2,2), (3,2,1,19,2.5,1.8,0,NULL),
        (4,2,1,20,NULL,NULL,NULL,NULL), (5,3,1,30,3,3,3,3), (6,4,2,40,4,4,4,4);
    `);
    const sql = overview(1).match(/latest_tire_pressure AS \(([\s\S]*?)\) SELECT/)?.[1];
    expect(sql).toBeDefined();
    const query = db.query(sql!);
    expect(query.get()).toEqual({pressureFL:2.5, pressureFR:1.8, pressureRL:0, pressureRR:null});
    db.exec('INSERT INTO drives VALUES (6,1,50,2)');
    expect(query.get()).toBeNull();
  } finally {
    db.close();
  }
});

test('the latest-position lookup uses the complete-sample index for active and historical cars', () => {
  // Exercise the portable position SELECT from the production PostgreSQL query.
  // SQLite's plan here verifies the predicate, not PostgreSQL production timing.
  const db = new Database(':memory:');
  try {
    db.exec(`
      CREATE TABLE positions (car_id INTEGER, date TEXT, ideal_battery_range_km REAL,
        usable_battery_level INTEGER, battery_level INTEGER, odometer REAL,
        rated_battery_range_km REAL, outside_temp REAL, inside_temp REAL, driver_temp_setting REAL);
      CREATE INDEX positions_complete ON positions(car_id, date)
        WHERE ideal_battery_range_km IS NOT NULL;
      INSERT INTO positions (car_id, date, ideal_battery_range_km, battery_level) VALUES
        (1, '2026-11-30 12:00', 320, 78), (1, '2026-11-30 12:01', NULL, NULL),
        (2, '2019-01-12 12:00', 291, 60), (2, '2018-04-01 12:00', 255, 50),
        (3, '2026-11-30 12:00', NULL, NULL);
    `);
    for (const [car, expected] of [[1,78], [2,60], [3,null]] as const) {
      const sql = overview(car).match(/WITH latest_position AS \(([\s\S]*?)\), latest_session/)?.[1];
      if (!sql) throw new Error('Missing latest_position query');
      expect(db.query<{soc: number | null}, []>(sql).get()?.soc ?? null).toBe(expected);
      const plan = db.query<{detail: string}, []>('EXPLAIN QUERY PLAN ' + sql).all().map(row => row.detail).join(' ');
      expect(plan).toContain('USING INDEX positions_complete');
    }
  } finally {
    db.close();
  }
});
