<script lang="ts">
  import {onMount} from 'svelte';
  import type {Point} from './types.ts';
  import type {Coordinates, TrackMarker, createTrackMap} from './ui/track-map.ts';

  export let positions: readonly Point[] = [];
  export let highlight: Coordinates | undefined = undefined;
  export let marker: TrackMarker | undefined = undefined;

  let host: HTMLDivElement;
  let map: ReturnType<typeof createTrackMap> | undefined;
  let hasLocations = false;
  let loadError = false;

  onMount(() => {
    let disposed = false;
    import('./ui/track-map.ts').then(({createTrackMap}) => {
      if (!disposed) map = createTrackMap(host);
    }).catch(() => {if (!disposed) loadError = true;});
    return () => {disposed = true; map?.destroy();};
  });
  $: if (map) hasLocations = map.setTrack(positions, marker);
  $: if (map) {
    positions;
    marker;
    map.setHighlight(hasLocations ? highlight : undefined);
  }
</script>

<div class="track-map" class:charge={!!marker} class:empty={loadError || (map && !hasLocations)}>
  <div class="canvas" bind:this={host} role="region" aria-label={marker?.label ?? '行程轨迹地图'}></div>
  {#if loadError || (map && !hasLocations)}
    <div class="message" role="status">{loadError ? '地图加载失败' : '暂无位置数据'}</div>
  {:else if !map}
    <div class="message" role="status">正在加载地图…</div>
  {:else}
    <button class="tm-btn reset" type="button" on:click={() => map?.fit()}>{marker ? '复位' : '全程'}</button>
  {/if}
</div>

<style>
  .track-map {isolation:isolate;position:relative;overflow:hidden;width:100%;border-radius:10px;background:var(--map);aspect-ratio:800/350}
  .track-map.empty {aspect-ratio:auto;height:80px}
  .track-map.empty .canvas {visibility:hidden}
  .canvas,.message {position:absolute;inset:0;background:var(--map)}
  .message {z-index:500;display:grid;place-items:center;color:var(--muted);font-size:14px}
  .reset {position:absolute;z-index:800;top:10px;right:10px}
  .canvas :global(.track-charge-pin.ac) {filter:grayscale(1)}
  .canvas :global(.leaflet-control-attribution) {background:var(--surface);color:var(--muted);font-size:10px}
  .canvas :global(.leaflet-control-attribution a) {color:var(--accent)}
  :global([data-theme=dark]) .canvas :global(.leaflet-tile-pane) {filter:invert(.91) hue-rotate(173deg) saturate(.6)}
  @media (max-width:760px) {
    .track-map:not(.empty) {min-height:228px}
    .track-map.charge:not(.empty) {min-height:180px}
  }
</style>
