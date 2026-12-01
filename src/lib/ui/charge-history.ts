import type { Charge } from '../types.ts';

export const chargeRanges = [
  ['all', '全部'], ['7', '7天'], ['30', '30天'], ['year', '今年']
] as const;
export type ChargeRange = typeof chargeRanges[number][0];

export const CHARGE_BATCH_SIZE = 50;

export function chargeHistory(charges: Charge[], range: ChargeRange, now = new Date()) {
  let matching = charges;
  if (range !== 'all') {
    const year = now.getFullYear(), month = now.getMonth(), day = now.getDate();
    const from = range === 'year' ? new Date(year, 0, 1) : new Date(year, month, day - Number(range) + 1);
    const to = new Date(year, month, day + 1);
    matching = charges.filter(({start}) => start >= +from && start < +to);
  }
  const totals = {ac:0, dc:0, unknown:0, total:0};
  for (const {energy, mode} of matching) {
    if (energy != null && energy > 0) {
      totals[mode] += energy;
      totals.total += energy;
    }
  }
  return {charges:matching, totals};
}
