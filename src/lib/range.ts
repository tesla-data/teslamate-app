import type { OverviewData } from './types.ts';

export function estimatedFullRange({ range, soc }: Pick<OverviewData, 'range' | 'soc'>): number | null {
  if (range == null || range < 0 || soc == null || soc <= 0 || soc > 100) return null;
  return range / soc * 100;
}
