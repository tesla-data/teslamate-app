<script lang="ts">
  import { onMount, type Snippet } from 'svelte';
  import { preferredTheme } from '$lib/ui/theme.ts';

  let { children }: { children: Snippet } = $props();
  onMount(() => {
    document.documentElement.dataset.theme = preferredTheme();
  });
</script>

{@render children()}
