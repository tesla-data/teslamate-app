<script lang="ts">
  import {onMount} from 'svelte';
  import Settings from '$lib/ui/Settings.svelte';
  import Records from '$lib/ui/Records.svelte';
  import FootprintExplorer from '$lib/ui/FootprintExplorer.svelte';
  import Dashboard from '$lib/ui/Dashboard.svelte';
  import ShareForm from '$lib/ui/ShareForm.svelte';
  import Icon from '$lib/ui/Icon.svelte';
  import VehiclePicker from '$lib/ui/VehiclePicker.svelte';
  import {CHARGE_BATCH_SIZE,chargeHistory,chargeRanges,type ChargeRange} from '$lib/ui/charge-history.ts';
  import {clearOverviews,loadOverview,saveOverview} from '$lib/ui/overview-cache.ts';
  import {nav,request,updatedAt,readProfile,messageOf,type Profile,type ViewAction,type PageResult,type DetailResult} from '$lib/ui/format.ts';
  import type { Vehicle, DataParams, Charge, CacheMeta } from '$lib/types.ts';
  import '$lib/ui/ui.css';

  const settingsLink = ['settings','设置','gear'] as const;
  type NavLink = (typeof nav)[number] | typeof settingsLink;
  const mobileLinks = nav.flatMap<NavLink>(item => item[0]==='footprints' ? [settingsLink,item] : [item]);
  const profileKey='tm-connections-v1', currentKey='tm-active-connection';
  const showFullVinKey='tm-show-full-vin';
  let showFullVin=false;
  const hideShortDrivesKey='tm-hide-short-drives';
  let hideShortDrives=true;
  let profiles: Profile[] = [], connection: Profile | null = null;
  let vehicles: Vehicle[] = [], car: number | null = null;
  let view: ViewAction | 'settings' = 'overview', id: number | null = null;
  let recordKind: 'drive' | 'charge' = 'drive';
  let recentCharges: Charge[] = [];
  let recentChargeCache: CacheMeta | undefined;
  let data: PageResult | null = null, detail: DetailResult | null = null;
  let ready=false, connecting=false, loading=false, detailBusy=false;
  let loadingMore=false, loadMoreError='';
  let error='', connectionError='', detailError='';
  let chargeRange: ChargeRange = 'all';
  let chargeLimit=CHARGE_BATCH_SIZE;
  let mobileNavOpen=false;
  let mobileNav: HTMLDivElement, mobileNavToggle: HTMLButtonElement;
  let pageHeading: HTMLDivElement;
  let statsRevision=0, statsLoading=false;
  let queryController: AbortController | undefined, detailController: AbortController | undefined, connectController: AbortController | undefined;
  const profileId = () => Array.from(crypto.getRandomValues(new Uint32Array(4)), v => v.toString(16).padStart(8,'0')).join('');
  $: matchingCharges = data?.action === 'charges' ? chargeHistory(data.charges,chargeRange) : null;
  $: records = data?.action === 'charges' && matchingCharges ? {...data,
    charges:matchingCharges.charges.slice(0,chargeLimit), totals:matchingCharges.totals,
    hasMore:matchingCharges.charges.length>chargeLimit}
    : data?.action === 'drives' ? data : null;
  $: vehicle = vehicles.find(v=>Number(v.id)===Number(car));
  $: isSettings = !connection || view==='settings';
  $: title = isSettings ? '实例设置' : nav.find(n=>n[0]===view)?.[1] || '车辆概览';
  $: driveSelected = view==='drives' && id!==null;
  $: refreshBusy = connecting || loading || detailBusy || loadingMore || (view==='stats' && statsLoading);

  function save() {
    localStorage.setItem(profileKey,JSON.stringify(profiles));
    if (connection) localStorage.setItem(currentKey,connection.id);
    else localStorage.removeItem(currentKey);
  }
  function setShowFullVin(value: boolean) {
    showFullVin=value;
    localStorage.setItem(showFullVinKey,String(value));
  }
  function setHideShortDrives(value: boolean) {
    hideShortDrives=value;
    localStorage.setItem(hideShortDrivesKey,String(value));
  }
  function restore() {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(profileKey) || '[]');
      profiles = Array.isArray(stored) ? stored.map(readProfile).filter(p=>p!==null) : [];
    } catch {profiles=[]}
    if (!profiles.length) {
      const url = localStorage.getItem('teslamate_api_urlbase')?.trim();
      const key = localStorage.getItem('teslamate_apikey')?.trim();
      if (url && key) remember({id:profileId(),url,key});
    }
  }
  function parseRoute(): {tab: ViewAction | 'settings'; record: number | null; kind:'drive' | 'charge'} {
    const [tab,search=''] = window.location.hash.slice(1).split('?');
    const next = tab==='settings' ? tab : nav.find(n=>n[0]===tab)?.[0] ?? 'overview';
    const params = new URLSearchParams(search);
    const value = params.get('id');
    const kind = next==='charges' || (next==='drives' && params.get('kind')==='charge') ? 'charge' : 'drive';
    return {tab:next,kind,record:['drives','charges'].includes(next) && /^[1-9]\d*$/.test(value || '') ? Number(value) : null};
  }
  function route(force=false) {
    const {tab,record,kind}=parseRoute(), tabChanged=view!==tab, recordChanged=record!==id || kind!==recordKind;
    mobileNavOpen=false;
    view=tab; id=record; recordKind=kind;
    if(tabChanged || force) {
      chargeRange='all'; refresh();
    } else if(recordChanged) loadDetail();
  }
  function closeMobileNav() {
    mobileNavOpen=false;
    mobileNavToggle.focus();
  }
  function handleMobileNavKey(event: KeyboardEvent) {
    if (mobileNavOpen && event.key==='Escape') closeMobileNav();
  }
  function dismissMobileNav(event: MouseEvent) {
    if (mobileNavOpen && event.target instanceof Node && !mobileNav.contains(event.target)) mobileNavOpen=false;
  }
  function selectRecord(value: number | null, kind: 'drive' | 'charge' = recordKind) {
    const suffix = view==='drives' && kind==='charge' ? '&kind=charge' : '';
    window.location.hash=view+(value?'?id='+value+suffix:'');
  }
  function resetRecord() {
    id=null;
    history.replaceState(history.state,'','#'+view);
    detailController?.abort();detail=null;detailBusy=false;detailError='';
  }
  function changeChargeRange(value: ChargeRange) {
    if (chargeRange===value) return;
    chargeRange=value;
    chargeLimit=CHARGE_BATCH_SIZE;resetRecord();
  }
  function remember(profile: Profile) {
    connection=profile;
    profiles=[...profiles.filter(p=>p.id!==profile.id),profile];
    save();
  }
  async function connect(profile: Profile,goHome=true,restored=false) {
    connectController?.abort();
    const abort = connectController = new AbortController();
    connecting=true;connectionError='';
    try {
      const url=new URL(profile.url);
      if (!['http:','https:'].includes(url.protocol) || url.username || url.password || url.hash || url.search) throw Error('请输入有效的 HTTP 或 HTTPS Grafana 地址');
      const normalized=url.href.replace(/\/+$/,'');
      const existing=profiles.find(p=>p.id===profile.id || (!profile.id && p.url===normalized));
      const next={id:existing?.id || profileId(),url:normalized,key:profile.key};
      const found = (await request('vehicles',next,{},abort.signal)).vehicles;
      if (abort.signal.aborted) return false;
      if (!Array.isArray(found)) throw Error('服务器返回了无效的车辆列表');
      const sameSource=existing?.url===next.url && existing.key===next.key;
      if (!found.length && !sameSource) throw Error('这个实例中没有可访问的车辆');
      if (existing && !sameSource) clearOverviews(existing.id);
      const previous=sameSource ? profiles.find(p=>p.id===next.id)?.car : undefined;
      const selected=found.find(v=>v.id===previous)?.id ?? found[0]?.id;
      const changed=car!==(selected ?? null);
      vehicles=found;car=selected ?? null;
      remember({...next,vehicles:found,car:selected});
      if (restored) {
        if (changed) {resetRecord();refresh()}
      } else {
        if (goHome) history.replaceState(history.state,'','#overview');
        route(true);
      }
      if (!found.length) throw Error('这个实例中没有可访问的车辆');
      return true;
    } catch(err) {
      if (!abort.signal.aborted) connectionError=messageOf(err);
      return false;
    } finally {if(connectController===abort) connecting=false}
  }
  function remove(identifier: string) {
    connectController?.abort();connecting=false;connectionError='';
    clearOverviews(identifier);
    profiles=profiles.filter(p=>p.id!==identifier);
    if (connection?.id===identifier) {
      queryController?.abort();detailController?.abort();
      connection=null;vehicles=[];car=null;data=null;detail=null;error='';
    }
    save();
    localStorage.removeItem('teslamate_api_urlbase');localStorage.removeItem('teslamate_apikey');
  }
  function changeCar(value: number) {
    if (!connection || car===value) return;
    car=value;
    remember({...connection,car});
    resetRecord();refresh();
  }
  async function loadDetail() {
    detailController?.abort();detail=null;detailError='';detailBusy=false;
    if (!connection || car===null || !id || !['drives','charges'].includes(view)) return;
    const abort=detailController=new AbortController();
    detailBusy=true;
    try {
      const result=await request(recordKind,connection,{car,id},abort.signal);
      if(!abort.signal.aborted) detail=result;
    } catch(err) {if(!abort.signal.aborted) detailError=messageOf(err)}
    finally {if(detailController===abort) detailBusy=false}
  }
  async function refresh() {
    queryController?.abort();data=null;error='';loading=false;loadingMore=false;loadMoreError='';loadDetail();
    chargeLimit=CHARGE_BATCH_SIZE; recentCharges=[]; recentChargeCache=undefined;
    if (view!=='stats') statsLoading=false;
    if (!connection || view==='settings' || !car) return;
    if (view==='stats' || view==='footprints') {statsRevision++; return}
    const profile = connection;
    const vehicleId = car;
    if (view==='overview') data=loadOverview(profile.id,vehicleId);
    const abort=queryController=new AbortController();
    loading=true;
    try {
      const params: DataParams={car};
      if (view==='drives') params.timezone=Intl.DateTimeFormat().resolvedOptions().timeZone;
      const [result, chargeResult]=await Promise.all([
        request(view,profile,params,abort.signal),
        view==='drives' ? request('charges',profile,{car},abort.signal) : undefined
      ]);
      if (abort.signal.aborted) return;
      recentCharges=chargeResult?.charges ?? [];
      recentChargeCache=chargeResult?._cache;
      data=result;
      if (result.action==='overview') saveOverview(profile.id,vehicleId,result);
    } catch(err) {if(!abort.signal.aborted) error=messageOf(err)}
    finally {if(queryController===abort) loading=false}
  }
  function loadMoreRecords() {
    if (view==='charges' && records?.action==='charges' && records.hasMore) chargeLimit+=CHARGE_BATCH_SIZE;
    if (view==='drives') void loadMoreDrives();
  }
  async function loadMoreDrives() {
    if (view!=='drives' || !connection || car===null || data?.action!=='drives' || !data.next || loadingMore) return;
    const current=data;
    const abort=queryController=new AbortController();
    loadingMore=true;loadMoreError='';
    try {
      const result=await request('drives',connection,{car, page:current.page+1, ...current.next,
        timezone:Intl.DateTimeFormat().resolvedOptions().timeZone},abort.signal);
      if (!abort.signal.aborted) data={...result, drives:[...current.drives,...result.drives]};
    } catch(err) {
      if (!abort.signal.aborted) loadMoreError=messageOf(err);
    } finally {
      if (queryController===abort) loadingMore=false;
    }
  }
  onMount(()=>{
    showFullVin=localStorage.getItem(showFullVinKey)==='true';
    hideShortDrives=localStorage.getItem(hideShortDrivesKey)!=='false';
    restore();
    const saved=profiles.find(p=>p.id===localStorage.getItem(currentKey)) || profiles[0];
    if (saved?.vehicles?.length) {
      connection=saved;vehicles=saved.vehicles;
      car=vehicles.find(v=>v.id===saved.car)?.id ?? vehicles[0].id;
    }
    route(true);
    ready=!saved || car!==null;
    if(saved) {
      void connect(saved,false,car!==null).finally(()=>{ready=true});
    }
    const handle=()=>route();
    window.addEventListener('hashchange',handle);
    return ()=>{window.removeEventListener('hashchange',handle);connectController?.abort();queryController?.abort();detailController?.abort()};
  });
</script>
<svelte:head><title>{title} · TeslaMate</title><meta name="description" content="TeslaMate 行程、充电与车辆数据"/></svelte:head>
<svelte:window on:keydown={handleMobileNavKey} on:click={dismissMobileNav}/>

{#snippet navLinks(links: readonly NavLink[], onSelect?: () => void)}
  {#each links as [tab,label,icon]}
    {@const active = tab==='settings' ? isSettings : !isSettings && view===tab}
    <a href={'#'+tab} class:active aria-current={active?'page':undefined} on:click={onSelect}><Icon name={icon}/>{label}</a>
  {/each}
{/snippet}

<div class="tm-shell">
  <aside class="tm-sidebar">
    <a class="tm-brand" href="#overview"><span class="tm-mark"><Icon name="route" size={25}/></span>TeslaMate</a>
    <nav class="tm-nav" aria-label="主导航">
      {@render navLinks(nav)}
    </nav>
    <div class="tm-rail-end"><a class="tm-nav-button" class:active={isSettings} href="#settings"><Icon name="gear"/>实例设置</a></div>
  </aside>
  <main class="tm-main">
    <header class="tm-topbar">
      <div class="tm-mobile-nav" bind:this={mobileNav}>
        <button class="tm-icon-button tm-nav-toggle" type="button" bind:this={mobileNavToggle} aria-label={mobileNavOpen?'关闭导航':'打开导航'} aria-expanded={mobileNavOpen} aria-controls="mobile-navigation" on:click={()=>mobileNavOpen=!mobileNavOpen}>
          <Icon name={mobileNavOpen?'close':'menu'} size={20}/>
        </button>
        <nav class="tm-nav tm-nav-panel" id="mobile-navigation" aria-label="主导航" hidden={!mobileNavOpen}>
          {@render navLinks(mobileLinks,closeMobileNav)}
        </nav>
      </div>
      {#if connection}<VehiclePicker {vehicles} {car} onSelect={changeCar}/>{:else}<div class="tm-tools"><span class="tm-label">车辆数据</span></div>{/if}
      <div class="tm-tools">
        {#if connection}
          <button class="tm-icon-button tm-refresh" type="button" aria-label="刷新数据" title={refreshBusy?'正在拉取数据':'刷新数据'}
            aria-busy={refreshBusy} disabled={refreshBusy} on:click={()=>view==='settings' && connection?connect(connection,false):refresh()}>
            <Icon name="refresh" size={17}/>
          </button>
        {/if}
      </div>
    </header>
    <div class="tm-content" class:drive-selected={driveSelected}>
      <div class="tm-heading" bind:this={pageHeading}><h1>{title}</h1>
      {#if view==='drives' && connection && car!==null && detail?.action==='drive' && detail.drive.id===id}
        {#key [connection.id,car,detail.drive.id].join('/')}
          <ShareForm {connection} {car} target={{kind:'drive',drive:detail.drive}}/>
        {/key}
      {/if}</div>
      {#if connectionError}<div class="tm-panel" role="alert"><p class="tm-msg error">{connectionError}</p></div>{/if}
      {#if error}<div class="tm-panel" role="alert"><p class="tm-msg error">{data?.action==='overview' ? '刷新失败，当前显示上次获取的数据。' : ''}{error}</p>{#if !isSettings}<button class="tm-btn" on:click={refresh}>重试</button>{/if}</div>{/if}
      {#if !ready}<div class="tm-msg" role="status">{connecting?'正在连接已保存的实例…':'读取浏览器配置中…'}</div>
      {:else if !connection || car===null || view==='settings'}
        <Settings {profiles} {showFullVin} {setShowFullVin} {hideShortDrives} {setHideShortDrives} selected={connection?.id || ''} busy={connecting} onConnect={connect} onSelect={connect} onRemove={remove}/>
      {:else if view==='footprints'}
        {#key JSON.stringify([connection.id,connection.url,connection.key,car])}
          <FootprintExplorer {connection} {car} {vehicles} revision={statsRevision}/>
        {/key}
      {:else if view==='stats'}
        {#await import('$lib/ui/StatsExplorer.svelte')}
          <section class="tm-panel" role="status">正在打开行驶统计…</section>
        {:then module}
          {#key JSON.stringify([connection.id,connection.url,connection.key,car])}
            <module.default {connection} {car} {hideShortDrives} revision={statsRevision} bind:busy={statsLoading}/>
          {/key}
        {:catch}
          <p class="tm-msg error" role="alert">统计页面加载失败，请刷新页面重试。</p>
        {/await}
      {:else}
        {#if view==='charges'}
          <div class="tm-filters tm-charge-ranges" role="group" aria-label="充电时间范围">
            {#each chargeRanges as [value,label]}
              <button class="tm-btn" class:primary={chargeRange===value} type="button" aria-pressed={chargeRange===value} on:click={()=>changeChargeRange(value)}>{label}</button>
            {/each}
          </div>
        {/if}
        <div class="tm-stack">
          {#if loading && !data}<section class="tm-panel" role="status">正在读取车辆数据…</section>
          {:else if data}
            {#if data._cache?.stale}<p class="tm-msg" role="status">上游暂时不可用，当前显示 {updatedAt(data._cache.savedAt)} 保存的{data.action === 'charges' ? '充电记录' : '记录'}。</p>{/if}
            {#if recentChargeCache?.stale}<p class="tm-msg" role="status">上游暂时不可用，当前显示 {updatedAt(recentChargeCache.savedAt)} 保存的充电记录。</p>{/if}
            {#if records}
              {#key records.action==='charges' ? chargeRange : records.action}
                <Records data={records} mapCharges={matchingCharges?.charges ?? []} {recentCharges} {hideShortDrives} {recordKind} {detail} {detailBusy} {detailError} {id} {pageHeading} {selectRecord} {loadingMore} {loadMoreError} {loadMoreRecords} retryDetail={loadDetail}>
                  {#snippet chargeShare()}
                    {#if connection && car!==null && detail?.action==='charge' && detail.charge.id===id}
                      {#key [connection.id,car,id].join('/')}
                        <ShareForm {connection} {car} target={{kind:'charge',charge:detail.charge}}/>
                      {/key}
                    {/if}
                  {/snippet}
                </Records>
              {/key}
            {:else if data.action!=='drives' && data.action!=='charges'}
              <Dashboard {data} {vehicle} {showFullVin}
                currentOdometer={data.action==='updates' ? loadOverview(connection.id,car)?.odometer ?? null : null}/>
            {/if}
          {/if}
        </div>
      {/if}
    </div>
  </main>
</div>

<style>
  @media (prefers-reduced-motion:no-preference) {
    .tm-refresh:disabled :global(svg) {animation:refresh-spin 1s linear infinite}
  }
  @keyframes refresh-spin {to {transform:rotate(360deg)}}

  @media(min-width:761px) {
    .drive-selected {--record-detail-top:64px}
    .drive-selected .tm-heading {position:sticky;top:0;z-index:2;background:var(--bg)}
  }
</style>

