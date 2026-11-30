import { estimatedFullRange } from '../range.ts';
import type { BatteryData } from '../types.ts';
import type { RowMap } from './rows.ts';

export type BatterySession = RowMap['battery'][number];
export type BatteryCursor = Pick<BatterySession, 'endMicros' | 'id'>;

export function compareBatterySessions(a: BatteryCursor, b: BatteryCursor): number {
  return a.endMicros - b.endMicros || a.id - b.id;
}

function modalEfficiency(sessions: BatterySession[]): number | null {
  const counts = new Map<number, number>();
  let mode: number | null = null;
  let highest = 0;
  for (const {efficiency} of sessions) {
    if (efficiency == null) continue;
    const count = (counts.get(efficiency) ?? 0) + 1;
    counts.set(efficiency, count);
    if (count > highest || (count === highest && mode != null && efficiency < mode)) {
      mode = efficiency;
      highest = count;
    }
  }
  return mode;
}

export function summarizeBattery(sessions: BatterySession[], latest?: RowMap['latest'][number]): BatteryData {
  const efficiency = modalEfficiency(sessions);
  // SQL rounds the modal candidates to three decimal places.
  const factor = efficiency == null ? (latest?.efficiency ?? 0) * 100 : Math.round(efficiency * 1000) / 10;
  const trendByDay = new Map<number, {capacity: number; count: number; odometer: number; odometerCount: number}>();
  let reference: number | null = null;
  let lastSample: number | null = null;
  let samples = 0, total = 0;
  const sorted = sessions.toSorted((a, b) => compareBatterySessions(b, a));
  for (const {endMicros, time, energy, ratedRange, soc, odometer} of sorted) {
    if (factor <= 0 || energy < factor || ratedRange == null || soc == null) continue;
    const capacity = ratedRange * factor / soc;
    reference = Math.max(reference ?? capacity, capacity);
    lastSample ??= Math.round(endMicros / 1000);
    if (samples < 10) {
      samples++;
      total += capacity;
    }
    const day = trendByDay.get(time) ?? {capacity: 0, count: 0, odometer: 0, odometerCount: 0};
    day.capacity += capacity;
    day.count++;
    if (odometer != null) {
      day.odometer += odometer;
      day.odometerCount++;
    }
    trendByDay.set(time, day);
  }
  const trend = Array.from(trendByDay, ([time, day]) => ({
    time, capacity: day.capacity / day.count,
    odometer: day.odometerCount ? day.odometer / day.odometerCount : null
  })).sort((a, b) => a.time - b.time);
  const current = samples ? total / samples : null;
  const health = current != null && reference != null && reference > 0 ? current / reference * 100 : null;
  const range = latest ? estimatedFullRange(latest) : null;
  return {current, reference, health, samples, lastSample, range, trend};
}
