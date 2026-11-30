import {test,expect} from 'bun:test';
import {timeline,linePath} from '../src/lib/timeline.ts';
test('compresses long gaps, preserves real intervals and breaks missing metrics',()=>{
 const values=[0,1000,3000,1000000,1001000].map((time,i)=>({time,power:i===1?null:i}));
 const t=timeline(values);
 expect(t[2].x-t[0].x).toBe(3000);
 expect(t[3].gap).toBe(true);
 expect(t[3].x-t[2].x).toBeLessThan(10000);
 expect(linePath(t,'power',p=>p.x,v=>v).match(/M/g)?.length).toBe(3);
});
