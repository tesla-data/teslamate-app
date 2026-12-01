export interface ChartSample {
  time: number;
  speed?: number | null;
  power?: number | null;
  soc?: number | null;
  distance?: number | null;
  capacity?: number | null;
  odometer?: number | null;
}

export type ChartSeries<Sample extends ChartSample> = {
  key: keyof ChartSample & keyof Sample;
  label: string;
  unit?: string;
};
export type PlotPoint<Sample extends ChartSample = ChartSample> = Sample & { x: number; gap: boolean; gapDuration: number };

export const valid = (v: unknown) => v != null && v !== '' && Number.isFinite(Number(v));

export function timeline<Sample extends ChartSample>(points: readonly Sample[], compress = true): PlotPoint<Sample>[] {
  const rows = points.filter(p => valid(p.time)).slice().sort((a,b)=>a.time-b.time);
  const deltas = rows.slice(1).map((p,i)=>p.time-rows[i].time).filter(d=>d>0).sort((a,b)=>a-b);
  const step = deltas[Math.floor((deltas.length-1)/2)] || 1000;
  let x = 0;
  return rows.map((p,i) => {
    const dt = i ? p.time-rows[i-1].time : 0;
    const gap = compress && dt > Math.max(step*8, 120000);
    x += gap ? step*3 : dt;
    return {...p,x,gap,gapDuration:gap ? dt : 0};
  });
}

// Keep first/last and both extrema in each screen column, independently per
// uninterrupted run. A narrow power spike or a missing value must survive.
export function linePath(rows: readonly PlotPoint[], key: keyof ChartSample, scaleX: (p: PlotPoint) => number, scaleY: (value: number) => number): string {
  const paths: string[] = [];
  let bucket: { x: number; value: number }[] = [];
  let col: number | null = null, drawing = false;
  function flush() {
    if (!bucket.length) return;
    let min=0,max=0;
    for(let i=1;i<bucket.length;i++) {
      if(bucket[i].value<bucket[min].value) min=i;
      if(bucket[i].value>bucket[max].value) max=i;
    }
    const keep=[...new Set([0,min,max,bucket.length-1])].sort((a,b)=>a-b);
    for (const i of keep) {
      const p=bucket[i];
      paths.push((drawing?'L':'M')+p.x.toFixed(2)+' '+scaleY(p.value).toFixed(2));
      drawing=true;
    }
    bucket=[];
  }
  for(const row of rows) {
    if(row.gap || !valid(row[key])) {flush();drawing=false;}
    if(!valid(row[key])) continue;
    const x=scaleX(row), next=Math.floor(x);
    if(next!==col) flush();
    col=next;
    bucket.push({x,value:Number(row[key])});
  }
  flush();
  return paths.join(' ');
}
