<script lang="ts">
  import type {Snippet} from 'svelte';
  import TrackMap from '$lib/TrackMap.svelte';
  import ChargeCurve from './ChargeCurve.svelte';
  import chargePin from './charge-pin.svg';
  import Metrics from './Metrics.svelte';
  import Icon from './Icon.svelte';
  import type {DataMap} from '$lib/types.ts';
  import {fmt,metricRange,minutes,when} from './format.ts';

  export let detail: DataMap['charge'];
  export let share: Snippet | undefined = undefined;
  $: charge=detail.charge;
  $: averagePower=charge.energy != null && charge.duration != null && charge.duration > 0
    ? charge.energy * 60 / charge.duration : null;
</script>

      <section class="tm-panel charge-summary">
        <div class="charge-heading">
          <div class="charge-location">
            <h2>{charge.address || '充电详情'}{#if charge.mode==='dc'}<span class="dc-bolt" role="img" aria-label="直流充电" title="直流充电"><Icon name="bolt" size={14}/></span>{/if}</h2>
            <p class="tm-msg">{when(charge.start)} — {when(charge.end)}</p>
          </div>
          {@render share?.()}
        </div>
        <Metrics items={[
          ['充入电量',fmt(charge.energy),'kWh'],['时长',minutes(charge.duration)],
          ['平均功率',fmt(averagePower),'kW'],['温度',fmt(charge.averageOutsideTemperature),'°C'],
          ['电量',metricRange(charge.startSoc,charge.endSoc,'%')],
          ['表显里程',metricRange(charge.startRatedRange,charge.endRatedRange,'km')]
        ]}/>
      </section>
      <section class="tm-panel"><h2>充电位置</h2>
        <TrackMap marker={{lat:charge.lat,lon:charge.lon,icon:chargePin,label:'充电位置地图',grayscale:charge.mode==='ac'}}/>
      </section>
      <ChargeCurve points={detail.points ?? []}/>

<style>
  .charge-heading {display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:16px}
  .charge-location {display:grid;gap:4px;min-width:0;overflow-wrap:anywhere}
  .charge-location h2,.charge-location p {margin:0}
  .dc-bolt {display:inline-flex;align-items:center;height:1lh;vertical-align:top;margin-inline-start:.3em;color:var(--accent)}
  .charge-summary {container:charge-summary / inline-size}
  .charge-summary :global(.tm-metrics) {grid-template-columns:repeat(2,minmax(0,1fr))}
  .charge-summary :global(.tm-metric) {padding:11px 9px;overflow-wrap:anywhere}
  .charge-summary :global(.tm-metric strong) {font-size:clamp(18px,4.5cqi,28px)}
  @container charge-summary (min-width:645px) {
    .charge-summary :global(.tm-metrics) {grid-template-columns:repeat(3,minmax(0,1fr))}
  }
</style>
