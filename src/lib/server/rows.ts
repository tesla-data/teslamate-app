import { DataError, type GrafanaRow } from './grafana.ts';
import type { ChargeMode, StatMarker } from '../types.ts';

function number(value: unknown): number {
  const n = typeof value === 'number' ? value :
    typeof value === 'string' && value.trim() ? Number(value) : NaN;
  if (!Number.isFinite(n)) throw new DataError(502, 'Grafana 数值字段无效');
  return n;
}
function text(value: unknown): string {
  if (typeof value !== 'string') throw new DataError(502, 'Grafana 文本字段无效');
  return value;
}
const nullableNumber = (value: unknown) => value == null ? null : number(value);
const nullableText = (value: unknown) => value == null ? null : text(value);
function mode(value: unknown): ChargeMode {
  if (value === 'ac' || value === 'dc' || value === 'unknown') return value;
  throw new DataError(502, 'Grafana 充电类型无效');
}

// Each column is checked once when a Grafana table crosses into the application.
// The keys and result types come from the same projection used at runtime.
type Decoder = (value: unknown) => unknown;
function projection<S extends Record<string, Decoder>>(schema: S) {
  type Row = { [K in keyof S]: ReturnType<S[K]> };
  return (input: GrafanaRow): Row => Object.fromEntries(
    Object.entries(schema).map(([key, decode]) => [key, decode(input[key])])
  ) as Row;
}

const overview = projection({
  state: nullableText, soc: nullableNumber, range: nullableNumber,
  time: nullableNumber, temperature: nullableNumber, odometer: nullableNumber,
  climateSetting: nullableNumber, insideTemperature: nullableNumber,
  pressureFL: nullableNumber, pressureFR: nullableNumber, pressureRL: nullableNumber, pressureRR: nullableNumber,
  trim: nullableText, version: nullableText, vin: nullableText
});
const drive = projection({
  id: number, start: number, end: number, from: nullableText, to: nullableText,
  distance: nullableNumber, duration: nullableNumber, energy: nullableNumber, maxSpeed: nullableNumber, maxPower: nullableNumber
});
const charge = projection({
  id: number, start: number, end: number, mode, energy: nullableNumber, meterEnergy: nullableNumber,
  duration: nullableNumber, address: nullableText, cost: nullableNumber, startSoc: nullableNumber, endSoc: nullableNumber
});
const chargeLocation = projection({lat: nullableNumber, lon: nullableNumber});
const mapPoint = projection({ time: number, lat: nullableNumber, lon: nullableNumber, driveId: number });
const driveTelemetry = projection({
  speed: nullableNumber, power: nullableNumber, soc: nullableNumber, elevation: nullableNumber, temperature: nullableNumber,
  ratedRange: nullableNumber, ratedEnergy: nullableNumber, distance: nullableNumber, energy: nullableNumber, elapsedSeconds: nullableNumber
});
const chargePoint = projection({
  time: number, chargeId: number, power: nullableNumber, soc: nullableNumber,
  current: nullableNumber, voltage: nullableNumber, temperature: nullableNumber, ratedRange: nullableNumber,
  energyAdded: nullableNumber, heating: value => nullableNumber(value) === 1
});
const marker = projection({kind:(value): StatMarker['kind'] => {
    if (value === 'start' || value === 'end' || value === 'charge') return value;
    throw new DataError(502, 'Grafana 地图标记类型无效');
  }, id:number, time:number, lat:number, lon:number, label:text});
export const projections = {
  footprintStart: projection({time:nullableNumber, endTime:nullableNumber}),
  footprintTotals: projection({distance:number, charges:number}),
  periods: projection({ period:text, drives:number, distance:number, duration:number, charges:number,
    chargeEnergy:nullableNumber, whPerKm:nullableNumber, averageOutsideTemperature:nullableNumber }),
  markers: (row: GrafanaRow): StatMarker => row.mode == null ? marker(row) : {...marker(row), mode:mode(row.mode)},
  observations: projection({id:number, micros:number, lat:number, lon:number, driveId:nullableNumber, available:number}),
  vehicles: projection({ id: number, name: text, model: nullableText, ratedWhPerKm: nullableNumber }),
  overview, latest: projection({ efficiency: nullableNumber, soc: nullableNumber, range: nullableNumber }), drives: drive, charges: charge,
  drive: (row: GrafanaRow) => ({...drive(row), averageSpeed: nullableNumber(row.averageSpeed),
    startSoc: nullableNumber(row.startSoc), endSoc: nullableNumber(row.endSoc),
    startRatedRange: nullableNumber(row.startRatedRange), endRatedRange: nullableNumber(row.endRatedRange),
    startOdometer: nullableNumber(row.startOdometer), endOdometer: nullableNumber(row.endOdometer)}),
  driveHistory: (row: GrafanaRow) => ({...drive(row), startMicros: number(row.startMicros), day: text(row.day),
    dayDistance: nullableNumber(row.dayDistance), dayWhPerKm: nullableNumber(row.dayWhPerKm),
    dayAverageOutsideTemperature: nullableNumber(row.dayAverageOutsideTemperature)}),
  charge: (row: GrafanaRow) => ({ ...charge(row),
    startRatedRange: nullableNumber(row.startRatedRange), endRatedRange: nullableNumber(row.endRatedRange),
    averageOutsideTemperature: nullableNumber(row.averageOutsideTemperature),
    ...chargeLocation(row) }),
  stateHistory: projection({ state: text, start: number, end: number }),
  chargeDelta: (row: GrafanaRow) => ({...charge(row), ...chargeLocation(row), endMicros:number(row.endMicros)}),
  chargeAddresses: projection({id:number, address:nullableText}),
  positions: (row: GrafanaRow) => 'speed' in row ? { ...mapPoint(row), ...driveTelemetry(row) } : mapPoint(row),
  chargePoints: chargePoint, points: chargePoint,
  battery: projection({ id: number, endMicros: number, time: number, energy: number,
    efficiency: nullableNumber, ratedRange: nullableNumber, soc: nullableNumber, odometer: nullableNumber }),
  days: projection({ time: number, distance: nullableNumber, duration: nullableNumber, drives: number, energy: nullableNumber }),
  updates: projection({ id: number, time: number, startMicros: number, version: nullableText, duration: nullableNumber,
    odometer: nullableNumber, charges: number, efficiency: nullableNumber })
};
export type RowMap = { [K in keyof typeof projections]: ReturnType<(typeof projections)[K]>[] };
