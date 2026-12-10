<script lang="ts" generics="Sample extends ChartSample">
  import type { Snippet } from 'svelte';
  import type { ChartSample, ChartSeries, PlotPoint, SampleFormatter } from './timeline.ts';
  import {timeline, chartPaths, areaColorStops, valid} from './timeline.ts';
  import PowerArea from './ui/PowerArea.svelte';
  export let points: readonly Sample[] = [];
  export let series: readonly ChartSeries<NoInfer<Sample>>[] = [];
  export let lowerSeries: ChartSeries<NoInfer<Sample>> | undefined = undefined;
  export let bottomSeries: ChartSeries<NoInfer<Sample>> | undefined = undefined;
  export let metricOptions: Snippet | undefined = undefined;
  export let showMetricButtons = true;
  export let compress = true;
  export let xKey: keyof ChartSample & keyof NoInfer<Sample> = 'time';
  export let xUnit = '';
  export let formatTime: (ts: number, point: PlotPoint<Sample>) => string = ts=>new Date(Number(ts)).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
  export let formatSample: SampleFormatter<Sample> | undefined = undefined;
  export let formatLowerSample: SampleFormatter<Sample> | undefined = undefined;
  export let formatBottomSample: SampleFormatter<Sample> | undefined = undefined;
  export let sampleIndicator: Snippet<[PlotPoint<Sample>]> | undefined = undefined;
  export let onSampleFocus: ((sample: Sample | undefined) => void) | undefined = undefined;
  let active: number | null = null;
  let selected = '';
  $: metric = series.find(s=>s.key === selected) || series[0];
  $: rows = xKey==='time' ? timeline(points || [], compress) :
    (points || []).filter(p=>valid(p[xKey])).map(p=>({...p,x:Number(p[xKey]),gap:false,gapDuration:0})).sort((a,b)=>a.x-b.x);
  $: {rows;active=null;}
  $: start = rows[0]?.x || 0;
  $: span = (rows.at(-1)?.x ?? start) - start || 1;
  $: x = (row: PlotPoint)=>12+(row.x-start)/span*576;
  $: gaps = rows.filter(row => row.gap);
  $: plots = [metric, lowerSeries, bottomSeries].flatMap(item => item ? [makePlot(item, rows, x)] : []);
  function makePlot(series: ChartSeries<Sample>, rows: PlotPoint<Sample>[], x: (row: PlotPoint) => number) {
    const samples = rows.filter(row => valid(row[series.key]));
    const low = samples.reduce((min, row) => Math.min(min, Number(row[series.key])), Infinity);
    const high = samples.reduce((max, row) => Math.max(max, Number(row[series.key])), -Infinity);
    const signed = series.area === 'signed';
    const axisLow = signed ? Math.min(0, low) : low;
    const axisHigh = signed ? Math.max(0, high) : high;
    const y = (value: number) => axisHigh === axisLow ? 79 : 145 - (value-axisLow)/(axisHigh-axisLow)*130;
    const baseline = signed ? y(0) : 145;
    const paths = chartPaths(rows, series.key, x, y, series.area ? baseline : undefined);
    const colorStops = series.area === 'plain' && series.areaComparison
      ? areaColorStops(rows, series.key, x, series.areaComparison) : undefined;
    return { series, low, high, y, baseline, signed, paths, colorStops, single: samples.length === 1 ? samples[0] : undefined };
  }
  $: axisLabel = (row: PlotPoint<Sample>)=>xKey==='time' ? formatTime(row.time, row) :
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
  $: onSampleFocus?.(focus);
  $: focusedTime = focus ? formatTime(focus.time, focus) : '';
</script>
<div class="telemetry" class:stacked={lowerSeries !== undefined}>
  {#if showMetricButtons}
  <div class="metrics" role="group" aria-label="图表指标">
    {#each series as s}<button type="button" aria-pressed={metric===s} on:click={()=>{selected=s.key;active=null}}>{s.label}</button>{/each}
    {#if metricOptions}<div class="metric-options">{@render metricOptions()}</div>{/if}
  </div>
  {/if}
  {#each plots as {series: item, paths, low, high, y, baseline, signed, colorStops, single}}
  {@const supportingPlot = item === lowerSeries || item === bottomSeries}
  {@const plotHeight = supportingPlot ? 'var(--supporting-plot-height)' : '100px'}
  {@const focusedValue = focus && valid(focus[item.key]) ? Number(focus[item.key]) : null}
  {@const measurement = `${focusedValue?.toLocaleString('zh-CN',{maximumFractionDigits:2}) ?? '无数据'} ${item.unit || ''}`}
  {@const formatter = item.formatSample ?? (item === bottomSeries ? formatBottomSample : item === lowerSeries ? formatLowerSample : formatSample)}
  {@const sampleReadout = focus && formatter ? formatter(focus, focusedValue, measurement) :
    item === lowerSeries ? measurement : `${focusedTime} · ${measurement}`}
  <div class="readout">
    {#if supportingPlot}<strong>{item.label}</strong>{/if}
    {#if focus && (paths.line || formatter)}
      {sampleReadout}{@render sampleIndicator?.(focus)}
    {:else if paths.line}
      {low.toLocaleString('zh-CN',{maximumFractionDigits:1})} – {high.toLocaleString('zh-CN',{maximumFractionDigits:1})} {item.unit || ''}
    {/if}
  </div>
  {#if paths.line}
  <svg class="plot" style:--plot-height={plotHeight} viewBox="0 0 600 160" preserveAspectRatio="none" role="slider" aria-label={item.label} aria-valuemin="0" aria-valuemax={rows.length-1} aria-valuenow={active??0} aria-valuetext={focus ? sampleReadout : '选择采样点'} tabindex="0" on:keydown={key} on:pointermove={inspect} on:pointerdown={inspect}>
    {#each [15,80,145] as at}<line x1="0" x2="600" y1={at} y2={at} class="grid"/>{/each}
    {#if paths.area}
      <PowerArea area={paths.area} line={paths.line} {baseline} {low} {high} {signed} {colorStops}/>
    {:else}
      <path d={paths.line} fill="none" stroke="var(--accent,#187c65)" stroke-width="2.2" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
    {/if}
    {#each gaps as r}<line x1={x(r)-1} x2={x(r)-1} y1="10" y2="150" class="break"><title>无数据 {Math.round(r.gapDuration/60000)} 分钟 · {formatTime(r.time, r)}</title></line>{/each}
    {#snippet marker(point: PlotPoint, value: number)}
      <circle cx={x(point)} cy={y(value)} r="3" fill="currentColor"
        class:positive={signed && value > 0} class:negative={signed && value < 0}/>
    {/snippet}
    {#if single}{@render marker(single, Number(single[item.key]))}{/if}
    {#if focus}<line x1={x(focus)} x2={x(focus)} y1="0" y2="155" class="cursor"/>
    {#if focusedValue !== null}{@render marker(focus, focusedValue)}{/if}{/if}
  </svg>
  {:else}<p style:--plot-height={plotHeight}>暂无此指标的采样数据</p>{/if}
  {:else}<p>暂无此指标的采样数据</p>{/each}
  {#if plots.some(plot => plot.paths.line)}
    <div class="axis"><span>{axisLabel(rows[0])}</span><span>{axisLabel(rows[rows.length-1])}</span></div>
    {#if gaps.length}<small>虚线表示已折叠的无采样时段</small>{/if}
  {/if}
</div>
<style>
  .metric-options{margin-inline-start:auto}
  .stacked{--supporting-plot-height:100px}
  @media(max-width:760px){.stacked{--supporting-plot-height:75px}}
  .stacked .plot{display:block;height:var(--plot-height)}
  .stacked p{height:var(--plot-height,100px);display:grid;align-items:center;margin:0}
  .readout strong{margin-inline-end:.6em;color:var(--ink)}
circle.positive{fill:var(--power-positive)}circle.negative{fill:var(--power-negative)}
.telemetry{min-width:0}.metrics{display:flex;gap:5px;flex-wrap:wrap}.metrics :global(button){font:inherit;font-size:.78rem;padding:4px 9px;border:1px solid var(--line,#ddd);border-radius:5px;color:inherit;background:transparent;cursor:pointer}.metrics :global(button[aria-pressed="true"]){color:var(--accent,#187c65);border-color:currentColor}.plot{width:100%;height:clamp(145px,20vw,215px);touch-action:pan-y}.grid{stroke:var(--line,#ddd);stroke-width:.7}.break,.cursor{stroke:currentColor;opacity:.45;stroke-dasharray:3 4}.readout,.axis,small,p{font-size:.78rem;color:var(--muted,#747975)}.readout{margin:.6rem 0 .2rem;font-variant-numeric:tabular-nums}.axis{display:flex;justify-content:space-between}
</style>
