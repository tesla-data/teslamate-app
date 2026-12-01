<script lang="ts">
  import {onDestroy,onMount} from 'svelte';
  import Icon from './Icon.svelte';
  import {isObject,request,when,messageOf,type Profile} from './format.ts';
  import type {Drive} from '$lib/types.ts';
  export let connection: Profile;
  export let car: number;
  export let drive: Drive;
  let dialog: HTMLDialogElement;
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
    created = items;
    localStorage.setItem(historyKey(),JSON.stringify(items));
  }
  onMount(readHistory);
  const controller = new AbortController();
  onDestroy(() => controller.abort());
  async function create() {
    if (busy || link) return;
    busy = true; message = ''; link = ''; copied = false;
    try {
      const result = await request('share',connection,{car,kind:'drive',id:drive.id},controller.signal);
      if (controller.signal.aborted) return;
      link = new URL(result.path,window.location.origin).href;
      readHistory();
      saveHistory([{path:result.path,time:Date.now(),label:'单次驾驶'},...created]);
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
<button class="tm-btn share-trigger" type="button" aria-haspopup="dialog" aria-controls="drive-share" on:click={()=>dialog.showModal()}><Icon name="share" size={16}/>分享行程</button>
<dialog id="drive-share" aria-labelledby="drive-share-title" bind:this={dialog}>
  <header class="share-heading">
    <h2 id="drive-share-title">分享行程</h2>
    <button class="tm-icon-button" type="button" aria-label="关闭分享" on:click={()=>dialog.close()}><Icon name="close" size={19}/></button>
  </header>
  <p class="tm-msg">{drive.from || '起点'} → {drive.to || '终点'} · {when(drive.start)}</p>
  {#if !link}
    <button class="tm-btn primary" type="button" disabled={busy} on:click={create}><Icon name="share" size={15}/>{busy?'生成中…':'分享'}</button>
  {/if}
  {#if message}<p class="tm-msg error" role="status">{message}</p>{/if}
  {#if link}<div class="tm-form"><input class="tm-share-url" aria-label="分享链接" readonly value={link} on:focus={e=>e.currentTarget.select()}/><div class="tm-actions"><button class="tm-btn" on:click={copy}>{copied ? '已复制' : '复制链接'}</button><a class="tm-link" href={link} target="_blank" rel="noreferrer">打开分享页 ↗</a></div></div>{/if}
  {#if created.length}<details><summary>本机创建的分享（{created.length}）</summary>
    {#each created as s}<div class="tm-record"><a class="tm-link" href={s.path} target="_blank" rel="noreferrer">{s.label}<small>{when(s.time)}</small></a><button class="tm-btn" disabled={busy} on:click={()=>revoke(s.path)}>撤销</button></div>{/each}
  </details>{/if}
</dialog>

<style>
  .share-trigger {flex:none}
  dialog {width:min(440px,calc(100% - 32px));max-height:calc(100dvh - 32px);padding:18px;color:var(--ink);background:var(--surface);border:1px solid var(--line);border-radius:16px;box-shadow:0 12px 44px #0003;overscroll-behavior:contain}
  dialog::backdrop {background:#0006}
  .share-heading {display:flex;align-items:center;justify-content:space-between;gap:12px}
  .share-heading h2 {margin:0;font-size:18px}
  .share-heading button {flex:none}
  dialog > .tm-msg {margin:10px 0 14px;overflow-wrap:anywhere}
  details {margin-top:14px;font-size:14px}
  summary {cursor:pointer}
</style>

