<script lang="ts">
  import type {PeriodStat,FootprintCell,StatMarker} from '../types.ts';
  import {celsius,fmt,localDate} from './format.ts';
  import Icon from './Icon.svelte';
  import StatsMap from './StatsMap.svelte';
  import StatsMode from './StatsMode.svelte';
  import StatsPeriodHeader from './StatsPeriodHeader.svelte';
  import {monthLabel} from './stats-route.ts';
  import './stats-layout.css';

  export let month: string;
  export let summary: PeriodStat | undefined;
  export let days: PeriodStat[] | undefined;
  export let cells: FootprintCell[] | undefined;
  export let markers: StatMarker[] | undefined;
  export let mode: 'list' | 'map';
  export let onMode: (mode: 'list' | 'map') => void;
  export let onDay: (day: string, fromMap: boolean, focus?: {kind:'drive' | 'charge'; id:number}) => void;
  export let onMonth: (month: string) => void;
  export let onBack: () => void;

  const weekday = new Intl.DateTimeFormat('zh-CN',{weekday:'short'});
  $: orderedDays = [...(days ?? [])].sort((a,b) => b.period.localeCompare(a.period));
  function shiftMonth(offset: number) {
    const date = new Date(month + '-01T12:00:00');
    date.setMonth(date.getMonth() + offset);
    onMonth(localDate(date).slice(0,7));
  }
  function openMarker(marker: StatMarker) {
    onDay(localDate(marker.time),true,{kind:marker.kind === 'charge' ? 'charge' : 'drive',id:marker.id});
  }
</script>

<div class="tm-stack">
  <StatsPeriodHeader title={monthLabel(month)} backLabel="返回年度统计" {onBack} {summary}>
    <div class="month-nav">
      <slot name="monthShare"/>
      <button type="button" class="tm-icon-button" aria-label="上个月" on:click={() => shiftMonth(-1)}><Icon name="back" size={16}/></button>
      <button type="button" class="tm-icon-button" aria-label="下个月" on:click={() => shiftMonth(1)}><Icon name="arrow" size={16}/></button>
    </div>
  </StatsPeriodHeader>
  <StatsMode {mode} {onMode}/>
  <div class="stats-split" class:is-list={mode === 'list'} class:is-map={mode === 'map'}>
    <section class="tm-panel stats-list-panel">
      <div class="stats-panel-title"><h2>每日记录</h2>{#if days}<span>{fmt(days.length)} 天</span>{/if}</div>
      {#if !days}<slot name="daysStatus"/>{:else}
      {#each orderedDays as row (row.period)}
        <button type="button" class="date-row" on:click={() => onDay(row.period,false)}>
          <span class="date"><strong>{Number(row.period.slice(-2))} 日</strong><small>{weekday.format(new Date(row.period + 'T12:00:00'))}</small></span>
          <span class="activity"><strong>{fmt(row.distance)} <small>km</small></strong><small>行程 {row.drives} · 充电 {row.charges} · 日均气温 {celsius(row.averageOutsideTemperature)}</small></span>
          <Icon name="arrow" size={14}/>
        </button>
      {:else}
        <div class="tm-empty">本月暂无行驶或充电记录</div>
      {/each}
      {/if}
    </section>
    <section class="tm-panel stats-map-panel">
      <div class="stats-panel-title"><h2>本月足迹</h2></div>
      {#if cells && markers}
        <StatsMap {cells} {markers} showUnknownChargeInLegend={false} onCell={time => onDay(localDate(time),true)} onMarker={openMarker}/>
      {:else}
        <slot name="mapStatus"/>
      {/if}
    </section>
  </div>
</div>

<style>
  .month-nav {display:flex;flex-wrap:wrap;justify-content:flex-end;gap:6px}
  .date-row {width:100%;display:grid;grid-template-columns:auto 1fr 14px;gap:12px;align-items:center;text-align:left;background:transparent;border:0;border-bottom:1px solid var(--line);padding:12px 3px}
  .date-row:last-child {border-bottom:0}
  .date-row:hover {background:var(--surface-alt);color:var(--accent)}
  .date,.activity {display:grid;gap:2px}
  .activity {justify-items:end}
  .date-row strong {font-size:15px;font-variant-numeric:tabular-nums}
  .date-row small {color:var(--muted);font-weight:normal;font-size:12px}
  .date-row :global(svg) {color:var(--muted)}
</style>
