import {divIcon} from 'leaflet';
import type {ChargeMode} from '../types.ts';
import chargePin from './charge-pin.svg';
import './charge-pin.css';

export function chargePinIcon(modes: ReadonlySet<ChargeMode>, count: number, active = false) {
  const symbol = document.createElement('div');
  symbol.className = 'charge-map-symbol';
  if (modes.has('ac') && modes.has('dc')) symbol.classList.add('mixed');
  const styles = new Set(Array.from(modes, mode => mode === 'ac' ? 'ac' : 'other'));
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
