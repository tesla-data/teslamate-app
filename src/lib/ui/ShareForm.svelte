<script lang="ts">
  import {onDestroy,onMount} from 'svelte';
  import Icon from './Icon.svelte';
  import {isObject,localDate,dayRange,request,when,messageOf,type Profile,type ShareParams} from './format.ts';
  import type {Drive} from '$lib/types.ts';
  export let connection: Profile;
  export let car: number;
  export let drive: Drive | null = null;
  let kind: ShareParams['kind'] = drive ? 'drive' : 'day';
  let date = localDate();
  let from = localDate(new Date().setHours(0,0,0,0),true);
  let to = localDate(new Date(),true);
  let busy = false, message = '', link = '', copied = false;
  type SavedShare = {path:string; time:number; label:string};
  let created: SavedShare[] = [];
  const historyKey = () => 'tm-shares-' + connection.id + '-' + car;
  function readHistory() {
    try {
      const value: unknown = JSON.parse(localStorage.getItem(historyKey()) || '[]');
      created = Array.isArray(value) ? value.filter((s: unknown): s is SavedShare =>
        isObject(s) && typeof s.path === 'string' && /^\/s\/[\w-]+$/.test(s.path) &&
        typeof s.label === 'string' && typeof s.time === 'number') : [];
    } catch {created=[];}
  }
  function saveHistory(items: SavedShare[]) {
    localStorage.setItem(historyKey(),JSON.stringify(items));
    window.dispatchEvent(new Event('tm-share-history'));
  }
  onMount(()=>{
    readHistory();
    window.addEventListener('tm-share-history', readHistory);
    return ()=>window.removeEventListener('tm-share-history',readHistory);
  });
  const controller = new AbortController();
  onDestroy(() => controller.abort());
  async function create() {
    busy = true; message = ''; link = ''; copied = false;
    try {
      let params: ShareParams;
      if (kind === 'drive') {
        if (!drive) throw Error('请选择行程');
        params = {car,kind,id:drive.id};
      } else if (kind === 'day') {
        params = {car,kind,...dayRange(date,date)};
      } else {
        const begin = +new Date(from), end = +new Date(to);
        if (!Number.isFinite(begin) || !Number.isFinite(end) || begin >= end) throw Error('结束时间应晚于开始时间');
        params = {car,kind,from:begin,to:end};
      }
      const result = await request('share',connection,params,controller.signal);
      if (controller.signal.aborted) return;
      link = new URL(result.path,window.location.origin).href;
      readHistory();
      saveHistory([{path:result.path,time:Date.now(),label:kind==='drive'?'单次驾驶':kind==='day'?date:from+' — '+to},...created]);
    } catch (err) {if (!controller.signal.aborted) message = messageOf(err);} finally {busy = false;}
  }
  async function copy() {
    try {await navigator.clipboard.writeText(link);copied=true}
    catch {message = '可在下方选中链接并复制';}
  }
  async function revoke(path: string) {
    if (!confirm('撤销后，持有此链接的人将无法再查看这份行程。继续？')) return;
    busy=true;message='';
    try {
      await request('revoke',connection,{token:path.slice(path.lastIndexOf('/')+1)},controller.signal);
      readHistory();saveHistory(created.filter(s=>s.path!==path));
      if (link===new URL(path,location.origin).href) link='';
    } catch(err){if (!controller.signal.aborted) message=messageOf(err)}
    finally {busy=false}
  }
</script>
<section class="tm-panel"><h2>分享行程</h2>
  <form class="tm-filters" on:submit|preventDefault={create}>
    <label>分享范围<select bind:value={kind} disabled={busy} on:change={()=>{link='';message=''}}>
      {#if drive}<option value="drive">单次驾驶</option>{/if}
      <option value="day">某一天</option><option value="range">自选时段</option>
    </select></label>
    {#if kind === 'day'}<label>日期<input required type="date" bind:value={date}/></label>
    {:else if kind === 'range'}<label>开始时间<input required type="datetime-local" bind:value={from}/></label><label>结束时间<input required type="datetime-local" bind:value={to}/></label>{/if}
    <button class="tm-btn primary" disabled={busy}><Icon name="share" size={15}/>{busy?'生成中…':'生成链接'}</button>
  </form>
  <p class="tm-msg">持有链接的人可以查看所选时段的地图和记录。超过 48 小时的时段仅分享地图轨迹。</p>
  {#if message}<p class="tm-msg error" role="status">{message}</p>{/if}
  {#if link}<div class="tm-form"><input class="tm-share-url" aria-label="分享链接" readonly value={link} on:focus={e=>e.currentTarget.select()}/><div class="tm-actions"><button class="tm-btn" on:click={copy}>{copied ? '已复制' : '复制链接'}</button><a class="tm-link" href={link} target="_blank" rel="noreferrer">打开分享页 ↗</a></div></div>{/if}
  {#if created.length}<details><summary>本机创建的分享（{created.length}）</summary>
    {#each created as s}<div class="tm-record"><a class="tm-link" href={s.path} target="_blank" rel="noreferrer">{s.label}<small>{when(s.time)}</small></a><button class="tm-btn" disabled={busy} on:click={()=>revoke(s.path)}>撤销</button></div>{/each}
  </details>{/if}
</section>

