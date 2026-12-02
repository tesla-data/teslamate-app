<script lang="ts">
  import Icon from './Icon.svelte';
  import ThemeSwitch from './ThemeSwitch.svelte';
  import type { Profile } from './format.ts';
  export let profiles: Profile[] = [];
  export let selected = '';
  export let onConnect: (profile: Profile) => Promise<boolean>;
  export let onRemove: (id: string) => void;
  export let onSelect: (profile: Profile) => void;
  export let busy = false;
  export let showFullVin = false;
  export let setShowFullVin: (value: boolean) => void;
  export let hideShortDrives: boolean;
  export let setHideShortDrives: (value: boolean) => void;
  let editing = '', url = '', key = '', show = false;
  function edit(p: Profile) {editing=p.id;url=p.url;key=p.key;show=false}
  function clear() {editing='';url='';key='';show=false}
</script>
<div class="tm-columns">
  <section class="tm-panel"><div class="tm-section-head"><h2>{editing ? '编辑实例' : '连接 TeslaMate'}</h2><Icon name="plug"/></div>
    <form class="tm-form" on:submit|preventDefault={async()=>{if(await onConnect({id:editing,url:url.trim(),key:key.trim()}))clear()}}>
      <label>Grafana URL<input required type="url" bind:value={url} placeholder="https://grafana.example.com" autocomplete="url" spellcheck="false"/></label>
      <label>API Key<input required type={show?'text':'password'} bind:value={key} autocomplete="off" spellcheck="false"/></label>
      <div class="tm-actions"><button class="tm-btn primary" disabled={busy}>{busy ? '正在连接…' : '验证并连接'}</button><button class="tm-link" type="button" on:click={()=>show=!show}>{show?'隐藏':'显示'}密钥</button>{#if editing}<button type="button" class="tm-link" on:click={clear}>取消编辑</button>{/if}</div>
    </form>
    <p class="tm-msg">填写 TeslaMate 的 Grafana 地址及有查询权限的 API Key。配置保存在当前浏览器。</p>
  </section>
  <section class="tm-panel"><h2>已保存的实例</h2>
    {#each profiles as p (p.id)}
      <div class="tm-record"><div><strong>{p.url}</strong><small>{selected === p.id ? '当前实例' : '已保存'}</small></div></div>
      <div class="tm-actions"><button class="tm-link" disabled={busy} on:click={()=>onSelect(p)}>连接</button><button class="tm-link" on:click={()=>edit(p)}>编辑</button><button class="tm-link" on:click={()=>{if(confirm('从此浏览器移除该实例的配置？')){if(editing===p.id)clear();onRemove(p.id)}}}>移除</button></div>
    {:else}<div class="tm-empty">尚未添加实例</div>{/each}
  </section>
</div>
<section class="tm-panel tm-section-head appearance">
  <h2>主题</h2>
  <ThemeSwitch/>
</section>
<section class="tm-panel">
  <h2>车辆信息</h2>
  <label><input type="checkbox" checked={showFullVin} on:change={event=>setShowFullVin(event.currentTarget.checked)}/> 显示完整车辆序列号</label>
</section>

<section class="tm-panel">
  <h2>行程显示</h2>
  <label><input type="checkbox" checked={hideShortDrives} on:change={event=>setHideShortDrives(event.currentTarget.checked)}/> 隐藏不足 100 米的行程</label>
</section>

<style>
  .appearance {margin:16px 0 0}
</style>

