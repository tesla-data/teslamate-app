<script lang="ts">
  export let name: keyof typeof paths;
  export let size = 19;
  const paths = {
    overview:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
    route:'M5 18h11a4 4 0 0 0 0-8H9a3 3 0 0 1 0-6h7 M16 2l3 2-3 2 M4 16l-2 2 2 2',
    footprints:'M5.8 16c-1.2-1.8-2.4-4.2-2-6.2.3-1.9 1.6-3 3.1-2.7 2 .4 3 3.1 2.7 5.4L9 15.3z M6.4 19l3.1-.7.3 1.3a1.6 1.6 0 0 1-3.1.8z M18.2 11c1.2-1.8 2.4-4.2 2-6.2-.3-1.9-1.6-3-3.1-2.7-2 .4-3 3.1-2.7 5.4l.6 2.8z M17.6 14l-3.1-.7-.3 1.3a1.6 1.6 0 0 0 3.1.8z',
    bolt:'M13 2 4 14h7l-1 8 10-13h-7z',
    heat:'M5 20c-4-6 4-10 0-16 M12 20c-4-6 4-10 0-16 M19 20c-4-6 4-10 0-16',
    battery:'M3 6h16v12H3z M22 10v4 M6 9v6 M10 9v6 M14 9v6',
    chart:'M3 3v18h18 M6 15l4-5 4 2 6-8',
    updates:'M3 11a9 9 0 1 1 3 8 M3 4v7h7 M12 7v5l3 2',
    gear:'M12 3v3 M12 18v3 M3 12h3 M18 12h3 M5.6 5.6l2.1 2.1 M16.3 16.3l2.1 2.1 M5.6 18.4l2.1-2.1 M16.3 7.7l2.1-2.1 M18 12a6 6 0 1 1-12 0 6 6 0 1 1 12 0z M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0z',
    sun:'M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M12 2v2 M12 20v2 M2 12h2 M20 12h2 M5 5l1.5 1.5 M17.5 17.5 19 19 M5 19l1.5-1.5 M17.5 6.5 19 5',
    moon:'M21 13a9 9 0 0 1-10-10 9 9 0 1 0 10 10z',
    share:'M12 15V3 M7 8l5-5 5 5 M4 13v7h16v-7',
    arrow:'m9 5 7 7-7 7', back:'m15 5-7 7 7 7',
    menu:'M4 6h16 M4 12h16 M4 18h16', close:'m6 6 12 12 M18 6 6 18',
    chevronDown:'m6 9 6 6 6-6', check:'m5 12 4 4 10-10',
    car:'M4 11l2-6h12l2 6 M3 11h18v7H3z M5 18v2 M19 18v2 M6 14h2 M16 14h2',
    refresh:'M20 10a8 8 0 1 0 0 5 M20 4v6h-6',
    plug:'M8 3v5 M16 3v5 M6 8h12v2a6 6 0 0 1-12 0z M12 16v5',
    link:'M9 15l6-6 M8 13l-1 1a3 3 0 1 0 4 4l3-3 M16 11l1-1a3 3 0 1 0-4-4l-3 3'
  };
</script>
<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={paths[name] || paths.overview}/></svg>

