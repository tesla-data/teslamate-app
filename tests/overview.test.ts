import { expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { overview } from '../src/lib/server/queries.ts';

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
