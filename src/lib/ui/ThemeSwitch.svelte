<script lang="ts">
  import {onMount} from 'svelte';
  import Icon from './Icon.svelte';
  import './ui.css';
  let dark = false;
  function apply(value: boolean) {
    dark = value;
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  }
  onMount(() => {
    const saved = localStorage.getItem('tm-theme');
    apply(saved ? saved === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches);
  });
  function toggle() {
    apply(!dark);
    localStorage.setItem('tm-theme',dark ? 'dark' : 'light');
  }
</script>
<button class="tm-theme" type="button" title={dark ? '切换为浅色主题' : '切换为深色主题'} aria-label={dark ? '切换为浅色主题' : '切换为深色主题'} on:click={toggle}>
  <Icon name={dark ? 'moon' : 'sun'}/>
</button>

