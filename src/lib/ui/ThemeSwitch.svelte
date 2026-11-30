<script lang="ts">
  import {onMount} from 'svelte';
  import Icon from './Icon.svelte';
  import { preferredTheme, type Theme } from './theme.ts';
  let theme: Theme = 'light';
  onMount(() => { theme = preferredTheme(); });
  function toggle() {
    theme = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('tm-theme',theme); } catch {
      // The selected theme still applies to the current page.
    }
  }
</script>
<button class="tm-theme" type="button" title={theme === 'dark' ? '切换为浅色主题' : '切换为深色主题'} aria-label={theme === 'dark' ? '切换为浅色主题' : '切换为深色主题'} on:click={toggle}>
  <Icon name={theme === 'dark' ? 'moon' : 'sun'}/>
</button>

