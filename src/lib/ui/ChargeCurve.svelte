<script lang="ts">
  import Chart from '$lib/Chart.svelte';
  import type { ChargePoint } from '$lib/types.ts';
  import Icon from './Icon.svelte';

  export let points: ChargePoint[];

  const series = [{key:'power',label:'充电功率',unit:'kW'},{key:'soc',label:'电量',unit:'%'}] as const;
  const number = new Intl.NumberFormat('zh-CN', {maximumFractionDigits:2});
  const oneDecimal = new Intl.NumberFormat('zh-CN', {minimumFractionDigits:1, maximumFractionDigits:1});
  const clock = new Intl.DateTimeFormat('zh-CN', {hour:'2-digit', minute:'2-digit', hourCycle:'h23'});
  const reading = (value: number | null | undefined, unit: string, formatter = number) =>
    `${value == null ? '—' : formatter.format(value)}${unit}`;

  function sampleTime(time: number) {
    const date = new Date(time);
    return Number.isFinite(date.getTime()) ? clock.format(date) : '—';
  }

  function readSample(point: ChargePoint) {
    return [sampleTime(point.time), reading(point.temperature,'\u00a0°C'), reading(point.ratedRange,'\u00a0km',oneDecimal),
      reading(point.soc,'%'), reading(point.power,'\u00a0kW'), reading(point.energyAdded,'\u00a0kWh',oneDecimal)].join(' · ');
  }
</script>

<section class="tm-panel">
  <h2>充电曲线</h2>
  {#if points.length}
    <Chart {points} {series} formatTime={sampleTime} formatSample={readSample}>
      {#snippet sampleIndicator(point)}
        {#if point.heating}
          <span class="heat" role="img" aria-label="电池加热" title="电池加热"><Icon name="heat" size={14}/></span>
        {/if}
      {/snippet}
    </Chart>
  {:else}<div class="tm-empty">没有充电采样记录</div>{/if}
</section>

<style>
  .heat {display:inline-flex;align-items:center;height:1lh;vertical-align:top;margin-inline-start:.35em;color:#c96c27}
</style>
