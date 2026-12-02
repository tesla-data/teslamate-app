<script lang="ts">
  import {onMount} from 'svelte';
  import type {Charge} from '../types.ts';
  import type {createChargeMap} from './charge-map.ts';

  export let charges: Charge[];
  export let onDetail: () => void;
  let host: HTMLDivElement;
  let map: ReturnType<typeof createChargeMap> | undefined;
  let hasLocations = false;
  let loadError = false;

  onMount(() => {
    let disposed = false;
    import('./charge-map.ts').then(({createChargeMap}) => {
      if (!disposed) map = createChargeMap(host, () => onDetail());
    }).catch(() => {if (!disposed) loadError = true;});
    return () => {disposed = true; map?.destroy();};
  });
  $: if (map) hasLocations = map.setCharges(charges);
</script>

<div class="charge-map" class:empty={loadError || !charges.length || (map && !hasLocations)}>
  <div class="canvas" bind:this={host} role="region" aria-label="充电位置地图"></div>
  {#if loadError || !charges.length || (map && !hasLocations)}
    <div class="message" role="status">{loadError ? '地图加载失败' : '所选范围内没有充电位置'}</div>
  {:else if !map}
    <div class="message" role="status">正在加载地图…</div>
  {:else}
    <button class="tm-btn reset" type="button" aria-label="显示全部充电位置" on:click={() => map?.fit()}>全览</button>
  {/if}
</div>

<style>
  .charge-map {isolation:isolate;position:relative;overflow:hidden;border-radius:10px;background:var(--map);height:clamp(250px,42dvh,460px)}
  .charge-map.empty {height:100px}
  .empty .canvas {visibility:hidden}
  .canvas,.message {position:absolute;inset:0;background:var(--map)}
  .message {z-index:500;display:grid;place-items:center;color:var(--muted);font-size:14px}
  .reset {position:absolute;z-index:800;top:10px;right:10px}
  .canvas :global(.charge-map-symbol) {position:relative;display:flex;justify-content:center}
  .canvas :global(.charge-map-symbol img) {width:22px;height:30px;max-width:none;flex:none}
  .canvas :global(.charge-map-symbol img.ac) {filter:grayscale(1)}
  .canvas :global(.charge-map-symbol span) {position:absolute;top:-8px;right:-2px;min-width:18px;padding:1px 4px;text-align:center;border-radius:12px;background:var(--surface);color:var(--ink);box-shadow:0 1px 4px #0005;font-weight:700}
  .canvas :global(.leaflet-popup-content-wrapper),.canvas :global(.leaflet-popup-tip) {background:var(--surface);color:var(--ink)}
  .canvas :global(.leaflet-popup-content) {margin:12px 22px 12px 13px}
  .canvas :global(.leaflet-popup-scrolled) {overscroll-behavior:contain}
  .canvas :global(.charge-map-sessions) {display:grid;gap:9px;overflow-wrap:anywhere;font-size:13px}
  .canvas :global(.charge-map-sessions section+section) {border-top:1px solid var(--line);padding-top:9px}
  .canvas :global(.charge-map-sessions h3) {margin:0 0 2px;font-size:14px}
  .canvas :global(.charge-map-sessions a) {display:inline-block;margin-top:5px;color:var(--accent);font-weight:600;text-decoration:underline}
  .canvas :global(.leaflet-control-attribution) {background:var(--surface);color:var(--muted);font-size:10px}
  .canvas :global(.leaflet-control-attribution a) {color:var(--accent)}
  :global([data-theme=dark]) .canvas :global(.leaflet-tile-pane) {filter:invert(.91) hue-rotate(173deg) saturate(.6)}
</style>
