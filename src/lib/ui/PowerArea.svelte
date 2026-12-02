<script lang="ts">
  let { area, line, zeroY, low, high }: {
    area: string; line: string; zeroY: number; low: number; high: number;
  } = $props();

  const id = $props.id();
  const paint = $derived.by(() => {
    if (low < 0 && high > 0) return `url(#${id})`;
    if (high > 0) return 'var(--power-positive)';
    if (low < 0) return 'var(--power-negative)';
    return 'currentColor';
  });
</script>

{#if low < 0 && high > 0}
  <defs>
    <linearGradient {id} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={zeroY - 1} y2={zeroY + 1}>
      <stop offset="50%" stop-color="var(--power-positive)"/>
      <stop offset="50%" stop-color="var(--power-negative)"/>
    </linearGradient>
  </defs>
{/if}
<path d={area} fill={paint} fill-opacity=".32"/>
<line x1="12" x2="588" y1={zeroY} y2={zeroY} stroke="currentColor" opacity=".45" vector-effect="non-scaling-stroke"/>
<path d={line} fill="none" stroke={paint} stroke-width="2.2" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
