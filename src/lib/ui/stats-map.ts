import * as L from 'leaflet';
import { cellToBoundary, isValidCell } from 'h3-js';
import type { Point, SharedChargeLocation, StatMarker } from '../types.ts';
import { groupChargeModes, groupPins, nearLongitude } from './map-pins.ts';
import { createLeafletMap } from './leaflet-map.ts';
import { chargePinIcon } from './charge-pin.ts';

export type Selection = {kind: 'drive' | 'charge'; id: number} | null;
export type MapCell = {cell: string; firstTime?: number; time?: number};
export type MapMarker = StatMarker | (SharedChargeLocation & {kind: 'charge'; time?: number});
type Pin = {marker: MapMarker; location: L.LatLngTuple};

const stamp = new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
function timePopup(lines: string[]) {
  const content = document.createElement('div');
  for (const line of lines) {
    const row = document.createElement('div');
    row.textContent = line;
    content.append(row);
  }
  return content;
}
const routeColors = ['#08765e', '#226ca0', '#81609a', '#a25a38'];
const pinSize = 44;
const minCellTapSize = 44; // CSS pixels on the shorter side of the projected bounds.

function groupIcon(markers: MapMarker[], active: boolean, selectedDrive: boolean) {
  const modes = groupChargeModes(markers);
  if (modes.size) return chargePinIcon(modes, markers.length, active);
  const first = markers[0].kind;
  const kind = markers.every(marker => marker.kind === first) ? first : 'mixed';
  const glyph = selectedDrive && kind === 'mixed' ? '起终' : markers.length > 1 ? markers.length : first === 'start' ? '起' : '终';
  return L.divIcon({className:'stats-map-pin ' + kind + (active ? ' active' : ''), iconSize:[pinSize, pinSize],
    html:'<span>' + glyph + '</span>'});
}

export function createStatsMap(host: HTMLElement, callbacks: {
  cell?: (time: number) => void;
  drive: (id: number) => void;
  records?: {
    open: (markers: StatMarker[], trigger?: HTMLElement) => void;
    title: (marker: StatMarker) => string;
  };
}) {
  const map = createLeafletMap(host);
  const shapes = L.layerGroup().addTo(map), symbols = L.layerGroup().addTo(map);
  const renderer = L.canvas({padding: 0.2});
  let bounds = L.latLngBounds([]);
  const routes = new Map<number, {line: L.Polyline; casing: L.Polyline; hit: L.Polyline; color: string}>();
  const footprints: {polygon: L.Polygon; minZoom: number}[] = [];
  let pins: Pin[] = [];
  let selected: Selection = null;
  let needsFit = false;
  let fitFrame = 0;

  function matches(marker: MapMarker) {
    return selected !== null && 'id' in marker && selected.id === marker.id &&
      selected.kind === (marker.kind === 'charge' ? 'charge' : 'drive');
  }

  function setFootprintZoom(zoom: number) {
    for (const {polygon, minZoom} of footprints) polygon.options.interactive = zoom >= minZoom;
  }

  function drawPins() {
    symbols.clearLayers();
    const groups = selected?.kind === 'drive'
      ? [
          ...groupPins(map, pins.filter(pin => !matches(pin.marker)), pinSize),
          ...groupPins(map, pins.filter(pin => matches(pin.marker)), pinSize)
        ]
      : groupPins(map, pins, pinSize);
    for (const group of groups) {
      const markers = group.pins.map(pin => pin.marker);
      const active = markers.some(matches);
      const icon = groupIcon(markers, active, active && selected?.kind === 'drive');
      const records = callbacks.records;
      const items = records ? markers.filter(marker => 'id' in marker) : [];
      if (!records || !items.length) {
        const times = markers.flatMap(marker => marker.time == null ? [] : [marker.time]).sort((a,b)=>b-a);
        const interactive = times.length > 0;
        const pin = L.marker(group.anchor.location,{icon,interactive,keyboard:interactive,title:interactive ? '查看充电时间' : ''});
        if (interactive) pin.bindPopup(() => timePopup(times.map(time=>stamp.format(time))),{maxHeight:200});
        pin.addTo(symbols);
        continue;
      }
      const title = items.length > 1 ? '查看此处的 ' + items.length + ' 条记录' : records.title(items[0]);
      const symbol = L.marker(group.anchor.location, {icon, title, zIndexOffset: active ? 1000 : 0});
      const open = () => records.open(items, symbol.getElement());
      symbol.on('click', open).on('add', () => {
        const element = symbol.getElement();
        element?.setAttribute('aria-label', title);
        element?.addEventListener('keydown', event => {
          if (event.key !== 'Enter' && event.key !== ' ') return;
          event.preventDefault();
          event.stopPropagation();
          open();
        });
      }).addTo(symbols);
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

  function setData(cells: MapCell[], markers: MapMarker[], positions: Point[]) {
    shapes.clearLayers();
    symbols.clearLayers();
    routes.clear();
    footprints.length = 0;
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
    const selectCell = callbacks.cell;
    for (const {cell, firstTime, time} of cells) {
      if (!isValidCell(cell)) continue;
      const ring = cellToBoundary(cell).map(([lat, lon]) => locate(lat, lon)!);
      const polygon = L.polygon(ring, {renderer, interactive: false, color: '#247e64', weight: 1, fillColor: '#55af81', fillOpacity: 0.5, smoothFactor: 0})
        .addTo(shapes);
      if (!selectCell && firstTime != null && time != null) {
        polygon.options.interactive = true;
        polygon.bindPopup(() => timePopup(['最早 '+stamp.format(firstTime),'最晚 '+stamp.format(time)]));
      }
      if (!selectCell || time === undefined) continue;
      polygon.on('click', () => selectCell(time));
      const extent = polygon.getBounds();
      const size = map.project(extent.getSouthEast(), 0).subtract(map.project(extent.getNorthWest(), 0));
      const minZoom = map.getScaleZoom(minCellTapSize / Math.min(size.x, size.y), 0);
      footprints.push({polygon, minZoom});
    }
    setFootprintZoom(map.getZoom());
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

  map.on('zoomstart', () => setFootprintZoom(-Infinity));
  map.on('zoomend', () => {
    setFootprintZoom(map.getZoom());
    drawPins();
  });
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
