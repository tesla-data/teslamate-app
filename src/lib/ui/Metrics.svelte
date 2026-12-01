<script lang="ts">
  type MetricValue = string | number | {start: string; end: string};
  export let items: [label: string, value: MetricValue, unit?: string][] = [];
  export let smallerRangeEnd = false;
</script>

<div class="tm-metrics">
  {#each items as [label,value,unit]}
    <div class="tm-metric">
      <small>{label}</small>
      <strong>{#if typeof value==='object'}<span class:smaller={!smallerRangeEnd}>{value.start}</span>{' - '}<span class:smaller={smallerRangeEnd}>{value.end}</span>{:else}{value}{/if}</strong>
      {#if unit}<span class="tm-unit">{unit}</span>{/if}
    </div>
  {/each}
</div>

<style>
  .smaller {font-size:.8em}
</style>

