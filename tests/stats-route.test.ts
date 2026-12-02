import {test,expect} from 'bun:test';
import {parseStatsRoute,statsHash,monthRange} from '../src/lib/ui/stats-route.ts';

test('statistics links round trip the month map, day map and selected charge',()=>{
  const route=parseStatsRoute('#stats?month=2026-11&day=2026-11-30&monthView=map&dayView=map&focus=charge-8&detail=1');
  expect(route).toEqual({month:'2026-11',day:'2026-11-30',monthView:'map',dayView:'map',focus:{kind:'charge',id:8},detail:true});
  expect(parseStatsRoute(statsHash(route))).toEqual(route);
});
test('out-of-month or impossible dates cannot open a stale detail',()=>{
  for(const day of ['2026-02-29','2026-03-01']){
    const route=parseStatsRoute('#stats?month=2026-02&day='+day+'&focus=drive-7&detail=1');
    expect([route.day,route.focus,route.detail]).toEqual([null,null,false]);
  }
  expect(parseStatsRoute('#stats?month=2026-13').month).toBeNull();
});
test('month boundaries are consecutive local midnights including leap days',()=>{
  expect(monthRange('2024-02')).toEqual({from:+new Date(2024,1,1),to:+new Date(2024,2,1)});
});
