<script lang="ts">
  import TripView from '$lib/ui/TripView.svelte';
  import ChargeDetail from '$lib/ui/ChargeDetail.svelte';
  import SharedDay from '$lib/ui/SharedDay.svelte';
  import FootprintMap from '$lib/ui/FootprintMap.svelte';
  import StatsMap from '$lib/ui/StatsMap.svelte';
  import StatsPeriodHeader from '$lib/ui/StatsPeriodHeader.svelte';
  import {monthLabel} from '$lib/ui/stats-route.ts';
  import '$lib/ui/ui.css';
  import '$lib/ui/stats-layout.css';
  import type { PageData } from './$types';
  export let data: PageData;
  const titles = {footprint:'行驶足迹分享',charge:'充电分享',day:'日行程分享',month:'月行程分享',drive:'行程分享'};
  $: snapshot = data.snapshot;
  $: title = titles[snapshot.kind];
</script>
<svelte:head><title>{title} · TeslaMate</title><meta name="referrer" content="no-referrer" /></svelte:head>
<main class="shared">
  <header><strong>TeslaMate</strong></header>
  {#if snapshot.kind==='charge'}
    <div class="tm-stack"><ChargeDetail detail={snapshot}/></div>
  {:else if snapshot.kind==='day'}
    {#key snapshot.day}<SharedDay {snapshot} record={data.record}/>{/key}
  {:else if snapshot.kind==='footprint'}
    <section class="tm-panel">
      <h2>行驶足迹 · {monthLabel(snapshot.firstMonth)} 至 {monthLabel(snapshot.lastMonth)}</h2>
      <FootprintMap footprint={snapshot}/>
    </section>
  {:else if snapshot.kind==='month'}
    <div class="tm-stack">
      <StatsPeriodHeader title={monthLabel(snapshot.month)} summary={snapshot.summary}/>
      <section class="tm-panel">
        <div class="stats-panel-title"><h2>本月足迹</h2></div>
        <StatsMap cells={snapshot.cells.map(cell => ({cell}))}
          markers={snapshot.charges.map(charge => ({...charge,kind:'charge'}))}
          showUnknownChargeInLegend={false}/>
      </section>
    </div>
  {:else}
    <TripView data={snapshot}/>
  {/if}
</main>
<style>.shared{max-width:1100px;padding:clamp(16px,4vw,48px);margin:auto}.shared header{display:flex;align-items:center;justify-content:space-between;margin-bottom:1.5rem}.shared strong{letter-spacing:-.05em;font-size:1.6rem}</style>
