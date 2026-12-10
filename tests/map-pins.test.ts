import {expect, test} from 'bun:test';
import {groupChargeMode} from '../src/lib/ui/map-pins.ts';

test('journey map groups prioritize DC, then AC, over other markers in any order', () => {
  const start = {kind:'start'} as const;
  const ac = {kind:'charge', mode:'ac'} as const;
  const dc = {kind:'charge', mode:'dc'} as const;
  const unknown = {kind:'charge'} as const;
  expect(groupChargeMode([start])).toBeNull();
  expect(groupChargeMode([start, unknown])).toBe('unknown');
  expect(groupChargeMode([unknown, start, ac])).toBe('ac');
  expect(groupChargeMode([start, ac, dc])).toBe('dc');
  expect(groupChargeMode([dc, start, ac])).toBe('dc');
});
