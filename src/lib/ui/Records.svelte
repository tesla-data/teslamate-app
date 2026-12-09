<script lang="ts">
  import {tick,type Snippet} from 'svelte';
  import TripView from './TripView.svelte';
  import ChargeDetail from './ChargeDetail.svelte';
  import ChargeMap from './ChargeMap.svelte';
  import Icon from './Icon.svelte';
  import ActivityTimeline from './ActivityTimeline.svelte';
  import {recentTimeline,type Activity,type ActivitySelection} from './activity-timeline.ts';
  import type {Charge, DriveHistoryRow} from '$lib/types.ts';
  import {celsius,localDate,fmt,minutes,when,updatedAt,modes,type ListResult,type DetailResult} from './format.ts';
  export let recentCharges: Charge[];
  export let mapCharges: Charge[];
  export let hideShortDrives: boolean;
  export let recordKind: ActivitySelection['kind'];
  export let data: ListResult;
  export let detail: DetailResult | null;
  export let detailError: string;
  export let detailBusy: boolean;
  export let id: number | null;
  export let pageHeading: HTMLDivElement;
  export let selectRecord: (id: number | null, kind?: ActivitySelection['kind']) => void;
  export let loadingMore: boolean;
  export let loadMoreError: string;
  export let loadMoreRecords: () => void;
  export let retryDetail: () => void;
  export let chargeShare: Snippet;
  let previousRecord = '';
  let detailPane: HTMLDivElement;
  let backButton: HTMLButtonElement;
  let chargeMapHeading: HTMLHeadingElement;
  let returnToChargeMap = false;
  let listPosition: {row: HTMLButtonElement; top: number} | undefined;
  $: driving = data.action === 'drives';
  const batchSize = 20;
  let activityLimit = batchSize;
  $: activities = data.action === 'drives' ? recentTimeline(data.drives,recentCharges,!!data.next,hideShortDrives) : [];
  $: days = data.action === 'drives' ? groupByDay(activities.slice(0,activityLimit),data.drives) : [];
  $: moreActivities = activities.length > activityLimit;
  $: syncRecordScroll(id,recordKind);
  const modeKeys = ['ac','dc','unknown'] as const;

  function groupByDay(events: Activity[], drives: DriveHistoryRow[]) {
    const summaries = new Map(drives.map(drive => [drive.day,drive]));
    const days = new Map<string,Activity[]>();
    for (const event of events) {
      const day = localDate(event.start);
      const rows = days.get(day);
      if (rows) rows.push(event);
      else days.set(day,[event]);
    }
    return Array.from(days, ([day,rows]) => ({day,rows,summary:summaries.get(day)}));
  }

  function loadNext() {
    if (data.action==='drives') {
      if (loadingMore) return;
      activityLimit+=batchSize;
      if (moreActivities) return;
    }
    loadMoreRecords();
  }

  function watchListEnd(node: HTMLDivElement) {
    const observer = new IntersectionObserver(entries => {
      if (node.isConnected && entries.some(entry => entry.isIntersecting)) loadNext();
    });
    observer.observe(node);
    return {destroy: () => observer.disconnect()};
  }

  function openRecord(record: number, row: HTMLButtonElement, kind: ActivitySelection['kind'] = recordKind) {
    returnToChargeMap = false;
    listPosition = {row, top:row.getBoundingClientRect().top};
    selectRecord(record, kind);
  }

  async function syncRecordScroll(record: number | null, kind: string) {
    const key = record === null ? '' : kind + record;
    if (key === previousRecord || typeof window === 'undefined') return;
    previousRecord = key;
    const position = listPosition;
    await tick();
    if (key !== previousRecord || !detailPane?.isConnected) return;

    if (record === null && returnToChargeMap && chargeMapHeading?.isConnected) {
      returnToChargeMap = false;
      chargeMapHeading.focus();
      return;
    }
    if (!window.matchMedia('(max-width: 760px)').matches) {
      if (record !== null) detailPane.scrollTop = 0;
    } else if (record !== null) {
      backButton?.focus({preventScroll:true});
      const top = driving ? pageHeading : detailPane;
      window.scrollTo(0, window.scrollY + top.getBoundingClientRect().top - 12);
    } else if (position?.row.isConnected) {
      position.row.focus({preventScroll:true});
      window.scrollTo(0, window.scrollY + position.row.getBoundingClientRect().top - position.top);
    }
  }

</script>
{#snippet dcBolt()}
  <span class="dc-bolt" role="img" aria-label="直流充电" title="直流充电"><Icon name="bolt" size={14}/></span>
{/snippet}
<div class="tm-stack">
{#if data.action === 'charges'}
  {@const totals = data.totals}
  {@const energy = totals.total}
  <section class="tm-panel"><div class="tm-section-head"><h2>充电量构成</h2><Icon name="bolt"/></div>
    <div class="tm-section-head"><span class="tm-label">累计充入电量</span><strong>{fmt(totals.total)} kWh</strong></div>
    <div class="tm-band">{#each modeKeys as mode}<i style:width={(energy ? totals[mode]/energy*100 : 0)+'%'}></i>{/each}</div>
    <div class="tm-legend">{#each modeKeys as mode}<span><i class={'tm-dot '+mode}></i>{modes[mode]} · {fmt(totals[mode])} kWh（{fmt(energy ? totals[mode]/energy*100 : 0)}%）</span>{/each}</div>
  </section>
  {#if id === null}
    <section class="tm-panel">
      <h2 bind:this={chargeMapHeading} tabindex="-1">充电地图</h2>
      <ChargeMap charges={mapCharges} onDetail={() => {returnToChargeMap = true;}}/>
    </section>
  {/if}
{/if}
<div class="tm-split" class:open={!!id} class:driving>
  <section class="tm-panel tm-records">
    <h2>{driving?'活动时间线':'充电明细'}</h2>
    {#if data.action === 'drives'}
      {#each days as {day,rows,summary} (day)}
        <h3 class="drive-day">
          <time datetime={day}>{day.replaceAll('-', '/')}</time>
          {#if summary}
            <span>{fmt(summary.dayDistance)} km</span>
            <span>{fmt(summary.dayWhPerKm)} Wh/km</span>
            <span>{celsius(summary.dayAverageOutsideTemperature)}</span>
          {/if}
        </h3>
        <ActivityTimeline events={rows} {day} focus={id===null ? null : {kind:recordKind,id}}
          onDetail={(record,row) => openRecord(record.id,row,record.kind)}/>
      {:else}{#if !data.next}<div class="tm-empty">暂无行驶或充电记录</div>{/if}{/each}
    {:else}
      {#each data.charges as row (row.id)}
        <button class="tm-record" class:selected={id===row.id} on:click={event=>openRecord(row.id,event.currentTarget)}>
          <span><strong>{row.address || '充电'}{#if row.mode==='dc'}{@render dcBolt()}{/if}</strong>
          <small>{when(row.start)} · {fmt(row.energy)} kWh{#if row.duration != null}{' · ' + minutes(row.duration)}{/if}</small></span><Icon name="arrow" size={15}/>
        </button>
      {:else}<div class="tm-empty">所选范围内没有记录</div>{/each}
    {/if}
    {#if loadMoreError}
      <p class="tm-msg error" role="alert">{loadMoreError}</p>
      <button class="tm-btn" on:click={loadMoreRecords}>重试</button>
    {:else if loadingMore}
      <p class="tm-msg" role="status">正在加载更多行程…</p>
    {:else if data.action === 'drives' ? (data.next || moreActivities) : data.hasMore}
      {#key data.action === 'drives' ? data.page + '/' + activityLimit : data.charges.length}
        <div class="list-end" use:watchListEnd aria-hidden="true"></div>
      {/key}
    {/if}
  </section>
  <div class="tm-detail tm-stack" bind:this={detailPane}>
    {#if detail?._cache?.stale}<p class="tm-msg" role="status">上游暂时不可用，详情保存于 {updatedAt(detail._cache.savedAt)}。</p>{/if}
    {#if id}
      <div class="tm-actions detail-actions" class:has-share={detail?.action==='charge'}>
        <button class="tm-btn tm-mobile" bind:this={backButton} on:click={()=>selectRecord(null)}><Icon name="back" size={15}/> 返回列表</button>
        {#if detail?.action==='charge'}{@render chargeShare()}{/if}
      </div>
    {/if}
    {#if detailError}<section class="tm-panel"><p class="tm-msg error" role="alert">{detailError}</p><button class="tm-btn" on:click={retryDetail}>重试</button></section>
    {:else if detailBusy}<section class="tm-panel" role="status">读取详情中…</section>
    {:else if detail?.action === 'drive'}
      <TripView data={detail}/>
    {:else if detail?.action === 'charge'}
      <ChargeDetail {detail}/>
    {:else if driving}<section class="tm-panel"><h2>记录详情</h2><p class="tm-empty">选择左侧的一条记录查看详情</p></section>{/if}
  </div>
</div>
</div>

<style>
  .dc-bolt {display:inline-flex;align-items:center;height:1lh;vertical-align:top;margin-inline-start:.3em;color:var(--accent)}
  .drive-day {display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 10px;margin:12px 0 0;padding:8px;border-radius:6px;background:var(--surface-alt);font-size:13px;font-variant-numeric:tabular-nums}
  .drive-day span {color:var(--muted);font-weight:500;white-space:nowrap}
  .list-end {height:1px}
  .tm-split:not(.open):not(.driving) {grid-template-columns:minmax(0,1fr)}
  @media(min-width:761px) {
    .detail-actions:not(.has-share) {display:none}
    .tm-split.driving {grid-template-columns:var(--drive-detail-columns)}
    .tm-detail {position:sticky;top:var(--record-detail-top,16px);min-width:0;max-height:calc(100dvh - max(72px,var(--record-detail-top,16px) + 16px));overflow:auto}
  }
</style>

