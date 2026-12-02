import type {Charge, Drive} from '../types.ts';
import {driveWhPerKm, fmt, localDate} from './format.ts';

export type ActivitySelection = {kind:'drive' | 'charge'; id:number};

const clock = new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const otherDay = new Intl.DateTimeFormat('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export function timeLabel(time: number, selectedDay: string) {
  return (localDate(time) === selectedDay ? clock : otherDay).format(time);
}
export function timeline(drives: Drive[], charges: Charge[]) {
  const routes = drives.map(drive => ({
    kind:'drive' as const, id:drive.id, start:drive.start, end:drive.end,
    title:(drive.from || '起点') + ' → ' + (drive.to || '终点'),
    metric:fmt(drive.distance) + ' km', duration:drive.duration, whPerKm:driveWhPerKm(drive)
  }));
  const sessions = charges.map(charge => ({
    kind:'charge' as const, id:charge.id, start:charge.start, end:charge.end,
    title:charge.address || '充电地点未知', metric:fmt(charge.energy) + ' kWh', duration:charge.duration
  }));
  return [...routes,...sessions].sort((a,b) => a.start - b.start || a.id - b.id);
}

export type Activity = ReturnType<typeof timeline>[number];

export function isShortDrive(drive: Drive) {
  return drive.distance != null && drive.distance < 0.1;
}

export function recentTimeline(drives: Drive[], charges: Charge[], hasMoreDrives: boolean, hideShortDrives = true) {
  const oldestDrive = drives.at(-1)?.start ?? -Infinity;
  const available = hasMoreDrives ? charges.filter(charge => charge.start >= oldestDrive) : charges;
  return timeline(hideShortDrives ? drives.filter(drive => !isShortDrive(drive)) : drives, available).reverse();
}
