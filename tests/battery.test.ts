import { expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { batterySessions } from '../src/lib/server/queries.ts';

test('battery history selects one last valid reading per eligible session in bulk', () => {
  // Run the relational part of the production query with a known efficiency factor.
  const sql = batterySessions(7);
  const sessions = sql.slice(sql.indexOf('),', sql.indexOf('GROUP BY car.efficiency')), sql.indexOf(', summary AS'));
  const query = 'WITH efficiency AS (SELECT 15.0 AS factor' + sessions;
  const db = new Database(':memory:');
  try {
    db.exec(`
      CREATE TABLE charging_processes(id INTEGER PRIMARY KEY, car_id INT, end_date INT, charge_energy_added REAL, position_id INT);
      CREATE TABLE charges(id INTEGER PRIMARY KEY, charging_process_id INT, date INT, rated_battery_range_km REAL, usable_battery_level INT);
      CREATE TABLE positions(id INTEGER PRIMARY KEY, odometer REAL);
      CREATE INDEX charges_date ON charges(date);
      INSERT INTO positions VALUES (1, 12000);
      INSERT INTO charging_processes VALUES (1,7,10,20,1),(2,7,20,30,NULL),(3,7,30,20,NULL),
        (4,7,NULL,30,NULL),(5,7,40,1,NULL),(6,8,50,40,NULL);
      INSERT INTO charges VALUES (1,1,8,200,50),(2,1,7,120,50),(3,1,8,220,50),(4,1,9,0,90),
        (5,2,18,300,75),(6,2,19,350,0),(7,3,25,NULL,60),(8,4,30,300,90),(9,5,40,300,90);
      WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<50000)
      INSERT INTO charges SELECT 10+i,6,50+i,400,80 FROM n;
    `);
    expect(db.query(query + ' SELECT capacity, odometer, recency FROM sessions ORDER BY recency').all()).toEqual([
      { capacity: 60, odometer: null, recency: 1 }, { capacity: 66, odometer: 12000, recency: 2 }
    ]);
    const plan = db.query<{detail:string}, []>('EXPLAIN QUERY PLAN ' + query + ' SELECT * FROM sessions').all();
    expect(plan.map(row=>row.detail).join('\n')).not.toContain('CORRELATED');
  } finally {
    db.close();
  }
});
