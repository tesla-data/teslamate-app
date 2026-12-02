<script lang="ts">
  import Icon from './Icon.svelte';
  import {fmt,minutes} from './format.ts';
  import {timeLabel,type Activity,type ActivitySelection} from './activity-timeline.ts';

  export let events: Activity[];
  export let day: string;
  export let focus: ActivitySelection | null;
  export let onDetail: (record: ActivitySelection, row: HTMLButtonElement) => void;
</script>

<ol>
  {#each events as event (event.kind + event.id)}
    <li>
      <button type="button" class="event-row" class:selected={focus?.kind === event.kind && focus.id === event.id}
        on:click={e => onDetail({kind:event.kind,id:event.id}, e.currentTarget)}>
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
  .event-text {display:grid;gap:3px;min-width:0}
  .event-text strong {overflow-wrap:anywhere;font-size:14px;line-height:1.55}
  .event-time,.event-text small {color:var(--muted);font-size:12px;font-variant-numeric:tabular-nums}
  .event-time b {font-weight:600;margin-right:3px}
  .event-row > :global(svg) {align-self:center;color:var(--muted)}
</style>
