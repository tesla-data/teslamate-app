<script lang="ts">
  import TripView from '$lib/ui/TripView.svelte';
  import ChargeDetail from '$lib/ui/ChargeDetail.svelte';
  import SharedDay from '$lib/ui/SharedDay.svelte';
  import '$lib/ui/ui.css';
  import type { PageData } from './$types';
  export let data: PageData;
  $: snapshot = data.snapshot;
  $: title = snapshot.kind==='charge' ? '充电分享' : snapshot.kind==='day' ? '日行程分享' : '行程分享';
</script>
<svelte:head><title>{title} · TeslaMate</title><meta name="referrer" content="no-referrer" /></svelte:head>
<main class="shared">
  <header><strong>TeslaMate</strong></header>
  {#if snapshot.kind==='charge'}
    <div class="tm-stack"><ChargeDetail detail={snapshot}/></div>
  {:else if snapshot.kind==='day'}
    {#key snapshot.day}<SharedDay {snapshot} record={data.record}/>{/key}
  {:else}
    <TripView data={snapshot}/>
  {/if}
</main>
<style>.shared{max-width:1100px;padding:clamp(16px,4vw,48px);margin:auto}.shared header{display:flex;align-items:center;justify-content:space-between;margin-bottom:1.5rem}.shared strong{letter-spacing:-.05em;font-size:1.6rem}</style>
