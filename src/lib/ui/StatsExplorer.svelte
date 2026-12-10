<script lang="ts">
  import {onMount,tick} from 'svelte';
  import StatsOverview from './StatsOverview.svelte';
  import StatsMonth from './StatsMonth.svelte';
  import StatsDay from './StatsDay.svelte';
  import TripView from './TripView.svelte';
  import ChargeDetail from './ChargeDetail.svelte';
  import ShareForm from './ShareForm.svelte';
  import Icon from './Icon.svelte';
  import {dayRange,request,updatedAt,type Profile} from './format.ts';
  import {monthRange,parseStatsRoute,statsHash,type StatsRecord,type StatsRoute} from './stats-route.ts';
  import {statsResource} from './stats-resource.svelte.ts';

  let {connection,car,revision,hideShortDrives,busy=$bindable(false)}:{
    connection:Profile;car:number;revision:number;hideShortDrives:boolean;busy?:boolean
  }=$props();
  let route=$state<StatsRoute>(parseStatsRoute(typeof window==='undefined'?'#stats':window.location.hash));
  let attempt=$state(0);
  let daysAttempt=$state(0), footprintAttempt=$state(0);
  let wide=$state(false);
  let mapMonth=$state<string|null>(null);
  const month=$derived(route.month);
  const day=$derived(route.day);
  const recordKey=$derived(route.detail && route.focus ? route.focus.kind+'-'+route.focus.id : null);
  const footprintMonth=$derived(mapMonth===month ? month : null);
  $effect(()=>{
    if(month && !day && (wide || route.monthView==='map')) mapMonth=month;
  });
  const version=()=>revision+attempt;
  const timezone=Intl.DateTimeFormat().resolvedOptions().timeZone;
  const years=statsResource(()=> 'all',version,(_,signal)=>request('statsMonths',connection,{car,timezone},signal));
  const monthly=statsResource(()=>month,()=>revision+daysAttempt,(month,signal)=>
    request('statsMonthDays',connection,{car,timezone,...monthRange(month)},signal), true);
  const footprint=statsResource(()=>footprintMonth,()=>revision+footprintAttempt,(month,signal,refresh)=>
    request('statsMonthFootprint',connection,{car,timezone,refresh,...monthRange(month)},signal), true);
  const daily=statsResource(()=>day,version,(day,signal)=>
    request('statsDay',connection,{car,timezone,...dayRange(day,day)},signal));
  const record=statsResource(()=>recordKey,version,(key,signal)=>{
    const [kind,id]=key.split('-');
    return request(kind==='drive'?'drive':'charge',connection,{car,id:Number(id)},signal);
  });
  $effect(()=>{
    busy=years.pending || monthly.pending || footprint.pending || daily.pending || record.pending;
  });
  const scrollPositions=new Map<string,number>();
  function level(r:StatsRoute) {
    if(r.detail && r.focus) return r.day+'/'+r.focus.kind+'/'+r.focus.id;
    return r.day || r.month || 'years';
  }
  function syncRoute() {
    if(!/^#stats(?:\?|$)/.test(location.hash)) return;
    const next=parseStatsRoute(location.hash);
    const before=level(route), after=level(next);
    if(before!==after) scrollPositions.set(before,window.scrollY);
    route=next;
    if(before!==after) void tick().then(()=>window.scrollTo(0,scrollPositions.get(after) ?? 0));
  }
  onMount(()=>{
    const breakpoint=matchMedia('(min-width: 761px)');
    const syncWidth=()=>{wide=breakpoint.matches};
    syncWidth();
    breakpoint.addEventListener('change',syncWidth);
    window.addEventListener('hashchange',syncRoute);
    window.addEventListener('popstate',syncRoute);
    return ()=>{
      breakpoint.removeEventListener('change',syncWidth);
      window.removeEventListener('hashchange',syncRoute);
      window.removeEventListener('popstate',syncRoute);
    };
  });
  function navigate(next:StatsRoute,replace=false) {
    const hash=statsHash(next);
    if(hash===location.hash) return;
    const state={...history.state,statsParent:replace?history.state?.statsParent:level(route)};
    if(replace) history.replaceState(state,'',hash);
    else history.pushState(state,'',hash);
    syncRoute();
  }
  function back(next:StatsRoute) {
    if(history.state?.statsParent===level(next)) history.back();
    else navigate(next,true);
  }
  function openMonth(month:string) {
    navigate({...route,month,day:null,detail:false,focus:null,dayView:'list'},!!route.month);
  }
  function openDay(day:string,fromMap:boolean,focus?:StatsRecord) {
    navigate({...route,month:day.slice(0,7),day,detail:false,focus:focus??null,dayView:fromMap?'map':'list'});
  }
  function openDetail(focus:StatsRecord) {
    if(!route.detail) navigate({...route,focus},true);
    navigate({...route,focus,detail:true},route.detail);
  }
</script>

{#snippet status(resource:{error:string;pending:boolean},retry=()=>attempt++,label='正在读取记录…')}
  {#if resource.error}
    <section class="tm-panel" role="alert"><p class="tm-msg error">{resource.error}</p><button class="tm-btn" onclick={retry}>重试</button></section>
  {:else if resource.pending}
    <p class="tm-msg" role="status">{label}</p>
  {/if}
{/snippet}
{#snippet cache(data:{_cache?:{stale:boolean;savedAt:number}}|null)}
  {#if data?._cache?.stale}<p class="tm-msg" role="status">上游暂时不可用，当前显示 {updatedAt(data._cache.savedAt)} 保存的记录。</p>{/if}
{/snippet}

<div hidden={!!route.month}>
  {@render cache(years.data)}
  {#if years.data}<StatsOverview months={years.data.months} onMonth={openMonth}/>{:else}{@render status(years)}{/if}
</div>
{#if month}
  <div hidden={!!day}>
    <StatsMonth {month} summary={years.data?.months.find(row=>row.period===month)}
      days={monthly.data?.days} cells={footprint.data?.cells} markers={footprint.data?.markers} mode={route.monthView}
      onMode={mode=>navigate({...route,monthView:mode},true)} onDay={openDay} onMonth={openMonth}
      onBack={()=>back(parseStatsRoute('#stats'))}>
      <svelte:fragment slot="monthShare">
        {#key month}
          <ShareForm {connection} {car} target={{kind:'month',month,timezone}}/>
        {/key}
      </svelte:fragment>
      <svelte:fragment slot="daysStatus">
        {@render status(monthly,()=>daysAttempt++)}
      </svelte:fragment>
      <svelte:fragment slot="mapStatus">
        {@render status(footprint,()=>footprintAttempt++,'正在读取本月足迹…')}
      </svelte:fragment>
    </StatsMonth>
  </div>
{/if}
{#if route.day}
  <div>
    {@render cache(daily.data)}
    {#if daily.data}
      <StatsDay {hideShortDrives} day={route.day} summary={monthly.data?.days.find(d=>d.period===route.day)}
        positions={daily.data.positions} drives={daily.data.drives} charges={daily.data.charges} markers={daily.data.markers}
        mode={route.dayView} focus={route.focus} showDetail={route.detail}
        onMode={mode=>navigate({...route,dayView:mode},true)} onFocus={focus=>navigate({...route,focus},true)}
        onDetail={openDetail} onBack={()=>back({...route,day:null,detail:false,focus:null,dayView:'list'})}>
        <svelte:fragment slot="dayShare">
          {#key route.day}
            <ShareForm {connection} {car} target={{kind:'day',day:route.day,timezone}}/>
          {/key}
        </svelte:fragment>
        <div class="tm-stack">
          <div class="tm-actions">
            <button class="tm-btn" onclick={()=>back({...route,detail:false})}><Icon name="back" size={16}/>返回当日记录</button>
            {#key recordKey}
              {#if record.data?.action==='drive'}
                <ShareForm {connection} {car} target={{kind:'drive',drive:record.data.drive}}/>
              {/if}
            {/key}
          </div>
          {@render cache(record.data)}
          {#if record.data?.action==='drive'}<TripView data={record.data}/>
          {:else if record.data?.action==='charge'}
            {@const detail = record.data}
            <ChargeDetail {detail}>
              {#snippet share()}
                {#key detail.charge.id}
                  <ShareForm {connection} {car} target={{kind:'charge',charge:detail.charge}}/>
                {/key}
              {/snippet}
            </ChargeDetail>
          {:else}{@render status(record)}{/if}
        </div>
      </StatsDay>
    {:else}
      <button class="tm-link" onclick={()=>back({...route,day:null,focus:null,detail:false})}>‹ 返回月份</button>
      {@render status(daily)}
    {/if}
  </div>
{/if}
