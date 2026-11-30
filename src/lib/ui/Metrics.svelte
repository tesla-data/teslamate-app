<script lang="ts">export let items: [label: string, value: string | number, unit?: string][] = [];</script>
<div class="tm-metrics">{#each items as [label,value,unit]}<div class="tm-metric"><small>{label}</small><strong>{value}</strong>{#if unit}<span class="tm-unit">{unit}</span>{/if}</div>{/each}</div>

