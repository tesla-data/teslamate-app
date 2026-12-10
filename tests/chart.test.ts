import {test,expect} from 'bun:test';
import {timeline,chartPaths,areaColorStops} from '../src/lib/timeline.ts';
test('compresses long gaps, preserves real intervals and breaks missing metrics',()=>{
 const values=[0,1000,3000,1000000,1001000].map((time,i)=>({time,power:i===1?null:i}));
 const t=timeline(values);
 expect(t[2].x-t[0].x).toBe(3000);
 expect(t[3].gap).toBe(true);
 expect(t[3].x-t[2].x).toBeLessThan(10000);
 const paths=chartPaths(t,'power',p=>p.x,v=>v);
 expect(paths.line.match(/M/g)?.length).toBe(3);
 expect(paths.area).toBe('');
});

test('power areas close to zero separately across missing samples and folded time gaps', () => {
  const samples = [
    {time:0, power:5}, {time:1, power:-5}, {time:2, power:null},
    {time:3, power:4}, {time:4, power:6}, {time:900000, power:-3}, {time:900001, power:-2}
  ];
  const paths = chartPaths(timeline(samples), 'power', p => p.x, v => 10-v, 10);
  const runs = paths.area.split('Z').map(s => s.trim()).filter(Boolean);
  expect(runs).toEqual([
    'M0.00 5.00 L1.00 15.00 L1.00 10.00 L0.00 10.00',
    'M3.00 6.00 L4.00 4.00 L4.00 10.00 L3.00 10.00',
    'M7.00 13.00 L8.00 12.00 L8.00 10.00 L7.00 10.00'
  ]);
});

test('area colors switch where the comparison crosses zero without blending or bridging gaps', () => {
  const rows = timeline([
    {time:0,ratedRange:300,ratedRangeAdvantage:0},
    {time:10,ratedRange:299,ratedRangeAdvantage:2},
    {time:20,ratedRange:296,ratedRangeAdvantage:-2},
    {time:30,ratedRange:null,ratedRangeAdvantage:null},
    {time:40,ratedRange:294,ratedRangeAdvantage:3},
    {time:900000,ratedRange:290,ratedRangeAdvantage:-3}
  ]);
  expect(areaColorStops(rows,'ratedRange',p=>p.x,{key:'ratedRangeAdvantage',positive:'green',otherwise:'yellow'})).toEqual([
    {x:0,color:'yellow'},
    {x:0,color:'yellow'}, {x:0,color:'green'},
    {x:15,color:'green'}, {x:15,color:'yellow'},
    {x:40,color:'yellow'}, {x:40,color:'green'},
    {x:70,color:'green'}, {x:70,color:'yellow'}
  ]);
});
