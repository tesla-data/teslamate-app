<script lang="ts">
  import type {TimedFootprint} from '../types.ts';
  import StatsMap from './StatsMap.svelte';
  export let footprint: TimedFootprint;
</script>
<StatsMap cells={footprint.cells} markers={footprint.charges.map(charge => ({...charge,kind:'charge'}))} showUnknownChargeInLegend={false} tall/>
