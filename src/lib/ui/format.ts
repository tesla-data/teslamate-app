import type {Cached, DataAction, DataMap, DataParams, FootprintPart, Drive, Vehicle} from '$lib/types.ts';
import type { chargeHistory } from './charge-history.ts';

export interface Profile {
  id: string;
  url: string;
  key: string;
  car?: number;
  vehicles?: Vehicle[];
}

export type ShareParams =
  | {kind:'footprint';car:number;from:number;to:number;timezone:string;all:boolean}
  | {kind: 'drive' | 'charge'; car: number; id: number}
  | {kind: 'day' | 'month'; car: number; from: number; to: number; timezone: string};

type ResponseMap = {
  [A in DataAction]: Cached<DataMap[A]> & {action: A}
} & { footprintPart: FootprintPart & {action:'footprintPart'}; share: {action: 'share'; path: string}; revoke: {action: 'revoke'; ok: true} };
type RequestParams<A> = A extends 'share' ? ShareParams : A extends 'revoke' ? {path: string} :
  A extends 'statsMonth' | 'statsMonthFootprint' ? DataParams & {refresh?:boolean} : DataParams;
export type ViewAction = typeof nav[number][0];
export type PageResult = ResponseMap[Exclude<ViewAction,'footprints'>];
export type DashboardResult = ResponseMap[Exclude<ViewAction,'drives' | 'charges' | 'footprints'>];
export type ListResult = ResponseMap['drives'] | (ResponseMap['charges'] & ReturnType<typeof chargeHistory> & {hasMore: boolean});
export type DetailResult = ResponseMap['drive' | 'charge'];

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function readVehicle(value: unknown): Vehicle | null {
  if (!isObject(value)) return null;
  const {id, name, model, ratedWhPerKm} = value;
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || typeof name !== 'string' ||
    (model !== null && typeof model !== 'string')) return null;
  return {id, name, model, ratedWhPerKm: typeof ratedWhPerKm === 'number' && Number.isFinite(ratedWhPerKm) && ratedWhPerKm > 0 ? ratedWhPerKm : null};
}
export function readProfile(value: unknown): Profile | null {
  if (!isObject(value) || typeof value.id !== 'string' || !value.id ||
    typeof value.url !== 'string' || !value.url || typeof value.key !== 'string' || !value.key) return null;
  const vehicles = Array.isArray(value.vehicles) ? value.vehicles.map(readVehicle) : undefined;
  return {
    id: value.id, url: value.url, key: value.key,
    car: typeof value.car === 'number' && Number.isSafeInteger(value.car) ? value.car : undefined,
    vehicles: vehicles?.every(vehicle => vehicle !== null) ? vehicles : undefined
  };
}
export const messageOf = (error: unknown): string => error instanceof Error ? error.message : '请求失败';
type OptionalNumber = number | null | undefined;
const number = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 });
const stampOptions = { month:'short', day:'numeric', hour:'2-digit', minute:'2-digit', hour12:false } satisfies Intl.DateTimeFormatOptions;
const stamp = new Intl.DateTimeFormat('zh-CN', stampOptions);
const stampWithYear = new Intl.DateTimeFormat('zh-CN', { ...stampOptions, year:'numeric' });
export const fmt = (value: OptionalNumber) => value == null || !Number.isFinite(value) ? '—' : number.format(value);
export const celsius = (value: OptionalNumber) => value == null || !Number.isFinite(value) ? '—' : fmt(value) + '\u00a0°C';
export function driveWhPerKm({distance, energy}: Pick<Drive, 'distance' | 'energy'>) {
  return energy != null && distance != null && distance > 0 ? energy * 1000 / distance : null;
}
export function metricRange(start: OptionalNumber, end: OptionalNumber, unit: '%' | 'km') {
  if (start == null && end == null) return '—';
  const endpoint = (value: OptionalNumber) => value == null ? '—' : fmt(Math.round(value)) + unit;
  return {start:endpoint(start), end:endpoint(end)};
}
export const when = (value: OptionalNumber) => value == null || !Number.isFinite(new Date(value).valueOf()) ? '—' : stamp.format(new Date(value));
export function updatedAt(value: OptionalNumber, now = Date.now()) {
  if (value == null || !Number.isFinite(new Date(value).getTime())) return '—';
  const cutoff = new Date(now);
  const day = cutoff.getDate();
  cutoff.setDate(0); // Last day of the previous calendar month.
  cutoff.setDate(Math.min(day, cutoff.getDate()));
  return (value < cutoff.getTime() ? stampWithYear : stamp).format(value);
}
export function minutes(value: OptionalNumber) {
  if (value == null || !Number.isFinite(Number(value))) return '—';
  const min = Math.round(value);
  return min >= 60 ? Math.floor(min / 60) + ' 小时 ' + min % 60 + ' 分' : min + ' 分';
}
export function localDate(value: number | Date = new Date(), time = false) {
  const d = new Date(value);
  const pad = (n: number) => String(n).padStart(2, '0');
  const date = [d.getFullYear(), pad(d.getMonth()+1), pad(d.getDate())].join('-');
  return time ? date + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()) : date;
}
export function dayRange(start: string, end: string) {
  const a = new Date(start + 'T00:00:00');
  const b = new Date(end + 'T00:00:00');
  b.setDate(b.getDate() + 1);
  if (!Number.isFinite(+a) || !Number.isFinite(+b) || a >= b) throw Error('请选择有效的起止日期');
  return {from:+a, to:+b};
}
export async function request<A extends keyof ResponseMap>(action: A, connection: Profile, params: RequestParams<A>, signal?: AbortSignal): Promise<ResponseMap[A]> {
  const res = await fetch('/api/' + action, {
    method:'POST', headers:{'Content-Type':'application/json'}, signal,
    body:JSON.stringify({...params, url:connection.url, key:connection.key})
  });
  const data: unknown = await res.json().catch(() => null);
  if (!isObject(data)) throw Error('服务器返回了无效的数据');
  if (!res.ok || data.error) throw Error(typeof data.error === 'string' ? data.error : typeof data.message === 'string' ? data.message : '请求失败（' + res.status + '）');
  // The same-origin endpoint produces DataMap[A]; retain the action so views
  // can narrow a stored response independently of the current navigation.
  return {...data, action} as ResponseMap[A];
}
export const modes = {ac:'AC 交流',dc:'DC 直流',unknown:'未知类型'};
export const nav = [
  ['overview','车辆概览','overview'], ['stats','行驶统计','chart'], ['drives','最近行程','route'],
  ['charges','充电记录','bolt'], ['battery','电池健康','battery'], ['updates','软件更新','updates'], ['footprints','行驶足迹','footprints']
] as const;

