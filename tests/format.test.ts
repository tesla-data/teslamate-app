import { expect, test } from 'bun:test';
import { driveWhPerKm, readProfile, updatedAt, when } from '../src/lib/ui/format.ts';
import { driveChartPoints, driveElevationPoints, driveElevationReading, driveSpeedReading, drivePowerReading } from '../src/lib/ui/drive-readout.ts';

test('elevation carries the previous reading through internal gaps within each drive only', () => {
  const base = {lat:null, lon:null};
  const points = driveElevationPoints([
    {...base, time:30, driveId:1, elevation:80},
    {...base, time:5, driveId:1, elevation:null},
    {...base, time:10, driveId:1, elevation:100},
    {...base, time:20, driveId:1, elevation:135},
    {...base, time:15, driveId:2, elevation:500},
    {...base, time:16, driveId:2, elevation:null},
    {...base, time:17, driveId:1, elevation:null},
    {...base, time:25, driveId:1},
    {...base, time:35, driveId:1, elevation:null},
    {...base, time:18, driveId:3, elevation:null},
  ]);
  expect(points.map(point => point.elevation)).toEqual([80,null,100,135,500,null,100,135,null,null]);
  expect(points.map(point => point.elevationChange)).toEqual([-20,null,0,35,0,null,0,35,null,null]);
  expect(driveElevationReading(points[0])).toBe('80m -20m');
  expect(driveElevationReading(points[3])).toBe('135m +35m');
});

test('missing rated range uses the closest real reading in the same drive, preferring earlier ties', () => {
  const base = {lat:null, lon:null, driveId:7, distance:2, energy:null, ratedRange:null};
  const points = [
    {...base, time:5}, {...base, time:10, ratedRange:310, ratedEnergy:0},
    {...base, time:30}, {...base, time:31}, {...base, time:32, driveId:8, ratedRange:400},
    {...base, time:60, distance:0.8}, {...base, time:50, ratedRange:300, ratedEnergy:1.5, energy:1.4},
    {...base, time:55, energy:1.6}, {...base, time:33, driveId:9}
  ];
  const result = driveChartPoints(points);
  expect(result.map(p => p.ratedRange)).toEqual([310,310,310,300,400,300,300,300,null]);
  expect(result.map(p => p.energy)).toEqual([0,0,0,1.5,null,1.5,1.4,1.6,null]);
  expect(drivePowerReading(result[3])).toContain('能耗 750 Wh/km');
  expect(drivePowerReading(result[5])).not.toContain('能耗');
  expect(points[3].ratedRange).toBeNull();
});

test('rated range is compared with distance from the start of each drive', () => {
  const base = {lat:null,lon:null,driveId:7};
  const points = [
    {...base,time:30,ratedRange:297,distance:2},
    {...base,time:10,ratedRange:300,distance:0},
    {...base,time:20,ratedRange:299,distance:2},
    {...base,time:40,ratedRange:296,distance:null},
    {...base,time:50,ratedRange:200,distance:2,driveId:8},
    {...base,time:60,ratedRange:199,distance:3,driveId:8}
  ];
  expect(driveChartPoints(points).map(point => point.ratedRangeAdvantage)).toEqual([-1,0,1,null,0,0]);
  expect(driveChartPoints(points.slice(0,1),7,302)[0].ratedRangeAdvantage).toBe(-3);
  expect(driveChartPoints([{...base,time:10,ratedRange:300.1,distance:0.1}],7,300.2)[0].ratedRangeAdvantage).toBe(0);
});

test('drive readings use a clock and cumulative meters, range, consumption and elapsed-time speed', () => {
  const point = {time:+new Date(2026,11,1,9,8,7), lat:null, lon:null, speed:42, power:-5,
    soc:76, ratedRange:301.5, distance:1, energy:0.15, elapsedSeconds:90};
  expect(driveSpeedReading(point)).toBe('09:08:07 @ 1 km · 42 km/h · 76% · 301.5 km');
  expect(drivePowerReading(point)).toBe('-5 kW · 能耗 150 Wh/km · 均速 40 km/h');
  expect(drivePowerReading({...point, distance:0.999})).not.toContain('能耗');
  expect(drivePowerReading({...point, distance:0, elapsedSeconds:0})).toBe('-5 kW · 均速 — km/h');
  expect(drivePowerReading({...point, energy:0})).toContain('能耗 0 Wh/km');
  expect(drivePowerReading({...point, energy:null})).toContain('能耗 — Wh/km');
});

test('drive consumption preserves zero and requires energy and positive distance', () => {
  expect(driveWhPerKm({distance:10, energy:1.5})).toBe(150);
  expect(driveWhPerKm({distance:10, energy:0})).toBe(0);
  expect(driveWhPerKm({distance:10})).toBeNull();
  expect(driveWhPerKm({distance:0, energy:1.5})).toBeNull();
});

test('restoring a vehicle cache retains rated Wh/km and accepts older profiles', () => {
  const vehicles = [
    {id: 1, name: 'Model 3', model: '3', ratedWhPerKm: 132.5},
    {id: 2, name: 'Model Y', model: 'Y'},
    {id: 3, name: 'Other', model: null, ratedWhPerKm: 'bad'}
  ];
  const saved = JSON.stringify({id: 'test', url: 'https://example.org', key: 'fixture', car: 2, vehicles});
  const restored = readProfile(JSON.parse(saved));
  expect(restored?.car).toBe(2);
  expect(restored?.vehicles).toEqual([
    {id: 1, name: 'Model 3', model: '3', ratedWhPerKm: 132.5},
    {id: 2, name: 'Model Y', model: 'Y', ratedWhPerKm: null},
    {id: 3, name: 'Other', model: null, ratedWhPerKm: null}
  ]);
});

test('update timestamps show the year only before the previous calendar month cutoff', () => {
  for (const [now, cutoff] of [
    [new Date(2026, 10, 30, 12), new Date(2026, 9, 30, 12)],
    [new Date(2026, 2, 31, 12), new Date(2026, 1, 28, 12)],
    [new Date(2024, 2, 31, 12), new Date(2024, 1, 29, 12)],
    [new Date(2026, 0, 5, 12), new Date(2025, 11, 5, 12)]
  ]) {
    expect(updatedAt(+cutoff, +now)).toBe(when(+cutoff));
    expect(updatedAt(+cutoff - 1, +now)).toContain(String(cutoff.getFullYear()));
    expect(updatedAt(+now, +now)).toBe(when(+now));
  }
});
