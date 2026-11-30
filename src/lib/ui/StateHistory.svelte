<script lang="ts">
  import { stateSegments } from '$lib/state-history.ts';
  import type { VehicleStateHistory } from '$lib/types.ts';

  export let history: VehicleStateHistory;
  export let labels: Record<string, string>;
  const colors: Record<string, string> = {
    online: '#14846f', asleep: '#526fc0', offline: '#697880',
    driving: '#078dc2', charging: '#79a12d', updating: '#bc762f', suspended: '#946cb3'
  };
  const label = (state: string) => state ? labels[state] || state : '无记录';
  const color = (state: string) => colors[state] || '#386052';
  let selectedTime: number | null = null;
  let timeline: HTMLButtonElement;
  $: segments = stateSegments(history);
  $: active = segments.find(segment => selectedTime !== null && segment.start <= selectedTime && selectedTime < segment.end);

  function selectAt(clientX: number) {
    const rect = timeline.getBoundingClientRect();
    const fraction = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    selectedTime = Math.min(history.to - 1, history.from + fraction * (history.to - history.from));
  }

  function navigate(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      selectedTime = null;
      return;
    }
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const index = active ? segments.indexOf(active) : -1;
    const next = Math.max(0, Math.min(segments.length - 1, index + (event.key === 'ArrowRight' ? 1 : -1)));
    selectedTime = segments[next]?.start ?? null;
  }

  function duration(milliseconds: number) {
    const seconds = Math.max(1, Math.round(milliseconds / 1000));
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor(seconds / 60) % 60;
    if (!hours && !minutes) return seconds + ' 秒';
    return [hours && hours + ' 小时', minutes && minutes + ' 分钟'].filter(Boolean).join(' ');
  }
</script>

<svelte:window on:pointerdown={event=>{if (timeline && event.target instanceof Node && !timeline.contains(event.target)) selectedTime=null}}/>

{#if segments.length}
  <div class="state-history">
    <button type="button" class="timeline" bind:this={timeline} aria-label="最近 24 小时车辆状态，使用左右方向键查看"
      on:pointermove={event=>{if (event.pointerType!=='touch') selectAt(event.clientX)}}
      on:pointerleave={event=>{if (event.pointerType!=='touch') selectedTime=null}}
      on:click={event=>{if (event.detail) selectAt(event.clientX); else selectedTime=segments[0].start}}
      on:keydown={navigate} on:blur={()=>{selectedTime=null}}>
      {#each segments as segment}
        <span class="segment" aria-hidden="true" style:width={((segment.end - segment.start) / (history.to - history.from) * 100) + '%'}
          style:background={color(segment.state)}></span>
      {/each}
    </button>
    <div class="state-tooltip" role="status">{#if active}<span>{label(active.state)} · {duration(active.end - active.start)}</span>{/if}</div>
  </div>
{/if}

<style>
  .state-history {position:relative}
  .timeline {display:flex;align-items:center;width:100%;min-height:44px;padding:0;border:0;border-radius:6px;background:transparent;cursor:pointer;appearance:none;-webkit-tap-highlight-color:transparent}
  .segment {height:32px;flex-shrink:0}
  .segment:first-child {border-radius:6px 0 0 6px}
  .segment:last-child {border-radius:0 6px 6px 0}
  .segment:only-child {border-radius:6px}
  .state-tooltip {position:absolute;inset:auto 0 calc(100% - 8px);display:flex;justify-content:center;pointer-events:none}
  .state-tooltip span {padding:5px 9px;border:1px solid var(--line);border-radius:6px;background:var(--surface);color:var(--ink);font-size:.875rem}
</style>
