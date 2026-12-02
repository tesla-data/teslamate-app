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

export function driveChartPoints(points: readonly Point[], singleDriveId?: number): Point[] {
  const byDrive = new Map<number, Point[]>();
  for (const point of points) {
    const id = point.driveId ?? singleDriveId;
    if (id == null || point.ratedRange == null) continue;
    const readings = byDrive.get(id);
    if (readings) readings.push(point);
    else byDrive.set(id, [point]);
  }
  for (const readings of byDrive.values()) readings.sort((a, b) => a.time - b.time);
  return points.map(point => {
    if (point.ratedRange != null) {
      return point.energy == null && point.ratedEnergy != null ? {...point, energy:point.ratedEnergy} : point;
    }
    const id = point.driveId ?? singleDriveId;
    const readings = id == null ? undefined : byDrive.get(id);
    if (!readings) return point;
    const reading = nearestReading(readings, point.time);
    return { ...point, ratedRange: reading.ratedRange, energy: point.energy ?? reading.ratedEnergy ?? reading.energy };
  });
}

export function driveElevationPoints(points: readonly Point[], singleDriveId?: number) {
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
  const result = points.map(point => ({...point, elevationChange:null as number | null}));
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
