<script lang="ts">
  import type {DataMap,TimedFootprint,Vehicle} from '../types.ts';
  import {FootprintAccumulator,footprintOverlaps} from '../footprint.ts';
  import {request, messageOf, type Profile} from './format.ts';
  import {monthRange} from './stats-route.ts';
  import FootprintMap from './FootprintMap.svelte';
  import ShareForm from './ShareForm.svelte';

  let {connection,car,vehicles,revision}: {connection:Profile;car:number;vehicles:Vehicle[];revision:number} = $props();
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const indexOf = (date:Date) => date.getFullYear()*12 + date.getMonth();
  const monthAt = (index:number) => Math.floor(index/12)+'-'+String(index%12+1).padStart(2,'0');
  const current = indexOf(new Date());
  let chosenRange = false;
  let all = $state(false), retry = $state(0);
  let vehicleBounds = $state.raw<{id:number;bounds:DataMap['footprintStart']}[]>([]);
  let earliest = $state<number|null>(null);
  let first = $state(current-5), last = $state(current);
  let completed = $state(0), total = $state(0), saved = $state(0), cached = $state(0), unsaved = $state(0);
  let progress = $state(''), error = $state('');
  let footprint = $state.raw<TimedFootprint|null>(null);
  const ids = $derived(all ? vehicles.map(vehicle=>vehicle.id) : [car]);

  $effect(()=>{
    const selected = ids, profile = connection;
    retry; revision;
    const controller = new AbortController();
    earliest = null; total = 0; footprint = null; error = ''; progress = '正在读取最早月份…';
    (async()=>{
      let min = current;
      const boundsByCar = [];
      for (const id of selected) {
        const bounds = await request('footprintStart',profile,{car:id},controller.signal);
        boundsByCar.push({id,bounds});
        const {time} = bounds;
        if (time != null) min = Math.min(min,indexOf(new Date(time)));
      }
      if (controller.signal.aborted) return;
      first = Math.max(min,chosenRange ? first : current-5);
      last = Math.max(first,last);
      vehicleBounds = boundsByCar;
      earliest = min;
    })().catch(reason=>{if (!controller.signal.aborted) {error = messageOf(reason); progress = '';}});
    return ()=>controller.abort();
  });

  $effect(()=>{
    if (earliest === null) return;
    const start=first, end=last, selected=vehicleBounds, profile=connection;
    const jobs: {id:number;month:string;range:ReturnType<typeof monthRange>}[] = [];
    for (let i=start;i<=end;i++) {
      const month = monthAt(i);
      const range = monthRange(month);
      for (const {id,bounds} of selected) {
        if (footprintOverlaps(bounds,range.from,range.to)) jobs.push({id,month,range});
      }
    }
    const controller = new AbortController();
    footprint = null; error = '';
    total = jobs.length;
    completed = 0; saved = 0; cached = 0; unsaved = 0;
    progress = '正在准备足迹…';
    async function load() {
      const result = new FootprintAccumulator();
      for (const {id,month,range} of jobs) {
        if (controller.signal.aborted) return;
        progress = '正在读取或补齐足迹缓存 · '+month+' · '+(vehicles.find(v=>v.id===id)?.name ?? id);
        const part = await request('footprintPart',profile,{car:id,timezone,...range},controller.signal);
        if (controller.signal.aborted) return;
        result.add(part);
        completed++;
        if (part.status === 'cached') cached++;
        else if (part.status === 'saved') saved++;
        else unsaved++;
      }
      if (!controller.signal.aborted) {footprint = result.snapshot(); progress = '';}
    }
    // Let a drag settle before starting an expensive cache fill.
    const timer = setTimeout(()=>load().catch(reason=>{
      if (!controller.signal.aborted) {error = messageOf(reason); progress = '';}
    }),200);
    return ()=>{clearTimeout(timer); controller.abort();};
  });
</script>

<div class="tm-stack">
  <section class="tm-panel controls">
    <div class="toolbar">
      <div class="tm-actions" role="group" aria-label="车辆范围">
        <button class="tm-btn" class:primary={!all} aria-pressed={!all} onclick={()=>all=false}>当前车辆</button>
        <button class="tm-btn" class:primary={all} aria-pressed={all} onclick={()=>all=true}>全部车辆</button>
      </div>
      {#if footprint}
        {#key [all,first,last].join('/')}
          <ShareForm {connection} {car} target={{kind:'footprint',first:monthAt(first),last:monthAt(last),all,timezone}}/>
        {/key}
      {/if}
    </div>
    {#if earliest !== null}
      <strong>{monthAt(first)} 至 {monthAt(last)}</strong>
      <div class="range" class:at-end={first===current} style:--start={100*(first-earliest)/Math.max(1,current-earliest)+'%'} style:--end={100*(last-earliest)/Math.max(1,current-earliest)+'%'}>
        <input type="range" aria-label="起始月份" aria-valuetext={monthAt(first)} min={earliest} max={current} value={first}
          oninput={e=>{chosenRange=true; first=Math.min(last,e.currentTarget.valueAsNumber)}}/>
        <input type="range" aria-label="结束月份" aria-valuetext={monthAt(last)} min={earliest} max={current} value={last}
          oninput={e=>{chosenRange=true; last=Math.max(first,e.currentTarget.valueAsNumber)}}/>
      </div>
      <div class="ends"><span>{monthAt(earliest)}</span><span>{monthAt(current)}</span></div>
    {/if}
    {#if total > 0}
      <div class="counts" role="status">
        {#if !footprint}<progress value={completed} max={total} aria-label="足迹缓存进度"></progress>{/if}
        {completed} / {total} · 命中缓存 {cached} · 已补齐 {saved}{#if unsaved} · 保存失败 {unsaved}{/if}
      </div>
    {/if}
  </section>
  <section class="tm-panel" aria-label="行驶足迹地图">
    {#if error}<p role="alert">{error}</p><button class="tm-btn" onclick={()=>retry++}>重试</button>
    {:else if footprint}<FootprintMap {footprint}/>
    {:else}<p role="status">{progress}</p>{/if}
  </section>
</div>

<style>
  .controls {display:grid;gap:12px}
  .toolbar,.ends {display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
  .counts progress {vertical-align:middle;accent-color:var(--accent);width:min(100%,12rem)}
  .at-end input:first-child {z-index:1}
  .counts,.ends {font-size:.8rem;color:var(--muted)}
  .range {position:relative;height:30px;margin:0 9px}
  .range::before {content:'';position:absolute;inset:13px 0;border-radius:3px;background:linear-gradient(to right,var(--line) var(--start),var(--accent) var(--start) var(--end),var(--line) var(--end))}
  .range input {position:absolute;left:-9px;width:calc(100% + 18px);height:30px;margin:0;appearance:none;background:transparent;pointer-events:none}
  .range input::-webkit-slider-thumb {appearance:none;width:18px;height:18px;border:2px solid var(--accent);border-radius:50%;background:var(--surface);pointer-events:auto;cursor:grab}
  .range input::-moz-range-thumb {width:16px;height:16px;border:2px solid var(--accent);border-radius:50%;background:var(--surface);pointer-events:auto;cursor:grab}
</style>
