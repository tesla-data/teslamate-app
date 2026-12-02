<script lang="ts">
  import type {PeriodStat,Point,Drive,Charge,StatMarker} from '../types.ts';
  import {driveWhPerKm,fmt,minutes,localDate} from './format.ts';
  import Icon from './Icon.svelte';
  import StatsMap from './StatsMap.svelte';
  import StatsMode from './StatsMode.svelte';
  import StatsPeriodHeader from './StatsPeriodHeader.svelte';
  import './stats-layout.css';

  type Selection = {kind:'drive' | 'charge'; id:number};
  export let day: string;
  export let summary: PeriodStat | undefined;
  export let positions: Point[];
  export let drives: Drive[];
  export let charges: Charge[];
  export let markers: StatMarker[];
  export let mode: 'list' | 'map';
  export let focus: Selection | null;
  export let showDetail = false;
  export let onMode: (mode: 'list' | 'map') => void;
  export let onFocus: (record: Selection) => void;
  export let onDetail: (record: Selection) => void;
  export let onBack: () => void;

  const dateLabel = new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'long',day:'numeric',weekday:'short'});
  const clock = new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const otherDay = new Intl.DateTimeFormat('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  function timeLabel(time: number, selectedDay: string) {
    return (localDate(time) === selectedDay ? clock : otherDay).format(time);
  }
  function timeline(drives: Drive[], charges: Charge[]) {
    const routes = drives.map(drive => ({
      kind:'drive' as const, id:drive.id, start:drive.start, end:drive.end,
      title:(drive.from || '起点') + ' → ' + (drive.to || '终点'),
      metric:fmt(drive.distance) + ' km', duration:drive.duration, whPerKm:driveWhPerKm(drive)
    }));
    const sessions = charges.map(charge => ({
      kind:'charge' as const, id:charge.id, start:charge.start, end:charge.end,
      title:charge.address || '充电地点未知', metric:fmt(charge.energy) + ' kWh', duration:charge.duration
    }));
    return [...routes,...sessions].sort((a,b) => a.start - b.start || a.id - b.id);
  }
  $: events = timeline(drives,charges);
  $: selectedEvent = focus && events.find(event => event.kind === focus?.kind && event.id === focus.id);
</script>

<div class="tm-stack" class:detail-open={showDetail}>
  <div class="day-heading">
    <StatsPeriodHeader title={dateLabel.format(new Date(day + 'T12:00:00'))} backLabel="返回月度统计" {onBack} {summary}/>
  </div>
  {#if !showDetail}<StatsMode {mode} {onMode}/>{/if}
  <div class="stats-split" class:is-map={mode === 'map'} class:is-list={mode === 'list'} class:has-detail={showDetail}>
    <section class="tm-panel stats-list-panel">
      <div class="stats-panel-title"><h2>活动时间线</h2><span>{fmt(events.length)} 条记录</span></div>
      <ol>
        {#each events as event (event.kind + event.id)}
          <li>
            <button type="button" class="event-row" class:selected={focus?.kind === event.kind && focus.id === event.id}
              on:click={() => onDetail({kind:event.kind,id:event.id})}>
              <span class="event-icon" class:charge={event.kind === 'charge'}><Icon name={event.kind === 'charge' ? 'bolt' : 'route'} size={15}/></span>
              <span class="event-text">
                <span class="event-time"><b>{event.kind === 'charge' ? '充电' : '行驶'}</b> {timeLabel(event.start,day)} – {timeLabel(event.end,day)}</span>
                <strong>{event.title}</strong>
                <small>{event.metric}{#if event.kind === 'drive' || event.duration != null} · {minutes(event.duration)}{/if}{#if event.kind === 'drive'} · {fmt(event.whPerKm)} Wh/km{/if}</small>
              </span>
              <Icon name="arrow" size={14}/>
            </button>
          </li>
        {/each}
      </ol>
      {#if !events.length}<div class="tm-empty">当天暂无行驶或充电记录</div>{/if}
    </section>
    <section class="tm-panel stats-map-panel" hidden={showDetail}>
      <div class="stats-panel-title"><h2>当日轨迹</h2></div>
      <StatsMap {positions} {markers} selected={focus}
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
  ol {list-style:none;margin:0;padding:0}
  li {position:relative}
  li:not(:last-child)::before {content:"";position:absolute;left:15px;top:26px;bottom:-24px;width:1px;background:var(--line);pointer-events:none}
  .event-row {width:100%;position:relative;display:grid;grid-template-columns:28px minmax(0,1fr) 14px;align-items:start;gap:10px;background:transparent;text-align:left;border:0;padding:11px 2px;border-radius:6px}
  .event-row:hover,.event-row.selected {background:var(--surface-alt)}
  .event-row.selected .event-text strong {color:var(--accent)}
  .event-icon {display:grid;place-items:center;border-radius:50%;width:28px;height:28px;background:var(--tint);color:var(--accent)}
  .event-icon.charge {background:#faecd6;color:#865318}
  :global([data-theme=dark]) .event-icon.charge {background:#4d3d2b;color:#ecc58a}
  .event-text,.selected-card > span:first-child {display:grid;gap:3px;min-width:0}
  .event-text strong,.selected-card strong {overflow-wrap:anywhere;font-size:14px;line-height:1.55}
  .event-time,.event-text small,.selected-card small {color:var(--muted);font-size:12px;font-variant-numeric:tabular-nums}
  .event-time b {font-weight:600;margin-right:3px}
  .event-row > :global(svg) {align-self:center;color:var(--muted)}
  .selected-card {display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:12px;width:100%;background:var(--tint);border:0;border-radius:8px;padding:13px;text-align:left}
  .detail-link {display:inline-flex;align-items:center;gap:3px;color:var(--accent);font-weight:600;font-size:13px;white-space:nowrap}
  .record-detail {min-width:0}
  @media(max-width:760px) {.detail-open .day-heading {display:none}}
</style>
