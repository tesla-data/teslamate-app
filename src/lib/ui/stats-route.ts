import {localDate} from './format.ts';

export type StatsMode = 'list' | 'map';
export type StatsRecord = {kind:'drive'|'charge'; id:number};
export interface StatsRoute {
  month:string|null;
  day:string|null;
  monthView:StatsMode;
  dayView:StatsMode;
  focus:StatsRecord|null;
  detail:boolean;
}
export function parseStatsRoute(hash:string):StatsRoute {
  const params=new URLSearchParams(hash.split('?')[1]);
  const monthParam=params.get('month') ?? '';
  const month=/^\d{4}-(0[1-9]|1[012])$/.test(monthParam) ? monthParam : null;
  const dayParam=params.get('day') ?? '';
  const day=month && dayParam.startsWith(month+'-') && /^\d{4}-\d\d-\d\d$/.test(dayParam)
    && localDate(new Date(dayParam+'T00:00:00'))===dayParam ? dayParam : null;
  const match=day && /^(drive|charge)-([1-9]\d*)$/.exec(params.get('focus') ?? '');
  const focus=match && Number(match[2])<=2147483647 ? {kind:match[1] as StatsRecord['kind'],id:Number(match[2])} : null;
  return {month, day, focus, detail:!!focus && params.get('detail')==='1',
    monthView:month && params.get('monthView')==='map' ? 'map' : 'list',
    dayView:day && params.get('dayView')==='map' ? 'map' : 'list'};
}
export function statsHash(route:StatsRoute) {
  const params=new URLSearchParams();
  if(route.month) params.set('month',route.month);
  if(route.day) params.set('day',route.day);
  if(route.month && route.monthView==='map') params.set('monthView','map');
  if(route.day && route.dayView==='map') params.set('dayView','map');
  if(route.day && route.focus) {
    params.set('focus',route.focus.kind+'-'+route.focus.id);
    if(route.detail) params.set('detail','1');
  }
  return '#stats'+(params.size ? '?'+params : '');
}
export function monthRange(month:string) {
  const start=new Date(month+'-01T00:00:00');
  const end=new Date(start);
  end.setMonth(end.getMonth()+1);
  return {from:+start,to:+end};
}
export function monthLabel(month:string) {
  return month.slice(0,4) + ' 年 ' + Number(month.slice(5,7)) + ' 月';
}
