<script lang="ts">
  export let mode: 'list' | 'map';
  export let onMode: (mode: 'list' | 'map') => void;
</script>

<div class="switch tm-mobile" role="group" aria-label="统计视图">
  <button type="button" aria-pressed={mode === 'list'} on:click={() => onMode('list')}>列表</button>
  <button type="button" aria-pressed={mode === 'map'} on:click={() => onMode('map')}>地图</button>
</div>

<style>
  .switch {display:flex;gap:2px;justify-self:start;border:1px solid var(--line);border-radius:9px;padding:3px;background:var(--surface-alt)}
  button {background:transparent;border:0;color:var(--muted);font-size:14px;font-weight:600;padding:7px 18px;border-radius:6px}
  button[aria-pressed=true] {background:var(--surface);color:var(--accent);box-shadow:0 1px 3px #0002}
</style>
