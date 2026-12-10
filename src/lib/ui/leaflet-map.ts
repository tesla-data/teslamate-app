import * as L from 'leaflet';
import 'leaflet/dist/leaflet.css';

export function createLeafletMap(host: HTMLElement) {
  const map = L.map(host, {zoomControl:false, minZoom:1, maxZoom:19, scrollWheelZoom:false});
  map.attributionControl.setPrefix(false);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    referrerPolicy:'strict-origin',
    attribution:'© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>'
  }).addTo(map);
  return map;
}
