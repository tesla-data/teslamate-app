import * as L from 'leaflet';
import { cellToBoundary, isValidCell } from 'h3-js';
import type { FootprintCell, Point, StatMarker } from '../types.ts';
import 'leaflet/dist/leaflet.css';

export type Selection = {kind: 'drive' | 'charge'; id: number} | null;
type Pin = {marker: StatMarker; location: L.LatLngTuple};
type PinGroup = {anchor: Pin; point: L.Point; markers: StatMarker[]};

const pinGlyph = {start: '起', end: '终', charge: 'ϟ'} as const;
const routeColors = ['#08765e', '#226ca0', '#81609a', '#a25a38'];
const pinSize = 44;

// Use the same world copy for the grid, routes and pins at the date line.
function nearLongitude(lon: number, reference: number) {
  return lon + 360 * Math.round((reference - lon) / 360);
}

function groupPins(map: L.Map, pins: Pin[]) {
  const buckets = new Map<string, PinGroup[]>();
  const groups: PinGroup[] = [];
  for (const pin of pins) {
    const point = map.project(pin.location);
    const x = Math.floor(point.x / pinSize), y = Math.floor(point.y / pinSize);
    let match: PinGroup | undefined;
    for (let col = x - 1; col <= x + 1 && !match; col++) {
      for (let row = y - 1; row <= y + 1 && !match; row++) {
        match = buckets.get(col + ',' + row)?.find(group => point.distanceTo(group.point) < pinSize);
      }
    }
    if (match) {
      match.markers.push(pin.marker);
    } else {
      const group = {anchor: pin, point, markers: [pin.marker]};
      const key = x + ',' + y;
      const bucket = buckets.get(key) ?? [];
      bucket.push(group);
      buckets.set(key, bucket);
      groups.push(group);
    }
  }
  return groups;
}

export function createStatsMap(host: HTMLElement, callbacks: {
  cell: (time: number) => void;
  drive: (id: number) => void;
  markers: (markers: StatMarker[], trigger?: HTMLElement) => void;
  markerTitle: (marker: StatMarker) => string;
}) {
  const map = L.map(host, {zoomControl: false, minZoom: 1, maxZoom: 19, scrollWheelZoom: false});
  map.attributionControl.setPrefix(false);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>'
  }).addTo(map);
  const shapes = L.layerGroup().addTo(map), symbols = L.layerGroup().addTo(map);
  const renderer = L.canvas({padding: 0.2});
  let bounds = L.latLngBounds([]);
  const routes = new Map<number, {line: L.Polyline; casing: L.Polyline; hit: L.Polyline; color: string}>();
  let pins: Pin[] = [];
  let selected: Selection = null;
  let needsFit = false;
  let fitFrame = 0;

  function matches(marker: StatMarker) {
    return selected !== null && selected.id === marker.id && selected.kind === (marker.kind === 'charge' ? 'charge' : 'drive');
  }

  function drawPins() {
    symbols.clearLayers();
    const groups = selected?.kind === 'drive'
      ? [
          ...groupPins(map, pins.filter(pin => !matches(pin.marker))),
          ...groupPins(map, pins.filter(pin => matches(pin.marker)))
        ]
      : groupPins(map, pins);
    for (const group of groups) {
      const first = group.anchor.marker;
      const multiple = group.markers.length > 1;
      const kind = group.markers.every(marker => marker.kind === first.kind) ? first.kind : 'mixed';
      const active = group.markers.some(matches);
      const title = multiple ? '查看此处的 ' + group.markers.length + ' 条记录' : callbacks.markerTitle(first);
      const selectedEndpoints = active && selected?.kind === 'drive' && kind === 'mixed';
      const glyph = selectedEndpoints ? '起终' : multiple ? group.markers.length : pinGlyph[first.kind];
      const icon = L.divIcon({
        className: 'stats-map-pin ' + kind + (active ? ' active' : ''), iconSize: [pinSize, pinSize],
        html: '<span>' + glyph + '</span>'
      });
      const symbol = L.marker(group.anchor.location, {icon, title, zIndexOffset: active ? 1000 : 0}).addTo(symbols);
      const element = symbol.getElement();
      element?.setAttribute('aria-label', title);
      const open = () => callbacks.markers(group.markers, element);
      symbol.on('click', open);
      element?.addEventListener('keydown', event => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        event.stopPropagation();
        open();
      });
    }
  }

  function fit() {
    if (!bounds.isValid() || !host.clientWidth || !host.clientHeight) return;
    needsFit = false;
    map.fitBounds(bounds, {padding: [30, 30], maxZoom: 16, animate: false});
  }

  function fitPending() {
    if (!needsFit || !host.clientWidth || !host.clientHeight) return;
    if (selected?.kind === 'drive') {
      const target = L.latLngBounds([]);
      const route = routes.get(selected.id);
      if (route) target.extend(route.line.getBounds());
      for (const pin of pins) {
        if (matches(pin.marker)) target.extend(pin.location);
      }
      if (target.isValid()) {
        needsFit = false;
        map.fitBounds(target, {paddingTopLeft: [36, 62], paddingBottomRight: [36, 34], maxZoom: 18, animate: false});
        return;
      }
    }
    fit();
  }

  function scheduleFit() {
    needsFit = true;
    // Svelte can expand the map from its empty state in the same update.
    cancelAnimationFrame(fitFrame);
    fitFrame = requestAnimationFrame(() => {
      if (needsFit) {
        map.invalidateSize({animate: false});
        fitPending();
      }
    });
  }

  function setData(cells: FootprintCell[], markers: StatMarker[], positions: Point[]) {
    shapes.clearLayers();
    symbols.clearLayers();
    routes.clear();
    bounds = L.latLngBounds([]);
    pins = [];
    let reference: number | undefined;
    function locate(lat: number | null, lon: number | null): L.LatLngTuple | undefined {
      if (lat === null || lon === null || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return;
      reference ??= lon;
      const location: L.LatLngTuple = [lat, nearLongitude(lon, reference)];
      bounds.extend(location);
      return location;
    }
    for (const {cell, time} of cells) {
      if (!isValidCell(cell)) continue;
      const ring = cellToBoundary(cell).map(([lat, lon]) => locate(lat, lon)!);
      L.polygon(ring, {renderer, color: '#247e64', weight: 1, fillColor: '#55af81', fillOpacity: 0.5, smoothFactor: 0})
        .on('click', () => callbacks.cell(time)).addTo(shapes);
    }
    const byDrive = new Map<number, Point[]>();
    for (const point of positions) {
      if (point.driveId == null) continue;
      const points = byDrive.get(point.driveId) ?? [];
      points.push(point);
      byDrive.set(point.driveId, points);
    }
    for (const [id, points] of byDrive) {
      const segments: L.LatLngTuple[][] = [];
      let previousTime: number | undefined;
      for (const point of points.sort((a, b) => a.time - b.time)) {
        const location = locate(point.lat, point.lon);
        if (!location) {previousTime = undefined; continue;}
        if (previousTime === undefined || point.time - previousTime > 600_000) segments.push([]);
        segments[segments.length - 1].push(location);
        previousTime = point.time;
      }
      if (!segments.length) continue;
      const color = routeColors[routes.size % routeColors.length];
      const options = {renderer, smoothFactor: 0, interactive: false};
      const casing = L.polyline(segments, {...options, color: '#fff', weight: 6}).addTo(shapes);
      const line = L.polyline(segments, {...options, color, weight: 3}).addTo(shapes);
      const hit = L.polyline(segments, {...options, interactive: true, opacity: 0, weight: 16})
        .on('click', () => callbacks.drive(id)).addTo(shapes);
      routes.set(id, {line, casing, hit, color});
    }
    for (const marker of markers) {
      const location = locate(marker.lat, marker.lon);
      if (location) pins.push({marker, location});
    }
    scheduleFit();
    highlight(selected);
    return bounds.isValid();
  }

  function highlight(value: Selection) {
    const changed = selected?.kind !== value?.kind || selected?.id !== value?.id;
    selected = value;
    if (changed && value?.kind === 'drive') scheduleFit();
    for (const [id, {line, casing, hit, color}] of routes) {
      const active = value?.kind === 'drive' && value.id === id;
      const muted = value !== null && !active;
      line.setStyle({color: active ? '#075347' : color, weight: active ? 6 : 3, opacity: muted ? 0.45 : 1});
      casing.setStyle({weight: active ? 9 : 6, opacity: muted ? 0.45 : 1});
      if (active) {casing.bringToFront(); line.bringToFront(); hit.bringToFront();}
    }
    if (map.getZoom() === undefined) return;
    drawPins();
    if (value?.kind === 'charge' && host.clientWidth && host.clientHeight) {
      const pin = pins.find(pin => matches(pin.marker));
      if (pin && !map.getBounds().contains(pin.location)) map.panTo(pin.location, {animate: false});
    }
  }

  map.on('zoomend', drawPins);
  const observer = new ResizeObserver(() => {
    if (!host.clientWidth || !host.clientHeight) return;
    map.invalidateSize({pan: true, animate: false});
    fitPending();
  });
  observer.observe(host);
  return {
    setData, highlight, fit,
    zoom: (delta: number) => map.setZoom(map.getZoom() + delta),
    destroy: () => {cancelAnimationFrame(fitFrame); observer.disconnect(); map.remove();}
  };
}
