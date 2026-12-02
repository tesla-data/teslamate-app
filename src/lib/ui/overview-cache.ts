import { isObject, type DashboardResult } from './format.ts';
import type { VehicleStateHistory, VehicleStateInterval } from '../types.ts';

type Overview = Extract<DashboardResult, {action: 'overview'}>;

function cacheKey(profile: string) {
  return 'tm-overview-v1/' + encodeURIComponent(profile);
}

function readCache(profile: string): Record<string, unknown> {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(cacheKey(profile)) ?? '{}');
    return isObject(stored) ? stored : {};
  } catch {
    return {};
  }
}

export function loadOverview(profile: string, car: number): Overview | null {
  const data = readCache(profile)[car];
  if (!isObject(data) || data.action !== 'overview') return null;
  if (['state', 'trim', 'version', 'vin'].some(field =>
    data[field] != null && typeof data[field] !== 'string'
  )) return null;
  if (['soc', 'range', 'temperature', 'time', 'odometer', 'climateSetting', 'insideTemperature',
    'pressureFL', 'pressureFR', 'pressureRL', 'pressureRR'].some(field =>
    data[field] != null && !Number.isFinite(data[field])
  )) return null;
  return {...data, action: 'overview', stateHistory: readHistory(data.stateHistory)};
}

function readHistory(value: unknown): VehicleStateHistory | undefined {
  if (!isObject(value)) return;
  const {from, to, intervals} = value;
  if (typeof from !== 'number' || typeof to !== 'number' || !Number.isFinite(from) || !Number.isFinite(to) || to <= from) return;
  if (!Array.isArray(intervals) || !intervals.every((item: unknown): item is VehicleStateInterval =>
    isObject(item) && typeof item.state === 'string' && Number.isFinite(item.start) && Number.isFinite(item.end))) return;
  return {from, to, intervals};
}

export function saveOverview(profile: string, car: number, data: Overview) {
  try {
    localStorage.setItem(cacheKey(profile), JSON.stringify({...readCache(profile), [car]: data}));
  } catch {
    // The live response is still usable if browser storage is unavailable.
  }
}

export function clearOverviews(profile: string) {
  try {
    localStorage.removeItem(cacheKey(profile));
  } catch {
    // The browser may have disabled storage.
  }
}
