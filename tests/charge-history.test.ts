import { expect, test } from 'bun:test';
import { chargeHistory } from '../src/lib/ui/charge-history.ts';
import type { Charge } from '../src/lib/types.ts';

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
