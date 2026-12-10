<script lang="ts">
  import type {AreaColorStop} from '../timeline.ts';
  let { area, line, baseline, low, high, signed, colorStops }: {
    area: string; line: string; baseline: number; low: number; high: number; signed: boolean; colorStops?: AreaColorStop[];
  } = $props();

  const id = $props.id();
  const paint = $derived.by(() => {
    if (colorStops) return colorStops.length === 1 ? colorStops[0].color : `url(#${id})`;
    if (!signed) return 'var(--accent,#187c65)';
    if (low < 0 && high > 0) return `url(#${id})`;
    if (high > 0) return 'var(--power-positive)';
    if (low < 0) return 'var(--power-negative)';
    return 'currentColor';
  });
</script>

{#if colorStops && colorStops.length > 1}
  <defs>
    <linearGradient {id} gradientUnits="userSpaceOnUse" x1="0" x2="600" y1="0" y2="0">
      {#each colorStops as stop}<stop offset={stop.x/600} stop-color={stop.color}/>{/each}
    </linearGradient>
  </defs>
{:else if signed && low < 0 && high > 0}
  <defs>
    <linearGradient {id} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={baseline - 1} y2={baseline + 1}>
      <stop offset="50%" stop-color="var(--power-positive)"/>
      <stop offset="50%" stop-color="var(--power-negative)"/>
    </linearGradient>
  </defs>
{/if}
<path d={area} fill={paint} fill-opacity=".32"/>
{#if signed}
  <line x1="12" x2="588" y1={baseline} y2={baseline} stroke="currentColor" opacity=".45" vector-effect="non-scaling-stroke"/>
{/if}
<path d={line} fill="none" stroke={paint} stroke-width="2.2" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
