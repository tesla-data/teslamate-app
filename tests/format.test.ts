import { expect, test } from 'bun:test';
import { updatedAt, when } from '../src/lib/ui/format.ts';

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
