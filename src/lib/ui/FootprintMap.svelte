<script lang="ts">
  import type {FootprintShare, TimedFootprint} from '../types.ts';
  import {fmt} from './format.ts';
  import Metrics from './Metrics.svelte';
  import StatsMap from './StatsMap.svelte';
  export let footprint: TimedFootprint | FootprintShare;
</script>

<div class="summary">
  <Metrics items={[
    ['总里程',fmt(footprint.totals?.distance),footprint.totals ? 'km' : undefined],
    [footprint.totals ? '充电次数' : '地图标记的充电次数',fmt(footprint.totals?.charges ?? footprint.charges.length),'次']
  ]}/>
</div>
<StatsMap cells={footprint.cells} markers={footprint.charges.map(charge => ({...charge,kind:'charge'}))} showUnknownChargeInLegend={false} tall/>

<style>
  .summary {margin-bottom:16px}
  .summary :global(.tm-metrics) {grid-template-columns:repeat(2,minmax(0,1fr))}
</style>
