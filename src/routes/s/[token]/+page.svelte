<script lang="ts">
  import TripView from '$lib/ui/TripView.svelte';
  import ThemeSwitch from '$lib/ui/ThemeSwitch.svelte';
  import '$lib/ui/ui.css';
  import type { TripData } from '$lib/types.ts';
  export let data: { trip: TripData };
</script>
<svelte:head><title>行程分享 · TeslaMate</title><meta name="referrer" content="no-referrer" /></svelte:head>
<main class="shared"><header><strong>TeslaMate</strong><ThemeSwitch /></header><TripView data={data.trip} /></main>
<style>.shared{max-width:1100px;padding:clamp(16px,4vw,48px);margin:auto}.shared header{display:flex;align-items:center;justify-content:space-between;margin-bottom:1.5rem}.shared strong{letter-spacing:-.05em;font-size:1.6rem}</style>
