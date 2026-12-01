import { estimatedFullRange } from '../range.ts';
import type { BatteryData } from '../types.ts';
import type { RowMap } from './rows.ts';
import { compareSessions } from './session-cursor.ts';

export type BatterySession = RowMap['battery'][number];

function modalEfficiency(sessions: readonly BatterySession[]): number | null {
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

function capacityFactor(sessions: readonly BatterySession[], fallback?: number | null): number {
  const efficiency = modalEfficiency(sessions);
  // SQL rounds the modal candidates to three decimal places.
  return efficiency == null ? (fallback ?? 0) * 100 : Math.round(efficiency * 1000) / 10;
}

function estimateCapacity(sessions: readonly BatterySession[], factor: number, onSample?: (session: BatterySession, capacity: number) => void) {
  let reference: number | null = null;
  let lastSample: number | null = null;
  let samples = 0, total = 0;
  for (const session of sessions) {
    const {endMicros, energy, ratedRange, soc} = session;
    if (factor <= 0 || energy < factor || ratedRange == null || soc == null) continue;
    const capacity = ratedRange * factor / soc;
    reference = Math.max(reference ?? capacity, capacity);
    lastSample ??= Math.round(endMicros / 1000);
    if (samples < 10) {
      samples++;
      total += capacity;
    }
    onSample?.(session, capacity);
  }
  const current = samples ? total / samples : null;
  const health = current != null && reference != null && reference > 0 ? current / reference * 100 : null;
  return {current, reference, health, samples, lastSample};
}

export interface HistoricalBatteryEstimate {batteryHealth: number | null; fullRange: number | null}

export function historicalBatteryEstimates(sessions: BatterySession[], startsMicros: number[], fallback?: number | null): HistoricalBatteryEstimate[] {
  const sorted = sessions.toSorted((a, b) => compareSessions(b, a));
  return startsMicros.map(startMicros => {
    const start = sorted.findIndex(session => session.endMicros < startMicros);
    if (start < 0) return {batteryHealth:null, fullRange:null};
    const prior = sorted.slice(start);
    let fullRange = null;
    for (const {ratedRange, soc} of prior) {
      fullRange = estimatedFullRange({range:ratedRange, soc});
      if (fullRange != null) break;
    }
    return {batteryHealth:estimateCapacity(prior, capacityFactor(prior, fallback)).health, fullRange};
  });
}

export function summarizeBattery(sessions: BatterySession[], latest?: RowMap['latest'][number]): BatteryData {
  const trendByDay = new Map<number, {capacity: number; count: number; odometer: number; odometerCount: number}>();
  const sorted = sessions.toSorted((a, b) => compareSessions(b, a));
  const summary = estimateCapacity(sorted, capacityFactor(sessions, latest?.efficiency), ({time, odometer}, capacity) => {
    const day = trendByDay.get(time) ?? {capacity: 0, count: 0, odometer: 0, odometerCount: 0};
    day.capacity += capacity;
    day.count++;
    if (odometer != null) {
      day.odometer += odometer;
      day.odometerCount++;
    }
    trendByDay.set(time, day);
  });
  const trend = Array.from(trendByDay, ([time, day]) => ({
    time, capacity: day.capacity / day.count,
    odometer: day.odometerCount ? day.odometer / day.odometerCount : null
  })).sort((a, b) => a.time - b.time);
  const range = latest ? estimatedFullRange(latest) : null;
  return {...summary, range, trend};
}
