<script lang="ts">
  import type {PeriodSummary} from '../types.ts';
  import {celsius,fmt,minutes} from './format.ts';
  import Icon from './Icon.svelte';

  export let title: string;
  export let backLabel = '';
  export let onBack: (() => void) | undefined = undefined;
  export let summary: PeriodSummary | undefined;
  export let showAverageSpeed = false;
</script>

<section class="tm-panel period">
  {#if onBack}<button type="button" class="back" on:click={onBack}><Icon name="back" size={14}/>{backLabel}</button>{/if}
  <div class="period-head"><h2>{title}</h2><slot/></div>
  {#if summary}
    <dl class:with-average-speed={showAverageSpeed}>
      <div><dt>行驶里程</dt><dd>{fmt(summary.distance)} <small>km</small></dd></div>
      <div><dt>平均能耗</dt><dd>{fmt(summary.whPerKm)} <small>Wh/km</small></dd></div>
      <div><dt>驾驶时长</dt><dd>{minutes(summary.duration)}</dd></div>
      {#if showAverageSpeed}
        {@const averageSpeed = summary.duration > 0 ? summary.distance * 60 / summary.duration : null}
        <div><dt>平均时速</dt><dd>{fmt(averageSpeed)} <small>km/h</small></dd></div>
      {/if}
      <div><dt>充入电量</dt><dd>{fmt(summary.chargeEnergy)} <small>kWh</small></dd></div>
      <div><dt>平均气温</dt><dd>{celsius(summary.averageOutsideTemperature)}</dd></div>
    </dl>
  {/if}
</section>

<style>
  .back {display:inline-flex;gap:4px;align-items:center;border:0;background:transparent;color:var(--accent);padding:4px 0;font-size:13px;font-weight:600}
  .period-head {display:flex;align-items:center;justify-content:space-between;gap:8px;margin:6px 0 0}
  .period h2 {margin:0;font-size:clamp(20px,2.5vw,28px)}
  dl {display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:14px 10px;border-top:1px solid var(--line);margin:16px 0 0;padding-top:14px}
  dl.with-average-speed {grid-template-columns:repeat(6,minmax(0,1fr))}
  dt,dd small {font-size:12px;color:var(--muted);font-weight:normal}
  dd {margin:3px 0 0;font-size:clamp(16px,1.65vw,23px);font-weight:620;font-variant-numeric:tabular-nums;line-height:1.4}
  @media(max-width:530px) {dl,dl.with-average-speed {grid-template-columns:repeat(2,minmax(0,1fr))}}
</style>
