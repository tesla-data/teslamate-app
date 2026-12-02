import * as L from 'leaflet';
import type {Point} from '../types.ts';
import {createLeafletMap} from './leaflet-map.ts';
import {nearLongitude} from './map-pins.ts';

export type Coordinates = Pick<Point, 'lat' | 'lon'>;
export type TrackMarker = Coordinates & {icon:string; label:string; grayscale?:boolean};

function location({lat,lon}: Coordinates, reference?: number): L.LatLngTuple | undefined {
  if (lat == null || lon == null || !Number.isFinite(lat) || !Number.isFinite(lon) ||
    Math.abs(lat) > 90 || Math.abs(lon) > 180) return;
  return [lat, nearLongitude(lon, reference ?? lon)];
}

export function createTrackMap(host: HTMLElement) {
  const map = createLeafletMap(host);
  L.control.zoom({zoomInTitle:'放大地图', zoomOutTitle:'缩小地图'}).addTo(map);
  const track = L.layerGroup().addTo(map);
  const highlighted = L.layerGroup().addTo(map);
  let bounds = L.latLngBounds([]);
  let chargePosition: L.LatLngTuple | undefined;
  let hasRoute = false;
  let needsFit = false;
  let fitFrame = 0;

  function fit() {
    if (!bounds.isValid() || !host.clientWidth || !host.clientHeight) return;
    needsFit = false;
    map.invalidateSize({animate:false});
    if (chargePosition) map.setView(chargePosition, 16, {animate:false});
    else map.fitBounds(bounds, {padding:[25, 25], maxZoom:16, animate:false});
  }

  const observer = new ResizeObserver(() => {
    if (!host.clientWidth || !host.clientHeight) return;
    if (needsFit) fit();
    else map.invalidateSize({animate:false});
  });
  observer.observe(host);

  return {
    setTrack(positions: readonly Point[], marker?: TrackMarker) {
      track.clearLayers();
      const segments: L.LatLngTuple[][] = [];
      let segment: L.LatLngTuple[] = [];
      let previous: Point | undefined;
      let previousPosition: L.LatLngTuple | undefined;
      for (const point of positions) {
        const next = location(point, previousPosition?.[1]);
        if (!next) continue;
        if (!previous || point.driveId !== previous.driveId || point.time - previous.time > 600_000) {
          segment = [];
          segments.push(segment);
        }
        segment.push(next);
        previous = point;
        previousPosition = next;
      }
      bounds = L.latLngBounds([]);
      const first = segments[0]?.[0];
      hasRoute = first !== undefined;
      if (first && previousPosition) {
        const casing = L.polyline(segments, {color:'#fff', weight:6, opacity:1, interactive:false}).addTo(track);
        L.polyline(segments, {color:'#107761', weight:3.4, opacity:1, interactive:false}).addTo(track);
        for (const [position, color, label] of [[first, '#08795f', '起点'], [previousPosition, '#bc542d', '终点']] as const) {
          L.circleMarker(position, {radius:5.5, color:'#fff', weight:2, fillColor:color, fillOpacity:1})
            .bindTooltip(label).addTo(track);
        }
        bounds.extend(casing.getBounds());
      }

      chargePosition = marker && location(marker, first?.[1]);
      if (marker && chargePosition) {
        const icon = L.icon({iconUrl:marker.icon, iconSize:[22,30], iconAnchor:[11,28],
          className:'track-charge-pin' + (marker.grayscale ? ' ac' : '')});
        L.marker(chargePosition, {icon, interactive:false, keyboard:false, alt:marker.label}).addTo(track);
        bounds.extend(chargePosition);
      }
      needsFit = bounds.isValid();
      cancelAnimationFrame(fitFrame);
      if (needsFit) fitFrame = requestAnimationFrame(fit);
      return needsFit;
    },
    setHighlight(sample?: Coordinates) {
      highlighted.clearLayers();
      if (!hasRoute || !sample) return;
      const point = location(sample, bounds.getCenter().lng);
      if (point) L.circleMarker(point, {
        radius:7, color:'#fff', weight:2.5, fillColor:'#2563eb', fillOpacity:1, interactive:false
      }).addTo(highlighted);
    },
    fit,
    destroy() {
      cancelAnimationFrame(fitFrame);
      observer.disconnect();
      map.remove();
    }
  };
}
