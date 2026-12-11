export interface DataParams {
  car?: number;
  id?: number;
  from?: number;
  to?: number;
  page?: number;
  before?: number;
  timezone?: string;
}

export interface GrafanaSource {
  url: string;
  key: string;
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
}

export interface Vehicle { id: number; name: string; model: string | null; ratedWhPerKm: number | null }

export interface Drive {
  id: number;
  start: number;
  end: number;
  from: string | null;
  to: string | null;
  distance: number | null;
  duration: number | null;
  energy?: number | null;
  maxSpeed: number | null;
  maxPower: number | null;
}

export interface DriveHistoryRow extends Drive {
  day: string;
  dayDistance: number | null;
  dayWhPerKm: number | null;
  dayAverageOutsideTemperature: number | null;
}

export interface DriveDetail extends Drive {
  averageSpeed?: number | null;
  startSoc?: number | null;
  endSoc?: number | null;
  startRatedRange?: number | null;
  endRatedRange?: number | null;
  startOdometer?: number | null;
  endOdometer?: number | null;
}

export type ChargeMode = 'ac' | 'dc' | 'unknown';
export interface Charge {
  id: number;
  start: number;
  end: number;
  energy: number | null;
  meterEnergy: number | null;
  duration: number | null;
  cost: number | null;
  startSoc: number | null;
  endSoc: number | null;
  address: string | null;
  mode: ChargeMode;
  lat?: number | null;
  lon?: number | null;
}

export interface ChartPoint {
  time: number;
}
export interface Point extends ChartPoint {
  lat: number | null;
  lon: number | null;
  driveId?: number;
  speed?: number | null;
  power?: number | null;
  soc?: number | null;
  elevation?: number | null;
  temperature?: number | null;
  ratedRange?: number | null;
  /** Cumulative kWh estimated from the drive's starting and sampled rated ranges. */
  ratedEnergy?: number | null;
  /** Distance (km), energy (kWh) and elapsed time since this drive started. */
  distance?: number | null;
  energy?: number | null;
  elapsedSeconds?: number | null;
}
export interface ChargePoint extends ChartPoint {
  chargeId: number;
  power: number | null;
  soc: number | null;
  voltage: number | null;
  temperature?: number | null;
  ratedRange?: number | null;
  energyAdded?: number | null;
  heating?: boolean;
  current: number | null;
}
export interface TripData {
  positions: Point[];
  drive?: DriveDetail;
  drives?: Drive[];
  charges?: Charge[];
  chargePoints?: ChargePoint[];
}
export type SharedRecord =
  | ({ kind: 'drive' } & DataMap['drive'])
  | ({ kind: 'charge' } & DataMap['charge']);

type SharedDay = {kind:'day';day:string;from:number;to:number};
export type DayShareSnapshot = SharedDay & (
  | (DataMap['statsDay'] & {summary?:PeriodStat;records:Record<string,SharedRecord>})
  | (Omit<DataMap['statsDay'],'markers'> & {chargePoints:ChargePoint[]})
);
export interface SharedChargeLocation { mode: ChargeMode; lat: number; lon: number }
export interface MonthShareSnapshot {
  kind: 'month';
  month: string;
  summary?: PeriodSummary;
  cells: string[];
  charges: SharedChargeLocation[];
}
export interface TimedFootprint {
  cells: FootprintCell[];
  charges: (SharedChargeLocation & {time:number})[];
  totals: FootprintTotals;
}
export type FootprintTotals = Pick<PeriodStat, 'distance' | 'charges'>;
export type FootprintPart = TimedFootprint & {status:'cached'|'saved'|'unsaved'};
export type FootprintShare = Omit<TimedFootprint,'totals'> & {
  kind:'footprint'; firstMonth:string; lastMonth:string; totals?:FootprintTotals;
};
export type ShareSnapshot = FootprintShare | SharedRecord | DayShareSnapshot | MonthShareSnapshot;

export interface VehicleStateInterval { state: string; start: number; end: number }
export interface VehicleStateHistory { from: number; to: number; intervals: VehicleStateInterval[] }

export interface OverviewData {
  pressureFL?: number | null;
  pressureFR?: number | null;
  pressureRL?: number | null;
  pressureRR?: number | null;
  stateHistory?: VehicleStateHistory;
  state?: string | null;
  soc?: number | null;
  range?: number | null;
  temperature?: number | null;
  time?: number | null;
  odometer?: number | null;
  climateSetting?: number | null;
  insideTemperature?: number | null;
  trim?: string | null;
  version?: string | null;
  vin?: string | null;
}
export interface BatteryPoint extends ChartPoint { capacity: number; odometer: number | null }
export interface BatteryData {
  current: number | null;
  reference: number | null;
  samples: number;
  lastSample: number | null;
  health: number | null;
  range: number | null;
  trend: BatteryPoint[];
}
export interface DayStat extends ChartPoint {
  drives: number;
  distance: number | null;
  duration: number | null;
  energy: number | null;
}
export interface PeriodStat {
  period: string;
  distance: number;
  duration: number;
  drives: number;
  charges: number;
  chargeEnergy: number | null;
  whPerKm: number | null;
  averageOutsideTemperature: number | null;
}
export type PeriodSummary = Pick<PeriodStat, 'distance' | 'duration' | 'chargeEnergy' | 'whPerKm' | 'averageOutsideTemperature'>;
export interface FootprintCell { cell: string; firstTime: number; time: number }
export interface StatMarker {
  kind: 'start' | 'end' | 'charge';
  mode?: ChargeMode;
  id: number;
  time: number;
  lat: number;
  lon: number;
  label: string;
}
export interface SoftwareUpdate {
  id: number;
  time: number;
  version: string;
  duration: number | null;
  odometer: number | null;
  charges: number;
  batteryHealth: number | null;
  fullRange?: number | null;
}
export interface PageInfo { hasMore: boolean; page: number }
export interface CacheMeta { stale: boolean; savedAt: number }
export type Cached<T> = T & { _cache?: CacheMeta };
export interface DataMap {
  footprintStart: {time:number|null; endTime:number|null};
  vehicles: { vehicles: Vehicle[] };
  overview: OverviewData;
  drives: PageInfo & { drives: DriveHistoryRow[]; next?: {before: number; id: number} };
  drive: { drive: DriveDetail; positions: Point[] };
  charges: { charges: Charge[] };
  charge: {
    charge: Charge & Pick<Point,'lat'|'lon'> & {
      startRatedRange: number | null;
      endRatedRange: number | null;
      averageOutsideTemperature: number | null;
    };
    points: ChargePoint[];
  };
  positions: { positions: Point[] };
  trip: TripData;
  battery: BatteryData;
  stats: { drives: number; distance: number; duration: number; energy: number; days: DayStat[] };
  statsMonths: { months: PeriodStat[] };
  statsMonthDays: { days: PeriodStat[] };
  statsMonthFootprint: { cells: FootprintCell[]; markers: StatMarker[]; totals: FootprintTotals };
  statsMonth: DataMap['statsMonthDays'] & DataMap['statsMonthFootprint'];
  statsDay: { positions: Point[]; drives: Drive[]; charges: Charge[]; markers: StatMarker[] };
  updates: { updates: SoftwareUpdate[] };
}
export type DataAction = keyof DataMap;
