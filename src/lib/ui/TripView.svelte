<script lang="ts">
  import TrackMap from '$lib/TrackMap.svelte';
  import Chart from '$lib/Chart.svelte';
  import Metrics from './Metrics.svelte';
  import {fmt,when,minutes} from './format.ts';
  import './ui.css';
  import type { TripData } from '$lib/types.ts';
  export let data: TripData;
  let leg = 'all';
  let previous: TripData | undefined;
  $: if (previous !== data) {previous = data; leg = 'all';}
  $: drives = data.drive ? [data.drive] : data.drives || [];
  $: charges = data.charges || [];
  $: mapOnly = data.kind === 'map';
  $: active = drives.find(d => 'd' + d.id === leg);
  $: charge = charges.find(c => 'c' + c.id === leg);
  $: positions = active ? (data.positions || []).filter(p => p.driveId === active.id || (p.time >= active.start && p.time <= active.end)) : (data.positions || []);
  $: chargePoints = (data.chargePoints || []).filter(p => p.chargeId === charge?.id);
  const driveSeries = [{key:'speed',label:'速度',unit:'km/h'},{key:'power',label:'功率',unit:'kW'},{key:'soc',label:'电量',unit:'%'}] as const;
  const chargeSeries = [{key:'power',label:'充电功率',unit:'kW'},{key:'soc',label:'电量',unit:'%'}] as const;
</script>
<div class="tm-stack">
  {#if !mapOnly && drives.length}
    <section class="tm-panel">
      <h2>{data.drive ? (data.drive.from || '起点') + ' → ' + (data.drive.to || '终点') : '行程摘要'}</h2>
      <Metrics items={[
        ['行驶里程',fmt(drives.reduce((n,d)=>n+Number(d.distance || 0),0)),'km'],
        ['驾驶时长',minutes(drives.reduce((n,d)=>n+Number(d.duration || 0),0))],
        ['驾驶次数',drives.length,'次']
      ]}/>
      {#if data.drive}<p class="tm-msg">{when(data.drive.start)} — {when(data.drive.end)}</p>{/if}
    </section>
  {/if}
  {#if !mapOnly && !data.drive && (drives.length || charges.length)}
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
    <section class="tm-panel"><h2>行驶轨迹</h2>{#if positions.length}<TrackMap {positions}/>{:else}<div class="tm-empty">这个时段没有位置记录</div>{/if}</section>
    {#if !mapOnly && positions.length}<section class="tm-panel"><h2>驾驶曲线</h2><Chart points={positions} series={driveSeries}/></section>{/if}
  {:else}
    <section class="tm-panel"><h2>充电曲线</h2>{#if chargePoints.length}<Chart points={chargePoints} series={chargeSeries}/>{:else}<div class="tm-empty">没有充电采样记录</div>{/if}</section>
  {/if}
</div>

