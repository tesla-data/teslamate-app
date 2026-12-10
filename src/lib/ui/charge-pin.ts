import {divIcon} from 'leaflet';
import chargePin from './charge-pin.svg';
import './charge-pin.css';

export function chargePinIcon(styles: Iterable<'ac' | 'other'>, count: number, active = false) {
  const symbol = document.createElement('div');
  symbol.className = 'charge-map-symbol';
  for (const style of styles) {
    const image = document.createElement('img');
    image.alt = '';
    image.src = chargePin;
    image.className = style;
    symbol.append(image);
  }
  if (count > 1) {
    const badge = document.createElement('span');
    badge.textContent = String(count);
    symbol.append(badge);
  }
  return divIcon({className:'charge-map-pin' + (active ? ' active' : ''), iconSize:[44, 35],
    iconAnchor:[22, 33], popupAnchor:[0, -31], html:symbol});
}
