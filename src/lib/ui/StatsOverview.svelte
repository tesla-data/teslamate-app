<script lang="ts">
  import type {PeriodStat} from '../types.ts';
  import {celsius,fmt,minutes} from './format.ts';
  import Icon from './Icon.svelte';

  export let months: PeriodStat[];
  export let onMonth: (month: string) => void;

  function groupByYear(rows: PeriodStat[]) {
    const years = new Map<string, PeriodStat[]>();
    for (const row of [...rows].sort((a,b) => b.period.localeCompare(a.period))) {
      const year = row.period.slice(0,4);
      const group = years.get(year);
      if (group) group.push(row);
      else years.set(year,[row]);
    }
    return [...years];
  }
  function annualChargeEnergy(rows: PeriodStat[]) {
    let total = 0;
    for (const row of rows) {
      if (row.chargeEnergy == null) return null;
      total += row.chargeEnergy;
    }
    return total;
  }
  $: years = groupByYear(months);
</script>

<div class="tm-stack">
  {#each years as [year, rows], index (year)}
    <details class="tm-panel archive" open={index === 0}>
      <summary>
        <h2>
          <span>{year} 年</span>
          <span class="totals">
            <span>全年里程 <strong>{fmt(rows.reduce((sum,row) => sum + row.distance,0))}</strong> km</span>
            <span>全年充电量 <strong>{fmt(annualChargeEnergy(rows))}</strong> kWh</span>
          </span>
          <Icon name="chevronDown" size={16}/>
        </h2>
      </summary>
      <div class="column-head month-grid" aria-hidden="true">
        <span>月份</span><span>行驶里程</span><span>平均能耗</span><span class="wide">平均气温</span><span class="wide">驾驶时长</span><span class="wide">充入电量</span><span></span>
      </div>
      {#each rows as row (row.period)}
        <button type="button" class="month-grid month-row" on:click={() => onMonth(row.period)}>
          <span class="month-label">
            <strong><time datetime={row.period}>{Number(row.period.slice(5,7))} 月</time></strong>
            <small>{fmt(row.drives)} 段行程 · {fmt(row.charges)} 次充电</small>
          </span>
          <span class="number" aria-label={'行驶里程 ' + fmt(row.distance) + ' km'}>{fmt(row.distance)} <small>km</small></span>
          <span class="number" aria-label={'平均能耗 ' + fmt(row.whPerKm) + ' Wh/km'}>{fmt(row.whPerKm)} <small>Wh/km</small></span>
          <span class="wide" aria-label={'平均气温 ' + celsius(row.averageOutsideTemperature)}>{celsius(row.averageOutsideTemperature)}</span>
          <span class="wide" aria-label={'驾驶时长 ' + minutes(row.duration)}>{minutes(row.duration)}</span>
          <span class="wide number" aria-label={'充入电量 ' + fmt(row.chargeEnergy) + ' kWh'}>{fmt(row.chargeEnergy)} <small>kWh</small></span>
          <Icon name="arrow" size={15}/>
          <small class="compact-facts">驾驶 {minutes(row.duration)} · 充入 {fmt(row.chargeEnergy)} kWh · 平均气温 {celsius(row.averageOutsideTemperature)}</small>
        </button>
      {/each}
    </details>
  {:else}
    <section class="tm-panel tm-empty">暂无行驶或充电记录</section>
  {/each}
</div>

<style>
  .archive {font-variant-numeric:tabular-nums;container-type:inline-size}
  summary {list-style:none;cursor:pointer}
  summary::-webkit-details-marker {display:none}
  summary:focus-visible {outline:3px solid var(--accent);outline-offset:4px}
  summary h2 {display:flex;align-items:center;gap:12px;margin:0;font-size:clamp(21px,2.5vw,28px)}
  summary :global(svg) {color:var(--muted)}
  .archive[open] summary :global(svg) {transform:rotate(180deg)}
  summary h2 > span {white-space:nowrap}
  .totals {display:flex;flex-wrap:wrap;justify-content:flex-end;gap:4px 20px;margin-left:auto}
  .totals,.column-head,.month-grid small {color:var(--muted);font-size:12px;font-weight:normal}
  .totals strong {color:var(--ink);font-size:15px}
  .month-grid {display:grid;grid-template-columns:minmax(0,1.3fr) repeat(5,minmax(0,1fr)) 15px;align-items:center;gap:12px;text-align:left}
  .column-head {padding:9px 10px;margin-top:16px;background:var(--surface-alt);border-radius:6px}
  .month-row {width:100%;background:transparent;border:0;border-bottom:1px solid var(--line);padding:13px 10px}
  .month-row:last-child {border-bottom:0}
  .month-row:hover {background:var(--surface-alt);color:var(--accent)}
  .month-label {display:grid;gap:4px}
  .month-label strong {font-size:16px}
  .wide {font-size:14px}
  .column-head .wide {font-size:inherit}
  .month-grid .number {font-size:15px;font-weight:600}
  .month-row :global(svg) {color:var(--muted)}
  .compact-facts {display:none}
  @container (max-width:610px) {
    .month-grid {grid-template-columns:minmax(0,1.3fr) minmax(0,1fr) minmax(0,1fr) 12px;gap:5px}
    .wide {display:none}
    .compact-facts {display:block;grid-column:1/-1}
    .column-head,.month-row {padding-inline:3px}
    .month-label small {font-size:11px}
    .month-grid .number {font-size:14px}
  }
</style>
