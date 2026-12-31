import { expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { chargeAddresses, chargerMode } from '../src/lib/server/queries.ts';
import { chargeHistory } from '../src/lib/ui/charge-history.ts';
import type { Charge } from '../src/lib/types.ts';

test('charger type uses the first powered sample within the selected session', () => {
  const db = new Database(':memory:');
  try {
    db.exec(`
      CREATE TABLE charges(id INTEGER PRIMARY KEY, charging_process_id INT, date INT,
        fast_charger_present BOOL, charger_phases INT, charger_power INT);
      CREATE INDEX charges_session ON charges(charging_process_id);
      CREATE INDEX charges_date ON charges(date);
      INSERT INTO charges VALUES (1,1,0,1,NULL,20), (2,2,5,1,NULL,0),
        (3,2,8,0,3,5), (4,2,8,1,NULL,20), (5,3,5,NULL,NULL,0);
    `);
    // Run the lateral SELECT on its own with a bound session ID.
    const sql = chargerMode().replace('LEFT JOIN LATERAL (', '').replace(') charger ON true', '')
      .replace('cp.id', '?').replace('OFFSET 0', 'LIMIT -1 OFFSET 0');
    const query = db.query<{mode:string}, [number]>(sql);
    expect(query.get(2)?.mode).toBe('ac');
    expect(query.get(1)?.mode).toBe('dc');
    expect(query.get(3)).toBeNull();
    const plan = db.query<{detail:string}, [number]>('EXPLAIN QUERY PLAN ' + sql).all(2);
    expect(plan.some(row => row.detail.includes('SEARCH charges USING INDEX charges_session'))).toBe(true);
  } finally {
    db.close();
  }
});

test('address retries select only requested completed charges for the car and skip blank labels', () => {
  const db = new Database(':memory:');
  try {
    db.exec(`
      CREATE TABLE charging_processes(id INTEGER PRIMARY KEY, car_id INT, end_date INT, geofence_id INT, address_id INT);
      CREATE TABLE geofences(id INTEGER PRIMARY KEY, name TEXT);
      CREATE TABLE addresses(id INTEGER PRIMARY KEY, name TEXT, road TEXT, city TEXT);
      INSERT INTO geofences VALUES (1,'车库'), (2,'   ');
      INSERT INTO addresses VALUES (1,'商场','中山路','上海'), (2,'','中山路','上海'), (3,NULL,NULL,'上海');
      INSERT INTO charging_processes VALUES
        (1,7,10,1,1), (2,7,20,2,1), (3,7,30,NULL,2), (4,7,40,NULL,3), (5,7,50,NULL,NULL),
        (6,8,60,1,1), (7,7,NULL,1,1), (8,7,80,1,1);
    `);
    expect(db.query(chargeAddresses(7,[1,2,3,4,5,6,7]) + ' ORDER BY cp.id').all()).toEqual([
      {id:1,address:'车库'}, {id:2,address:'商场'}, {id:3,address:'中山路'}, {id:4,address:'上海'}, {id:5,address:null}
    ]);
  } finally {
    db.close();
  }
});

test('charge filters use local dates and return totals for the full matching list', () => {
  const now = new Date(2026, 0, 20, 12);
  const charge = (id: number, day: Date, energy: number, mode: Charge['mode']): Charge => ({
    id, start:+day, end:+day + 1000, energy, mode, meterEnergy:null, duration:null,
    cost:null, startSoc:null, endSoc:null, address:null
  });
  const charges = [
    ...Array.from({length:51}, (_, id) => charge(id, new Date(2026, 0, 14), 1, 'ac')),
    charge(51, new Date(+new Date(2026, 0, 14) - 1), 7, 'dc'),
    charge(52, new Date(2025, 11, 22), 3, 'unknown'),
    charge(53, new Date(2025, 11, 21), 2, 'dc'),
    charge(54, new Date(2025, 11, 20), -5, 'ac')
  ];
  expect(chargeHistory(charges, '7', now)).toEqual({
    charges:charges.slice(0,51), totals:{ac:51, dc:0, unknown:0, total:51}
  });
  expect(chargeHistory(charges, '30', now).totals.total).toBe(61);
  expect(chargeHistory(charges, 'year', now).totals.total).toBe(58);
  expect(chargeHistory(charges, 'all', now).totals.total).toBe(63);
});
