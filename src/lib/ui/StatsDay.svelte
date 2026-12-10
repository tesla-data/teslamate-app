<script lang="ts">
  import type {PeriodStat,Point,Drive,Charge,StatMarker} from '../types.ts';
  import ActivityTimeline from './ActivityTimeline.svelte';
  import {isShortDrive,timeline,timeLabel,type ActivitySelection as Selection} from './activity-timeline.ts';
  import {fmt} from './format.ts';
  import Icon from './Icon.svelte';
  import StatsMap from './StatsMap.svelte';
  import StatsMode from './StatsMode.svelte';
  import StatsPeriodHeader from './StatsPeriodHeader.svelte';
  import './stats-layout.css';

  export let day: string;
  export let summary: PeriodStat | undefined;
  export let positions: Point[];
  export let drives: Drive[];
  export let hideShortDrives: boolean;
  export let charges: Charge[];
  export let markers: StatMarker[];
  export let mode: 'list' | 'map';
  export let focus: Selection | null;
  export let showDetail = false;
  export let onMode: (mode: 'list' | 'map') => void;
  export let onFocus: (record: Selection) => void;
  export let onDetail: (record: Selection) => void;
  export let onBack: (() => void) | undefined = undefined;

  const dateLabel = new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'long',day:'numeric',weekday:'short'});
  $: hiddenIds = new Set(hideShortDrives ? drives.filter(isShortDrive).map(drive => drive.id) : []);
  $: events = timeline(hiddenIds.size ? drives.filter(drive => !hiddenIds.has(drive.id)) : drives,charges);
  $: visiblePositions = hiddenIds.size ? positions.filter(p => p.driveId == null || !hiddenIds.has(p.driveId)) : positions;
  $: chargeModes = new Map(charges.map(charge => [charge.id, charge.mode]));
  $: visibleMarkers = markers.filter(m => m.kind === 'charge' || !hiddenIds.has(m.id))
    .map(m => m.kind === 'charge' ? {...m, mode:chargeModes.get(m.id) ?? m.mode} : m);
  $: selectedEvent = focus && events.find(event => event.kind === focus?.kind && event.id === focus.id);
</script>

<div class="tm-stack" class:detail-open={showDetail}>
  <div class="day-heading">
    <StatsPeriodHeader title={dateLabel.format(new Date(day + 'T12:00:00'))} backLabel="返回月度统计" {onBack} {summary} showAverageSpeed>
      {#if !showDetail}<slot name="dayShare"/>{/if}
    </StatsPeriodHeader>
  </div>
  {#if !showDetail}<StatsMode {mode} {onMode}/>{/if}
  <div class="stats-split" class:is-map={mode === 'map'} class:is-list={mode === 'list'} class:has-detail={showDetail}>
    <section class="tm-panel stats-list-panel">
      <div class="stats-panel-title"><h2>活动时间线</h2><span>{fmt(events.length)} 条记录</span></div>
      <ActivityTimeline {events} {day} {focus} {onDetail}/>
      {#if !events.length}<div class="tm-empty">当天暂无行驶或充电记录</div>{/if}
    </section>
    <section class="tm-panel stats-map-panel" hidden={showDetail}>
      <div class="stats-panel-title"><h2>当日轨迹</h2></div>
      <StatsMap positions={visiblePositions} markers={visibleMarkers} selected={focus}
        onMarker={marker => onFocus({kind:marker.kind === 'charge' ? 'charge' : 'drive',id:marker.id})}
        onDrive={id => onFocus({kind:'drive',id})}/>
      {#if selectedEvent}
        {@const event = selectedEvent}
        <button type="button" class="selected-card" on:click={() => onDetail({kind:event.kind,id:event.id})}>
          <span><small>{event.kind === 'charge' ? '充电' : '行驶'} · {timeLabel(event.start,day)} · {event.metric}</small><strong>{event.title}</strong></span>
          <span class="detail-link">查看详情 <Icon name="arrow" size={13}/></span>
        </button>
      {/if}
    </section>
    {#if showDetail}<div class="record-detail"><slot/></div>{/if}
  </div>
</div>

<style>
  .selected-card > span:first-child {display:grid;gap:3px;min-width:0}
  .selected-card strong {overflow-wrap:anywhere;font-size:14px;line-height:1.55}
  .selected-card small {color:var(--muted);font-size:12px;font-variant-numeric:tabular-nums}
  .selected-card {display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:12px;width:100%;background:var(--tint);border:0;border-radius:8px;padding:13px;text-align:left}
  .detail-link {display:inline-flex;align-items:center;gap:3px;color:var(--accent);font-weight:600;font-size:13px;white-space:nowrap}
  .record-detail {min-width:0}
  @media(max-width:760px) {.detail-open .day-heading {display:none}}
</style>
