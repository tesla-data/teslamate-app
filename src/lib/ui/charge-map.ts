import * as L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type {Charge} from '../types.ts';
import chargePin from './charge-pin.svg';
import {fmt, minutes, modes, updatedAt} from './format.ts';
import {groupPins, nearLongitude} from './map-pins.ts';

type Pin = {charge: Charge; location: L.LatLngTuple};

function popupContent(charges: Charge[], onDetail: () => void) {
  const content = document.createElement('div');
  content.className = 'charge-map-sessions';
  for (const charge of charges) {
    const session = document.createElement('section');
    const address = document.createElement('h3');
    address.textContent = charge.address || '未知地点';
    const time = document.createElement('div');
    time.textContent = updatedAt(charge.start) + ' · ' + modes[charge.mode];
    const metrics = document.createElement('div');
    metrics.textContent = '充入 ' + fmt(charge.energy) + ' kWh · ' + minutes(charge.duration);
    const link = document.createElement('a');
    link.href = '#charges?id=' + charge.id;
    link.textContent = '查看充电详情';
    link.addEventListener('click', event => {
      if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) onDetail();
    });
    session.append(address, time, metrics, link);
    content.append(session);
  }
  return content;
}

export function createChargeMap(host: HTMLElement, onDetail: () => void) {
  const map = L.map(host, {zoomControl:false, minZoom:1, maxZoom:19, scrollWheelZoom:false});
  L.control.zoom({zoomInTitle:'放大地图', zoomOutTitle:'缩小地图'}).addTo(map);
  map.attributionControl.setPrefix(false);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution:'© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>'
  }).addTo(map);
  const markers = L.layerGroup().addTo(map);
  let pins: Pin[] = [];
  let bounds = L.latLngBounds([]);

  function drawPins() {
    markers.clearLayers();
    for (const {anchor, pins:group} of groupPins(map, pins, 44)) {
      const charges = group.map(pin => pin.charge);
      const title = charges.length > 1 ? '查看 ' + charges.length + ' 条充电记录' :
        [modes[anchor.charge.mode], anchor.charge.address, updatedAt(anchor.charge.start)].filter(Boolean).join(' · ');
      const icon = document.createElement('div');
      icon.className = 'charge-map-symbol';
      const styles = new Set(charges.map(charge => charge.mode === 'ac' ? 'ac' : 'other'));
      for (const style of styles) {
        const image = document.createElement('img');
        image.alt = '';
        image.src = chargePin;
        image.className = style;
        icon.append(image);
      }
      if (charges.length > 1) {
        const count = document.createElement('span');
        count.textContent = String(charges.length);
        icon.append(count);
      }
      const marker = L.marker(anchor.location, {
        title, icon:L.divIcon({className:'charge-map-pin', iconSize:[44, 35], iconAnchor:[22, 33], popupAnchor:[0, -31], html:icon})
      }).bindPopup(() => popupContent(charges, onDetail), {
        minWidth:170, maxWidth:245, maxHeight:190, autoPanPadding:[12, 16]
      });
      marker.on('add', () => {
        const element = marker.getElement();
        element?.setAttribute('aria-label', title);
        element?.addEventListener('keydown', event => {
          if (event.key !== 'Enter' && event.key !== ' ') return;
          event.preventDefault();
          event.stopPropagation();
          marker.openPopup();
          marker.getPopup()?.getElement()?.querySelector<HTMLAnchorElement>('.charge-map-sessions a')?.focus({preventScroll:true});
        });
      });
      marker.on('popupopen', ({popup}) => {
        const element = popup.getElement();
        if (!element) return;
        element.onkeydown = (event: KeyboardEvent) => {
          if (event.key !== 'Escape') return;
          event.preventDefault();
          event.stopPropagation();
          marker.closePopup();
          marker.getElement()?.focus({preventScroll:true});
        };
      });
      marker.addTo(markers);
    }
  }

  function fit() {
    if (!bounds.isValid()) return;
    map.invalidateSize({animate:false});
    map.fitBounds(bounds, {padding:[32, 36], maxZoom:16, animate:false});
  }

  let fitFrame = 0;
  map.on('zoomend', drawPins);
  return {
    setCharges(charges: Charge[]) {
      pins = [];
      bounds = L.latLngBounds([]);
      let reference: number | undefined;
      for (const charge of charges) {
        const {lat, lon} = charge;
        if (lat == null || lon == null || !Number.isFinite(lat) || !Number.isFinite(lon) ||
          Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
        reference ??= lon;
        const location: L.LatLngTuple = [lat, nearLongitude(lon, reference)];
        pins.push({charge, location});
        bounds.extend(location);
      }
      markers.clearLayers();
      cancelAnimationFrame(fitFrame);
      if (pins.length) fitFrame = requestAnimationFrame(() => {
        const zoom = map.getZoom();
        fit();
        if (map.getZoom() === zoom) drawPins();
      });
      return pins.length > 0;
    },
    fit,
    destroy() {
      cancelAnimationFrame(fitFrame);
      map.remove();
    }
  };
}
