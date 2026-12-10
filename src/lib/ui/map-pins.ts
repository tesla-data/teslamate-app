import type {LatLngTuple, Map as LeafletMap, Point} from 'leaflet';
import type {ChargeMode, StatMarker} from '../types.ts';

export function groupChargeMode(markers: Pick<StatMarker, 'kind' | 'mode'>[]): ChargeMode | null {
  let mode: ChargeMode | null = null;
  for (const marker of markers) {
    if (marker.kind !== 'charge') continue;
    if (marker.mode === 'dc') return 'dc';
    if (marker.mode === 'ac') mode = 'ac';
    else mode ??= 'unknown';
  }
  return mode;
}

export function nearLongitude(lon: number, reference: number) {
  return lon + 360 * Math.round((reference - lon) / 360);
}

export function groupPins<T extends {location: LatLngTuple}>(map: LeafletMap, pins: T[], size: number) {
  type Group = {anchor: T; point: Point; pins: T[]};
  const buckets = new Map<string, Group[]>();
  const groups: Group[] = [];
  for (const pin of pins) {
    const point = map.project(pin.location);
    const x = Math.floor(point.x / size), y = Math.floor(point.y / size);
    let match: Group | undefined;
    for (let col = x - 1; col <= x + 1 && !match; col++) {
      for (let row = y - 1; row <= y + 1 && !match; row++) {
        match = buckets.get(col + ',' + row)?.find(group => point.distanceTo(group.point) < size);
      }
    }
    if (match) {
      match.pins.push(pin);
    } else {
      const group = {anchor: pin, point, pins: [pin]};
      const key = x + ',' + y;
      const bucket = buckets.get(key) ?? [];
      bucket.push(group);
      buckets.set(key, bucket);
      groups.push(group);
    }
  }
  return groups;
}
