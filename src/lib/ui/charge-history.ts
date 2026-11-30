import type { Charge, ChargeMode, PageInfo } from '../types.ts';

export const chargeRanges = [
  ['all', '全部'], ['7', '7天'], ['30', '30天'], ['year', '今年']
] as const;
export type ChargeRange = typeof chargeRanges[number][0];

const PAGE_SIZE = 50;

export function chargePage(charges: Charge[], range: ChargeRange, page: number, now = new Date()):
  PageInfo & {charges: Charge[]; totals: Record<ChargeMode | 'total', number>} {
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
  const currentPage = Math.min(page, Math.max(1, Math.ceil(matching.length / PAGE_SIZE)));
  return {page:currentPage, hasMore:matching.length > currentPage * PAGE_SIZE, totals,
    charges:matching.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)};
}
