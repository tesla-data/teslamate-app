<script lang="ts">
  import {onDestroy} from 'svelte';
  import Icon from './Icon.svelte';
  import {dayRange,isObject,request,when,messageOf,type Profile,type ShareParams} from './format.ts';
  import {monthRange} from './stats-route.ts';
  import {isSharePath} from '$lib/share-path.ts';
  import type {Charge,Drive} from '$lib/types.ts';
  type Target = {kind:'drive';drive:Drive} | {kind:'charge';charge:Charge} |
    {kind:'footprint';first:string;last:string;all:boolean;timezone:string} |
    {kind:'day';day:string;timezone:string} | {kind:'month';month:string;timezone:string};
  let {connection,car,target}: {connection:Profile;car:number;target:Target} = $props();
  const dialogId = $props.id();
  let dialog: HTMLDialogElement;
  let busy = $state(false), message = $state(''), link = $state(''), copied = $state(false);
  const titles = {footprint:'分享足迹',charge:'分享充电',day:'分享日行程',month:'分享月行程',drive:'分享行程'};
  const title = $derived(titles[target.kind]);
  const label = $derived(target.kind==='footprint' ? target.first+' 至 '+target.last : target.kind==='charge' ? '单次充电' : target.kind==='day' ? target.day :
    target.kind==='month' ? target.month : '单次驾驶');
  const description = $derived(target.kind==='footprint' ? label + (target.all ? ' · 全部车辆' : ' · 当前车辆') : target.kind==='charge' ? (target.charge.address || '充电') + ' · ' + when(target.charge.start) :
    target.kind==='day' ? target.day : target.kind==='month' ? target.month :
    (target.drive.from || '起点') + ' → ' + (target.drive.to || '终点') + ' · ' + when(target.drive.start));
  type SavedShare = {path:string; time:number; label:string};
  let created = $state<SavedShare[]>([]);
  const historyKey = () => 'tm-shares-v2-' + connection.id + '-' + car;
  function readHistory() {
    try {
      const value: unknown = JSON.parse(localStorage.getItem(historyKey()) || '[]');
      created = Array.isArray(value) ? value.filter((s: unknown): s is SavedShare =>
        isObject(s) && isSharePath(s.path) &&
        typeof s.label === 'string' && typeof s.time === 'number') : [];
    } catch {created=[];}
  }
  function saveHistory(items: SavedShare[]) {
    created = items;
    localStorage.setItem(historyKey(),JSON.stringify(items));
  }
  function open() {
    readHistory();
    dialog.showModal();
  }
  const controller = new AbortController();
  onDestroy(() => controller.abort());
  async function create() {
    if (busy || link) return;
    busy = true; message = ''; link = ''; copied = false;
    try {
      const params: ShareParams = target.kind==='footprint' ? {car,kind:'footprint',all:target.all,timezone:target.timezone,
        from:monthRange(target.first).from,to:monthRange(target.last).to} : target.kind==='day' ? {car,kind:'day',timezone:target.timezone,...dayRange(target.day,target.day)} :
        target.kind==='month' ? {car,kind:'month',timezone:target.timezone,...monthRange(target.month)} :
        {car,kind:target.kind,id:target.kind==='drive' ? target.drive.id : target.charge.id};
      const result = await request('share',connection,params,controller.signal);
      if (controller.signal.aborted) return;
      link = new URL(result.path,window.location.origin).href;
      readHistory();
      saveHistory([{path:result.path,time:Date.now(),label},...created.filter(s=>s.path!==result.path)]);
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
      await request('revoke',connection,{path},controller.signal);
      readHistory();saveHistory(created.filter(s=>s.path!==path));
      if (link===new URL(path,location.origin).href) link='';
    } catch(err){if (!controller.signal.aborted) message=messageOf(err)}
    finally {busy=false}
  }
</script>
<button class="tm-btn share-trigger" type="button" aria-haspopup="dialog" aria-controls={dialogId} onclick={open}><Icon name="share" size={16}/>{title}</button>
<dialog id={dialogId} aria-labelledby={dialogId+'-title'} bind:this={dialog}>
  <header class="share-heading">
    <h2 id={dialogId+'-title'}>{title}</h2>
    <button class="tm-icon-button" type="button" aria-label="关闭分享" onclick={()=>dialog.close()}><Icon name="close" size={19}/></button>
  </header>
  <p class="tm-msg">{description}</p>
  {#if !link}
    <button class="tm-btn primary" type="button" disabled={busy} onclick={create}><Icon name="share" size={15}/>{busy?'生成中…':'分享'}</button>
  {/if}
  {#if message}<p class="tm-msg error" role="status">{message}</p>{/if}
  {#if link}<div class="tm-form"><input class="tm-share-url" aria-label="分享链接" readonly value={link} onfocus={e=>e.currentTarget.select()}/><div class="tm-actions"><button class="tm-btn" onclick={copy}>{copied ? '已复制' : '复制链接'}</button><a class="tm-link" href={link} target="_blank" rel="noreferrer">打开分享页 ↗</a></div></div>{/if}
  {#if created.length}<details><summary>本机创建的分享（{created.length}）</summary>
    {#each created as s (s.path)}<div class="tm-record"><a class="tm-link" href={s.path} target="_blank" rel="noreferrer">{s.label}<small>{when(s.time)}</small></a><button class="tm-btn" disabled={busy} onclick={()=>revoke(s.path)}>撤销</button></div>{/each}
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

