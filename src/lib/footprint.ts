import type {DataMap, FootprintCell, TimedFootprint} from './types.ts';

export function publicFootprint({cells, markers, totals}: DataMap['statsMonthFootprint']): TimedFootprint {
  return {cells, totals, charges:markers.filter(marker => marker.kind === 'charge')
    .map(({lat,lon,time,mode}) => ({lat,lon,time,mode:mode ?? 'unknown'}))};
}

export class FootprintAccumulator {
  private cells = new Map<string,FootprintCell>();
  private charges: TimedFootprint['charges'] = [];
  private distance = 0;
  private chargeCount = 0;

  add(part: TimedFootprint) {
    for (const item of part.cells) {
      const previous = this.cells.get(item.cell);
      if (!previous) this.cells.set(item.cell,{...item});
      else {
        previous.firstTime = Math.min(previous.firstTime,item.firstTime);
        previous.time = Math.max(previous.time,item.time);
      }
    }
    for (const charge of part.charges) this.charges.push(charge);
    this.distance += part.totals.distance;
    this.chargeCount += part.totals.charges;
  }

  snapshot(): TimedFootprint {
    return {cells:[...this.cells.values()],charges:this.charges,totals:{distance:this.distance,charges:this.chargeCount}};
  }
}

// Data endpoints are inclusive, while query intervals exclude their upper bound.
export function footprintOverlaps(bounds: DataMap['footprintStart'], from: number, to: number) {
  return bounds.time != null && bounds.endTime != null && bounds.time < to && bounds.endTime >= from;
}
