<script lang="ts">
  import TrackMap from '$lib/TrackMap.svelte';
  import Chart from '$lib/Chart.svelte';
  import ChargeCurve from './ChargeCurve.svelte';
  import Metrics from './Metrics.svelte';
  import {driveChartPoints, driveElevationPoints, driveElevationReading, drivePowerReading, driveSpeedReading, driveTimeDistance} from './drive-readout.ts';
  import {celsius,driveWhPerKm,fmt,localDate,metricRange,when,minutes} from './format.ts';
  import './ui.css';
  import type { Point, TripData } from '$lib/types.ts';
  export let data: TripData;
  let leg = 'all';
  let previous: TripData | undefined;
  let focusedSample: Point | undefined;
  $: if (previous !== data) {previous = data; leg = 'all';}
  $: drives = data.drive ? [data.drive] : data.drives || [];
  $: charges = data.charges || [];
  $: active = drives.find(d => 'd' + d.id === leg);
  $: charge = charges.find(c => 'c' + c.id === leg);
  $: positions = active ? (data.positions || []).filter(p => p.driveId === active.id || (p.time >= active.start && p.time <= active.end)) : (data.positions || []);
  $: driveId = active?.id ?? data.drive?.id;
  $: chartPoints = charge ? [] : driveElevationPoints(driveChartPoints(positions, driveId, data.drive?.startRatedRange), driveId);
  $: chargePoints = (data.chargePoints || []).filter(p => p.chargeId === charge?.id);
  const driveSeries = [
    {key:'speed',label:'速度',unit:'km/h',formatSample:driveSpeedReading},
    {key:'ratedRange',label:'表显里程',unit:'km',area:'plain',areaComparison:{
      key:'ratedRangeAdvantage',positive:'var(--power-negative)',otherwise:'var(--power-positive)'
    }}
  ] as const;
  const drivePower = {key:'power',label:'功率',unit:'kW',area:'signed'} as const;
  const elevation = {key:'elevation',label:'海拔',unit:'m',area:'plain'} as const;
  const elevationChange = {key:'elevationChange',label:'海拔',unit:'m',area:'signed'} as const;
  let elevationMode = 'absolute';

  function driveTimeRange(start: number, end: number) {
    const [startDay, startTime] = localDate(start,true).split('T');
    const [endDay, endTime] = localDate(end,true).split('T');
    const cutoff = new Date();
    const day = cutoff.getDate();
    cutoff.setMonth(cutoff.getMonth() - 2, 0);
    cutoff.setDate(Math.min(day, cutoff.getDate()));
    const date = (startDay >= localDate(cutoff) ? startDay.slice(5) : startDay).replaceAll('-', '/');
    return date + ' ' + startTime + ' - ' + (startDay===endDay ? '' : '次日 ') + endTime;
  }
</script>
<div class="tm-stack">
  {#if data.drive}
    {@const drive = data.drive}
    {@const startTemperature = positions[0]?.temperature}
    {@const endTemperature = positions.at(-1)?.temperature}
    {@const odometer = metricRange(drive.startOdometer,drive.endOdometer,'km')}
    <section class="tm-panel drive-summary">
      <h2>
        {drive.from || '起点'}{#if startTemperature != null}<small>&nbsp;{celsius(startTemperature)}</small>{/if}
        →
        {drive.to || '终点'}{#if endTemperature != null}<small>&nbsp;{celsius(endTemperature)}</small>{/if}
      </h2>
      <Metrics smallerRangeEnd items={[
        ['行驶里程',fmt(drive.distance),'km'],
        ['时长',minutes(drive.duration)],
        ['能耗',fmt(driveWhPerKm(drive)),'Wh/km'],
        ['均速',fmt(drive.averageSpeed),'km/h'],
        ['电量',metricRange(drive.startSoc,drive.endSoc,'%')],
        ['表显里程',metricRange(drive.startRatedRange,drive.endRatedRange,'km')]
      ]}/>
      <p class="tm-msg drive-meta">
        <span>{driveTimeRange(drive.start,drive.end)}</span>
        {#if typeof odometer !== 'string'}<span>{odometer.start.replace(/km$/, '')} - {odometer.end}</span>{/if}
      </p>
    </section>
  {:else if drives.length}
    <section class="tm-panel">
      <h2>行程摘要</h2>
      <Metrics items={[
        ['行驶里程',fmt(drives.reduce((n,d)=>n+Number(d.distance || 0),0)),'km'],
        ['驾驶时长',minutes(drives.reduce((n,d)=>n+Number(d.duration || 0),0))],
        ['驾驶次数',drives.length,'次']
      ]}/>
    </section>
  {/if}
  {#if !data.drive && (drives.length || charges.length)}
    <section class="tm-panel"><div class="tm-form"><label>查看行程片段
      <select bind:value={leg}><option value="all">全部行程</option>
        {#each drives as d}<option value={'d'+d.id}>{when(d.start)} · {d.from || '起点'} → {d.to || '终点'}</option>{/each}
        {#each charges as c}<option value={'c'+c.id}>{when(c.start)} · 充电 · {fmt(c.energy)} kWh</option>{/each}
      </select></label></div>
      {#if active}<p class="tm-msg">{fmt(active.distance)} km · {minutes(active.duration)}</p>{/if}
      {#if charge}<p class="tm-msg">{charge.address || '充电'} · {fmt(charge.energy)} kWh · {minutes(charge.duration)}</p>{/if}
    </section>
  {/if}
  {#if !charge}
    <section class="tm-panel"><h2>行驶轨迹</h2>{#if positions.length}<TrackMap {positions} highlight={focusedSample}/>{:else}<div class="tm-empty">这个时段没有位置记录</div>{/if}</section>
    {#if positions.length}
      <section class="tm-panel">
        <h2>驾驶曲线</h2>
        <Chart points={chartPoints} series={driveSeries} lowerSeries={drivePower}
          onSampleFocus={sample => focusedSample = sample}
          bottomSeries={elevationMode === 'change' ? elevationChange : elevation}
          formatTime={(_, point) => driveTimeDistance(point)}
          formatLowerSample={drivePowerReading} formatBottomSample={driveElevationReading}>
          {#snippet metricOptions()}
            <div class="elevation-mode" role="group" aria-label="海拔图显示方式">
              <button type="button" aria-pressed={elevationMode === 'absolute'} onclick={() => elevationMode = 'absolute'}>海拔</button>
              <button type="button" aria-pressed={elevationMode === 'change'} onclick={() => elevationMode = 'change'}>海拔变化</button>
            </div>
          {/snippet}
        </Chart>
      </section>
    {/if}
  {:else}
    <ChargeCurve points={chargePoints}/>
  {/if}
</div>

<style>
  .elevation-mode {display:flex;gap:5px}
  .drive-summary {container:drive-summary / inline-size}
  .drive-summary h2 small {font-size:.75em;font-weight:400}
  .drive-meta {display:flex;flex-wrap:wrap;gap:2px 12px}
  .drive-summary :global(.tm-metrics) {grid-template-columns:repeat(2,minmax(0,1fr))}
  .drive-summary :global(.tm-metric) {padding:11px 9px;overflow-wrap:anywhere}
  .drive-summary :global(.tm-metric strong) {font-size:clamp(18px,4.5cqi,28px)}
  @container drive-summary (min-width:645px) {
    .drive-summary :global(.tm-metrics) {grid-template-columns:repeat(3,minmax(0,1fr))}
  }
</style>

