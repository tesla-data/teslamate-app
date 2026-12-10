export interface ChartSample {
  time: number;
  speed?: number | null;
  power?: number | null;
  soc?: number | null;
  distance?: number | null;
  capacity?: number | null;
  odometer?: number | null;
  elevation?: number | null;
  elevationChange?: number | null;
  ratedRange?: number | null;
  ratedRangeAdvantage?: number | null;
}

type AreaComparison = {key: keyof ChartSample; positive: string; otherwise: string};
export type AreaColorStop = {x: number; color: string};
export type SampleFormatter<Sample extends ChartSample> = (point: PlotPoint<Sample>, value: number | null, measurement: string) => string;
export type ChartSeries<Sample extends ChartSample> = {
  key: keyof ChartSample & keyof Sample;
  label: string;
  unit?: string;
  area?: 'plain' | 'signed';
  areaComparison?: AreaComparison;
  formatSample?: SampleFormatter<Sample>;
};
export type PlotPoint<Sample extends ChartSample = ChartSample> = Sample & { x: number; gap: boolean; gapDuration: number };

export const valid = (v: unknown) => v != null && v !== '' && Number.isFinite(Number(v));

export function areaColorStops(rows: readonly PlotPoint[], key: keyof ChartSample, scaleX: (row: PlotPoint) => number,
  comparison: AreaComparison): AreaColorStop[] {
  let color = comparison.otherwise;
  const stops = [{x:0,color}];
  let previous: {x: number; score: number | null} | undefined;
  for (const row of rows) {
    const hasValue = valid(row[key]);
    if (row.gap || !hasValue) previous = undefined;
    if (!hasValue) continue;
    const x = scaleX(row);
    const score = row[comparison.key] ?? null;
    const next = score != null && score > 0 ? comparison.positive : comparison.otherwise;
    if (next !== color) {
      const crossing = previous && previous.score != null && score != null
        ? previous.x + (x - previous.x) * previous.score / (previous.score - score)
        : x;
      stops.push({x:crossing,color},{x:crossing,color:next});
      color = next;
    }
    previous = {x,score};
  }
  return stops;
}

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
export function chartPaths(rows: readonly PlotPoint[], key: keyof ChartSample, scaleX: (p: PlotPoint) => number, scaleY: (value: number) => number, baseline?: number) {
  const lines: string[] = [];
  const areas: string[] = [];
  const run: string[] = [];
  const zeroY = baseline?.toFixed(2);
  let firstX = '', lastX = '';
  let bucket: { x: number; value: number }[] = [];
  let col: number | null = null;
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
      lastX=p.x.toFixed(2);
      if (!run.length) firstX=lastX;
      run.push((run.length?'L':'M')+lastX+' '+scaleY(p.value).toFixed(2));
    }
    bucket=[];
  }
  function finishRun() {
    flush();
    if (!run.length) return;
    const line = run.join(' ');
    lines.push(line);
    if (zeroY !== undefined) areas.push(`${line} L${lastX} ${zeroY} L${firstX} ${zeroY} Z`);
    run.length = 0;
  }
  for(const row of rows) {
    const hasValue = valid(row[key]);
    if(row.gap || !hasValue) finishRun();
    if(!hasValue) continue;
    const x=scaleX(row), next=Math.floor(x);
    if(next!==col) flush();
    col=next;
    bucket.push({x,value:Number(row[key])});
  }
  finishRun();
  return { line: lines.join(' '), area: areas.join(' ') };
}
