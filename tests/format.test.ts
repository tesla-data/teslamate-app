import { expect, test } from 'bun:test';
import { driveWhPerKm, readProfile, updatedAt, when } from '../src/lib/ui/format.ts';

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
