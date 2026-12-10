import {expect, test} from 'bun:test';
import {groupChargeModes} from '../src/lib/ui/map-pins.ts';

test('journey map groups retain both charging modes regardless of marker order', () => {
  const start = {kind:'start'} as const;
  const ac = {kind:'charge', mode:'ac'} as const;
  const dc = {kind:'charge', mode:'dc'} as const;
  const unknown = {kind:'charge'} as const;
  expect(groupChargeModes([start])).toEqual(new Set());
  expect(groupChargeModes([start, unknown])).toEqual(new Set(['unknown']));
  expect(groupChargeModes([unknown, start, ac, ac])).toEqual(new Set(['ac']));
  expect(groupChargeModes([dc, unknown])).toEqual(new Set(['dc']));
  expect(groupChargeModes([start, ac, dc])).toEqual(new Set(['ac','dc']));
  expect(groupChargeModes([dc, unknown, start, ac])).toEqual(new Set(['ac','dc']));
});
