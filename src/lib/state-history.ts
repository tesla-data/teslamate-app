import type { VehicleStateHistory, VehicleStateInterval } from './types.ts';

const activityPriority: Record<string, number> = { driving: 1, charging: 2, updating: 3 };

export function stateSegments({from, to, intervals}: VehicleStateHistory): VehicleStateInterval[] {
  const events = intervals.flatMap(interval => {
    const start = Math.max(from, interval.start);
    const end = Math.min(to, interval.end);
    return start < end ? [{time: start, interval, starts: true}, {time: end, interval, starts: false}] : [];
  }).sort((a, b) => a.time - b.time);

  const active = new Set<VehicleStateInterval>();
  const segments: VehicleStateInterval[] = [];
  let start = from;

  function append(end: number) {
    if (end <= start) return;
    let selected: VehicleStateInterval | undefined;
    for (const interval of active) {
      const priority = activityPriority[interval.state] ?? 0;
      const current = selected ? activityPriority[selected.state] ?? 0 : -1;
      if (!selected || priority > current || (priority === current && interval.start > selected.start)) selected = interval;
    }
    const state = selected?.state ?? '';
    const previous = segments.at(-1);
    if (previous?.state === state) previous.end = end;
    else segments.push({state, start, end});
    start = end;
  }

  for (const {time, interval, starts} of events) {
    append(time);
    if (starts) active.add(interval);
    else active.delete(interval);
  }
  append(to);
  return segments;
}
