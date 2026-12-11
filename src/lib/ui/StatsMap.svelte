<script lang="ts">
  import { onMount, tick } from 'svelte';
  import type { Point, StatMarker } from '../types.ts';
  import type { createStatsMap, MapCell, MapMarker, Selection } from './stats-map.ts';
  import { when } from './format.ts';
  import chargePin from './charge-pin.svg';

  export let cells: MapCell[] = [];
  export let markers: MapMarker[] = [];
  export let positions: Point[] = [];
  export let selected: Selection = null;
  export let showUnknownChargeInLegend = true;
  export let tall = false;
  export let onCell: ((time: number) => void) | undefined = undefined;
  export let onMarker: ((marker: StatMarker) => void) | undefined = undefined;
  export let onDrive: (id: number) => void = () => {};

  let host: HTMLDivElement;
  let map: ReturnType<typeof createStatsMap> | undefined;
  let choices: StatMarker[] = [];
  let picker: HTMLDivElement;
  let trigger: HTMLElement | undefined;
  let hasLocations = false;
  let loadError = false;
  const kinds = {start: '起点', end: '终点', charge: '充电'} as const;

  async function choose(items: StatMarker[], element?: HTMLElement) {
    if (items.length === 1) {onMarker?.(items[0]); return;}
    trigger = element;
    choices = [...items].sort((a, b) => b.time - a.time);
    await tick();
    picker?.querySelector<HTMLButtonElement>('.options button')?.focus({preventScroll: true});
  }

  function closeChoices() {
    choices = [];
    trigger?.focus({preventScroll: true});
  }

  onMount(() => {
    let disposed = false;
    import('./stats-map.ts').then(({createStatsMap}) => {
      if (!disposed) map = createStatsMap(host, {
        cell: onCell && (time => onCell?.(time)),
        drive: id => onDrive(id),
        records: onMarker && {
          open: choose,
          title: marker => [kinds[marker.kind], when(marker.time), marker.label].filter(Boolean).join(' · ')
        }
      });
    }).catch(() => {if (!disposed) loadError = true;});
    return () => {disposed = true; map?.destroy();};
  });
  $: if (map) {
    choices = [];
    hasLocations = map.setData(cells, markers, positions);
  }
  $: if (map) map.highlight(selected);
  $: hasData = cells.length > 0 || markers.length > 0 || positions.length > 0;
  $: legendChargeModes = new Set(markers
    .filter(marker => marker.kind === 'charge')
    .map(marker => marker.mode ?? 'unknown')
    .filter(mode => showUnknownChargeInLegend || mode !== 'unknown'));
</script>

<svelte:window on:keydown={event => {if (event.key === 'Escape' && choices.length) closeChoices();}}/>
<div class="stats-map" class:tall class:empty={loadError || !hasData || (map && !hasLocations)}>
  <div class="canvas" bind:this={host} role="region" aria-label="行驶统计地图"></div>
  {#if loadError || !hasData || (map && !hasLocations)}
    <div class="message">{loadError ? '地图加载失败' : '这个时段没有位置记录'}</div>
  {:else if !map}
    <div class="message">正在加载地图…</div>
  {:else}
    <div class="controls">
      <button aria-label="放大地图" on:click={() => map?.zoom(1)}>＋</button>
      <button aria-label="缩小地图" on:click={() => map?.zoom(-1)}>−</button>
      <button class="reset" aria-label="显示全部位置" on:click={() => map?.fit()}>全览</button>
    </div>
  {/if}
  {#if choices.length}
    <div class="picker" bind:this={picker} role="region" aria-label="选择地图记录">
      <div class="picker-head"><strong>此处的记录 <small>{choices.length}</small></strong><button aria-label="关闭记录选择" on:click={closeChoices}>×</button></div>
      <div class="options">
        {#each choices as marker}
          <button on:click={() => {choices = []; onMarker?.(marker);}}>
            {#if marker.kind === 'charge'}<img src={chargePin} class:ac={marker.mode === 'ac'} alt=""/>
            {:else}<i class={'dot ' + marker.kind}></i>{/if}
            <span><strong>{kinds[marker.kind]} · {when(marker.time)}</strong>{#if marker.label}<small>{marker.label}</small>{/if}</span>
          </button>
        {/each}
      </div>
    </div>
  {/if}
</div>
{#if hasLocations && (cells.length || positions.length || legendChargeModes.size || markers.some(marker => marker.kind !== 'charge'))}
  <div class="legend" aria-label="地图图例">
    {#if cells.length}<span><i class="hex"></i>足迹</span>{/if}
    {#if positions.length}<span><i class="route"></i>行驶轨迹</span>{/if}
    {#each ['start', 'end'] as kind}
      {#if markers.some(marker => marker.kind === kind)}<span><i class={'dot ' + kind}></i>{kinds[kind as StatMarker['kind']]}</span>{/if}
    {/each}
    {#each legendChargeModes as mode}
      <span><img src={chargePin} class:ac={mode === 'ac'} alt=""/>{mode === 'unknown' ? '充电' : mode.toUpperCase()}</span>
    {/each}
  </div>
{/if}

<style>
  .stats-map {--stats-map-height:clamp(285px,44vh,475px);isolation:isolate;position:relative;overflow:hidden;border-radius:10px;background:var(--map);height:calc(var(--stats-map-height) * var(--stats-map-scale,1))}
  .stats-map.tall {--stats-map-scale:1.5}
  .stats-map.empty {height:110px}
  .canvas,.message {position:absolute;inset:0;background:var(--map)}
  .canvas {z-index:0}
  .message {display:grid;place-items:center;color:var(--muted);font-size:14px}
  .controls,.picker {position:absolute;z-index:1000;top:10px;right:10px;background:var(--surface);border:1px solid var(--line);border-radius:9px;box-shadow:0 2px 9px #122b1929}
  .controls {display:flex}
  .controls button,.picker button {border:0;background:transparent;color:var(--ink)}
  .controls button,.picker-head button {min-width:40px;height:40px;font-size:19px;border-radius:8px}
  .controls button+button {border-left:1px solid var(--line);border-top-left-radius:0;border-bottom-left-radius:0}
  .controls .reset {font-size:13px;font-weight:600;padding:0 10px}
  .controls button:hover,.picker button:hover {background:var(--surface-alt)}
  .picker {width:min(295px,calc(100% - 20px));max-height:calc(100% - 35px);display:flex;flex-direction:column}
  .picker-head {display:flex;align-items:center;justify-content:space-between;padding-left:12px;border-bottom:1px solid var(--line);font-size:14px}
  .picker-head small {color:var(--muted);font-weight:normal}
  .options {overflow:auto;overscroll-behavior:contain}
  .options button {display:flex;align-items:center;gap:9px;width:100%;min-height:44px;padding:8px 12px;text-align:left}
  .options span {min-width:0}
  .options strong,.options small {display:block;font-size:13px}
  .options small {color:var(--muted);overflow-wrap:anywhere;margin-top:2px}
  .legend,.legend span {display:flex;align-items:center}
  .legend {flex-wrap:wrap;gap:5px 14px;margin-top:9px;color:var(--muted);font-size:12px}
  .legend span {gap:5px}
  .dot {width:9px;height:9px;border-radius:50%;flex:none}
  .start,.canvas :global(.stats-map-pin.start span) {background:#09775b}
  .end,.canvas :global(.stats-map-pin.end span) {background:#ae512b}
  .legend img,.options img {width:13px;height:17px}
  img.ac {filter:grayscale(1)}
  .hex {width:12px;height:13px;background:#55a982;clip-path:polygon(50% 0,100% 25%,100% 75%,50% 100%,0 75%,0 25%)}
  .route {width:16px;height:3px;border-radius:4px;background:#08765e}
  .canvas :global(.stats-map-pin) {display:grid;place-items:center}
  .canvas :global(.stats-map-pin span) {display:grid;place-items:center;min-width:25px;height:25px;padding:0 3px;color:white;background:#334b43;border:2px solid white;border-radius:50%;box-shadow:0 1px 4px #0007;font:700 12px/1 system-ui,sans-serif}
  .canvas :global(.stats-map-pin.active span) {outline:3px solid #0f4135;box-shadow:0 0 0 5px #c8f296}
  .canvas :global(.leaflet-control-attribution) {background:var(--surface);color:var(--muted);font-size:10px}
  .canvas :global(.leaflet-control-attribution a) {color:var(--accent)}
  :global([data-theme=dark]) .canvas :global(.leaflet-tile-pane) {filter:invert(.91) hue-rotate(173deg) saturate(.6)}
  @media (max-width:760px) {
    .stats-map {--stats-map-height:clamp(260px,43dvh,370px)}
    .controls button,.picker-head button {min-width:44px;height:44px}
  }
</style>
