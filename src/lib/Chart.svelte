<script lang="ts" generics="Sample extends ChartSample">
  import type { Snippet } from 'svelte';
  import type { ChartSample, ChartSeries, PlotPoint } from './timeline.ts';
  import {timeline, linePath, valid} from './timeline.ts';
  export let points: readonly Sample[] = [];
  export let series: readonly ChartSeries<NoInfer<Sample>>[] = [];
  export let showMetricButtons = true;
  export let compress = true;
  export let xKey: keyof ChartSample & keyof NoInfer<Sample> = 'time';
  export let xUnit = '';
  export let formatTime = (ts: number)=>new Date(Number(ts)).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
  export let formatSample: ((point: PlotPoint<Sample>, value: number | null, measurement: string) => string) | undefined = undefined;
  export let sampleIndicator: Snippet<[PlotPoint<Sample>]> | undefined = undefined;
  let active: number | null = null;
  let selected = '';
  $: metric = series.find(s=>s.key === selected) || series[0];
  $: rows = xKey==='time' ? timeline(points || [], compress) :
    (points || []).filter(p=>valid(p[xKey])).map(p=>({...p,x:Number(p[xKey]),gap:false,gapDuration:0})).sort((a,b)=>a.x-b.x);
  $: {rows;active=null;}
  $: start = rows[0]?.x || 0;
  $: span = (rows.at(-1)?.x ?? start) - start || 1;
  $: values = metric ? rows.filter(r=>valid(r[metric.key])).map(r=>Number(r[metric.key])) : [];
  $: low = values.reduce((a,b)=>Math.min(a,b), Infinity);
  $: high = values.reduce((a,b)=>Math.max(a,b), -Infinity);
  $: y = (v: number)=>high===low ? 79 : 145 - (v-low)/(high-low)*130;
  $: x = (row: PlotPoint)=>12+(row.x-start)/span*576;
  $: path = metric && values.length ? linePath(rows,metric.key,x,y) : '';
  $: axisLabel = (row: PlotPoint)=>xKey==='time' ? formatTime(row.time) :
    Number(row[xKey]).toLocaleString('zh-CN',{maximumFractionDigits:xKey==='odometer' ? 0 : 1})+' '+xUnit;
  function inspect(e: PointerEvent & { currentTarget: SVGSVGElement }) {
    if (!rows.length) return;
    const rect=e.currentTarget.getBoundingClientRect();
    const target=start+((e.clientX-rect.left)/rect.width*600-12)*span/576;
    let left=0,right=rows.length-1;
    while(left<right){const mid=Math.floor((left+right)/2); if(rows[mid].x<target)left=mid+1;else right=mid;}
    active=left && target-rows[left-1].x < rows[left].x-target ? left-1 : left;
  }
  function key(e: KeyboardEvent) {
    if(!['ArrowLeft','ArrowRight'].includes(e.key))return;
    e.preventDefault();
    active=Math.min(rows.length-1,Math.max(0,(active ?? 0)+(e.key==='ArrowLeft'?-1:1)));
  }
  $: focus = active === null ? undefined : rows[active];
  $: focusedValue = focus && metric && valid(focus[metric.key]) ? Number(focus[metric.key]) : null;
  $: focusedTime = focus ? formatTime(focus.time) : '';
  $: measurement = `${focusedValue?.toLocaleString('zh-CN',{maximumFractionDigits:2}) ?? '无数据'} ${metric?.unit || ''}`;
  $: sampleReadout = focus && formatSample
    ? formatSample(focus, focusedValue, measurement) : `${focusedTime} · ${measurement}`;
</script>
<div class="telemetry">
  {#if showMetricButtons}
  <div class="metrics" aria-label="图表指标">
    {#each series as s}<button type="button" class:chosen={metric===s} aria-pressed={metric===s} on:click={()=>{selected=s.key;active=null}}>{s.label}</button>{/each}
  </div>
  {/if}
  {#if path}
  <div class="readout">{#if focus}{sampleReadout}{@render sampleIndicator?.(focus)}{:else}{low.toLocaleString('zh-CN',{maximumFractionDigits:1})} – {high.toLocaleString('zh-CN',{maximumFractionDigits:1})} {metric.unit || ''}{/if}</div>
  <svg class="plot" viewBox="0 0 600 160" preserveAspectRatio="none" role="slider" aria-label={metric.label} aria-valuemin="0" aria-valuemax={rows.length-1} aria-valuenow={active??0} aria-valuetext={focus ? (formatSample ? sampleReadout : focusedTime) : '选择采样点'} tabindex="0" on:keydown={key} on:pointermove={inspect} on:pointerdown={inspect}>
    {#each [15,80,145] as at}<line x1="0" x2="600" y1={at} y2={at} class="grid"/>{/each}
    {#each rows.filter(r=>r.gap) as r}<line x1={x(r)-1} x2={x(r)-1} y1="10" y2="150" class="break"><title>无数据 {Math.round(r.gapDuration/60000)} 分钟 · {formatTime(r.time)}</title></line>{/each}
    <path d={path} fill="none" stroke="var(--accent,#187c65)" stroke-width="2.2" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
    {#if values.length===1}{@const single=rows.find(r=>valid(r[metric.key]))}{#if single}<circle cx={x(single)} cy={y(values[0])} r="3" fill="currentColor"/>{/if}{/if}
    {#if focus}<line x1={x(focus)} x2={x(focus)} y1="0" y2="155" class="cursor"/>
    {#if valid(focus[metric.key])}<circle cx={x(focus)} cy={y(Number(focus[metric.key]))} r="3" fill="currentColor"/>{/if}{/if}
  </svg>
  <div class="axis"><span>{axisLabel(rows[0])}</span><span>{axisLabel(rows[rows.length-1])}</span></div>
  {#if rows.some(r=>r.gap)}<small>虚线表示已折叠的无采样时段</small>{/if}
  {:else}<p>暂无此指标的采样数据</p>{/if}
</div>
<style>
.telemetry{min-width:0}.metrics{display:flex;gap:5px;flex-wrap:wrap}.metrics button{font:inherit;font-size:.78rem;padding:4px 9px;border:1px solid var(--line,#ddd);border-radius:5px;color:inherit;background:transparent;cursor:pointer}.metrics .chosen{color:var(--accent,#187c65);border-color:currentColor}.plot{width:100%;height:clamp(145px,20vw,215px);touch-action:pan-y}.grid{stroke:var(--line,#ddd);stroke-width:.7}.break,.cursor{stroke:currentColor;opacity:.45;stroke-dasharray:3 4}.readout,.axis,small,p{font-size:.78rem;color:var(--muted,#747975)}.readout{margin:.6rem 0 .2rem;font-variant-numeric:tabular-nums}.axis{display:flex;justify-content:space-between}
</style>
