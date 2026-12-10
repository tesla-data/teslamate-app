import type { Point } from '../types.ts';
import { driveWhPerKm, fmt } from './format.ts';

const clock = new Intl.DateTimeFormat('zh-CN', {
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
});
const kilometers = new Intl.NumberFormat('zh-CN', {maximumFractionDigits: 2});

function nearestReading(readings: readonly Point[], time: number) {
  let low = 0, high = readings.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (readings[mid].time < time) low = mid + 1;
    else high = mid;
  }
  const before = readings[low - 1], after = readings[low];
  if (!before) return after;
  if (!after) return before;
  return time - before.time <= after.time - time ? before : after;
}

export function driveChartPoints(points: readonly Point[], singleDriveId?: number, startRatedRange?: number | null) {
  const byDrive = new Map<number, Point[]>();
  for (const point of points) {
    const id = point.driveId ?? singleDriveId;
    if (id == null || point.ratedRange == null) continue;
    const readings = byDrive.get(id);
    if (readings) readings.push(point);
    else byDrive.set(id, [point]);
  }
  const starts = new Map<number, Point>();
  for (const [id, readings] of byDrive) {
    readings.sort((a, b) => a.time - b.time);
    const first = readings.find(point => Number.isFinite(point.distance) && Number.isFinite(point.ratedRange));
    if (first) starts.set(id, first);
  }
  return points.map(point => {
    const id = point.driveId ?? singleDriveId;
    const readings = id == null ? undefined : byDrive.get(id);
    const reading = point.ratedRange != null ? point : readings && nearestReading(readings, point.time);
    const ratedRange = reading?.ratedRange ?? point.ratedRange;
    const energy = point.energy ?? reading?.ratedEnergy ?? reading?.energy ?? point.energy;
    const start = id == null ? undefined : starts.get(id);
    const hasDriveStart = id === singleDriveId && startRatedRange != null && Number.isFinite(startRatedRange);
    const baselineRange = hasDriveStart ? startRatedRange : start?.ratedRange;
    const baselineDistance = hasDriveStart ? 0 : start?.distance;
    let ratedRangeAdvantage: number | null = null;
    if (ratedRange != null && baselineRange != null && baselineDistance != null && point.distance != null &&
        Number.isFinite(ratedRange) && Number.isFinite(point.distance)) {
      const difference = (point.distance - baselineDistance) - (baselineRange - ratedRange);
      // Discard floating-point residue when two distances are equal.
      ratedRangeAdvantage = Math.abs(difference) < 1e-9 ? 0 : difference;
    }
    return {...point, ratedRange, energy, ratedRangeAdvantage};
  });
}

export function driveElevationPoints<Sample extends Point>(points: readonly Sample[], singleDriveId?: number) {
  const readings = new Map<number | undefined, {start: number; previous?: number; endTime: number}>();
  const indices = points.map((_, index) => index).sort((a, b) => points[a].time - points[b].time);
  for (const index of indices) {
    const point = points[index];
    if (point.elevation == null || !Number.isFinite(point.elevation)) continue;
    const id = point.driveId ?? singleDriveId;
    const drive = readings.get(id);
    if (drive) drive.endTime = point.time;
    else readings.set(id, {start:point.elevation, endTime:point.time});
  }
  const result = points.map(point => ({...point, elevation:point.elevation, elevationChange:null as number | null}));
  for (const index of indices) {
    const point = result[index];
    const id = point.driveId ?? singleDriveId;
    const drive = readings.get(id);
    if (!drive) continue;
    if (point.elevation != null && Number.isFinite(point.elevation)) drive.previous = point.elevation;
    const elevation = drive.previous;
    if (elevation != null && point.time <= drive.endTime) {
      point.elevation = elevation;
      point.elevationChange = elevation - drive.start;
    }
  }
  return result;
}

export function driveElevationReading(point: Point & {elevationChange: number | null}) {
  if (point.elevationChange == null) return '—';
  const change = Math.round(point.elevationChange);
  return `${fmt(point.elevation)}m ${change < 0 ? '' : '+'}${fmt(change)}m`;
}

export function driveTimeDistance(point: Point) {
  const km = point.distance;
  const distance = km == null ? '—' : km < 1 ? Math.floor(km * 1000) + ' m' : kilometers.format(km) + ' km';
  return `${clock.format(point.time)} @ ${distance}`;
}

export function driveSpeedReading(point: Point) {
  return `${driveTimeDistance(point)} · ${fmt(point.speed)} km/h · ${fmt(point.soc)}% · ${fmt(point.ratedRange)} km`;
}

export function drivePowerReading(point: Point) {
  const {distance, energy, elapsedSeconds} = point;
  const speed = distance != null && elapsedSeconds != null && elapsedSeconds > 0
    ? distance * 3600 / elapsedSeconds : null;
  const readings = [`${fmt(point.power)} kW`];
  if (distance != null && distance >= 1) {
    readings.push(`能耗 ${fmt(driveWhPerKm({distance, energy}))} Wh/km`);
  }
  readings.push(`均速 ${fmt(speed)} km/h`);
  return readings.join(' · ');
}
