<script lang="ts">
  import {tick} from 'svelte';
  import TripView from './TripView.svelte';
  import TrackMap from '$lib/TrackMap.svelte';
  import ShareForm from './ShareForm.svelte';
  import ChargeCurve from './ChargeCurve.svelte';
  import chargePin from './charge-pin.svg';
  import Metrics from './Metrics.svelte';
  import Icon from './Icon.svelte';
  import type {DriveHistoryRow} from '$lib/types.ts';
  import {fmt,minutes,when,updatedAt,modes,type ListResult,type DetailResult,type Profile} from './format.ts';
  export let data: ListResult;
  export let detail: DetailResult | null;
  export let detailError: string;
  export let detailBusy: boolean;
  export let id: number | null;
  export let connection: Profile;
  export let car: number;
  export let selectRecord: (id: number | null) => void;
  export let changePage: (page: number) => void;
  export let loadingMore: boolean;
  export let loadMoreError: string;
  export let loadMoreDrives: () => void;
  export let retryDetail: () => void;
  let previousRecord: number | null = null;
  let detailPane: HTMLDivElement;
  let backButton: HTMLButtonElement;
  let listPosition: {data: ListResult; row: HTMLButtonElement; top: number} | undefined;
  $: page = data.page;
  $: driving = data.action === 'drives';
  $: days = data.action === 'drives' ? groupByDay(data.drives) : [];
  $: syncRecordScroll(id);
  const modeKeys = ['ac','dc','unknown'] as const;
  const driveTime = new Intl.DateTimeFormat('zh-CN', {hour:'2-digit', minute:'2-digit', hourCycle:'h23'});

  function groupByDay(drives: DriveHistoryRow[]) {
    const days = new Map<string, DriveHistoryRow[]>();
    for (const drive of drives) {
      const rows = days.get(drive.day);
      if (rows) rows.push(drive);
      else days.set(drive.day, [drive]);
    }
    return [...days];
  }

  function watchListEnd(node: HTMLDivElement) {
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) loadMoreDrives();
    });
    observer.observe(node);
    return {destroy: () => observer.disconnect()};
  }

  function openRecord(record: number, row: HTMLButtonElement) {
    listPosition = {data, row, top:row.getBoundingClientRect().top};
    selectRecord(record);
  }

  async function syncRecordScroll(record: number | null) {
    if (record === previousRecord || typeof window === 'undefined') return;
    previousRecord = record;
    const position = listPosition;
    await tick();
    if (record !== id || !detailPane?.isConnected) return;

    if (!window.matchMedia('(max-width: 760px)').matches) {
      if (record !== null) detailPane.scrollTop = 0;
    } else if (record !== null) {
      backButton?.focus({preventScroll:true});
      window.scrollTo(0, window.scrollY + detailPane.getBoundingClientRect().top - 12);
    } else if (position?.row.isConnected && (driving || position.data === data)) {
      position.row.focus({preventScroll:true});
      window.scrollTo(0, window.scrollY + position.row.getBoundingClientRect().top - position.top);
    }
  }

  function chargeRange(start: number | null, end: number | null, unit: '%' | 'km') {
    if (start == null && end == null) return '—';
    const endpoint = (value: number | null) => value == null ? '—' : fmt(Math.round(value)) + unit;
    return {start:endpoint(start), end:endpoint(end)};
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
{/if}
<div class="tm-split" class:open={!!id}>
  <section class="tm-panel tm-records">
    <h2>{driving?'行程列表':'充电明细'}</h2>
    {#if data.action === 'drives'}
      {#each days as [day, rows] (day)}
        <h3 class="drive-day">
          <time datetime={day}>{day.replaceAll('-', '/')}</time>
          <span>{fmt(rows[0].dayDistance)} km</span>
          <span>{fmt(rows[0].dayWhPerKm)} Wh/km</span>
        </h3>
        {#each rows as row (row.id)}
          <button class="tm-record" class:selected={id===row.id} on:click={event=>openRecord(row.id,event.currentTarget)}>
            <span><strong>{row.from || '起点'} → {row.to || '终点'}</strong>
            <small>{driveTime.format(row.start)} · {fmt(row.distance)} km</small></span><Icon name="arrow" size={15}/>
          </button>
        {/each}
      {:else}<div class="tm-empty">暂无驾驶行程</div>{/each}
      {#if loadMoreError}
        <p class="tm-msg error" role="alert">{loadMoreError}</p>
        <button class="tm-btn" on:click={loadMoreDrives}>重试</button>
      {:else if loadingMore}
        <p class="tm-msg" role="status">正在加载更多行程…</p>
      {:else if data.next}
        <div class="list-end" use:watchListEnd aria-hidden="true"></div>
      {/if}
    {:else}
      {#each data.charges as row (row.id)}
        <button class="tm-record" class:selected={id===row.id} on:click={event=>openRecord(row.id,event.currentTarget)}>
          <span><strong>{row.address || '充电'}{#if row.mode==='dc'}{@render dcBolt()}{/if}</strong>
          <small>{when(row.start)} · {fmt(row.energy)} kWh{#if row.duration != null}{' · ' + minutes(row.duration)}{/if}</small></span><Icon name="arrow" size={15}/>
        </button>
      {:else}<div class="tm-empty">所选范围内没有记录</div>{/each}
      {#if page>1 || data.hasMore}<div class="tm-paging"><button class="tm-btn" disabled={page<=1} on:click={()=>changePage(page-1)}>上一页</button><span>第 {page} 页</span><button class="tm-btn" disabled={!data.hasMore} on:click={()=>changePage(page+1)}>下一页</button></div>{/if}
    {/if}
  </section>
  <div class="tm-detail tm-stack" bind:this={detailPane}>
    {#if detail?._cache?.stale}<p class="tm-msg" role="status">上游暂时不可用，详情保存于 {updatedAt(detail._cache.savedAt)}。</p>{/if}
    {#if id}<button class="tm-btn tm-mobile" bind:this={backButton} on:click={()=>selectRecord(null)}><Icon name="back" size={15}/> 返回列表</button>{/if}
    {#if detailError}<section class="tm-panel"><p class="tm-msg error" role="alert">{detailError}</p><button class="tm-btn" on:click={retryDetail}>重试</button></section>
    {:else if detailBusy}<section class="tm-panel" role="status">读取详情中…</section>
    {:else if detail?.action === 'drive'}
      <TripView data={detail}/>
      {#key detail.drive.id}<ShareForm {connection} {car} drive={detail.drive}/>{/key}
    {:else if detail?.action === 'charge'}
      {@const charge = detail.charge}
      {@const averagePower = charge.energy != null && charge.duration != null && charge.duration > 0
        ? charge.energy * 60 / charge.duration : null}
      <section class="tm-panel charge-summary">
        <h2>{charge.address || '充电详情'}{#if charge.mode==='dc'}{@render dcBolt()}{/if}</h2>
        <p class="tm-msg">{when(charge.start)} — {when(charge.end)}</p>
        <Metrics items={[
          ['充入电量',fmt(charge.energy),'kWh'],['时长',minutes(charge.duration)],
          ['平均功率',fmt(averagePower),'kW'],['温度',fmt(charge.averageOutsideTemperature),'°C'],
          ['电量',chargeRange(charge.startSoc,charge.endSoc,'%')],
          ['表显里程',chargeRange(charge.startRatedRange,charge.endRatedRange,'km')]
        ]}/>
      </section>
      <section class="tm-panel"><h2>充电位置</h2>
        <TrackMap marker={{lat:charge.lat,lon:charge.lon,icon:chargePin,label:'充电位置地图',grayscale:charge.mode==='ac'}}/>
      </section>
      <ChargeCurve points={detail.points ?? []}/>
    {:else}<section class="tm-panel"><h2>{driving?'行程详情':'充电详情'}</h2><p class="tm-empty">选择左侧的一条记录查看详情</p></section>{/if}
  </div>
</div>
</div>

<style>
  .dc-bolt {display:inline-flex;align-items:center;height:1lh;vertical-align:top;margin-inline-start:.3em;color:var(--accent)}
  .drive-day {display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 10px;margin:12px 0 0;padding:8px;border-radius:6px;background:var(--surface-alt);font-size:13px;font-variant-numeric:tabular-nums}
  .drive-day span {color:var(--muted);font-weight:500;white-space:nowrap}
  .list-end {height:1px}
  .charge-summary {container:charge-summary / inline-size}
  .charge-summary :global(.tm-metrics) {grid-template-columns:repeat(2,minmax(0,1fr))}
  .charge-summary :global(.tm-metric) {padding:11px 9px;overflow-wrap:anywhere}
  .charge-summary :global(.tm-metric strong) {font-size:clamp(18px,4.5cqi,28px)}
  @container charge-summary (min-width:645px) {
    .charge-summary :global(.tm-metrics) {grid-template-columns:repeat(3,minmax(0,1fr))}
  }
  @media(min-width:761px) {
    .tm-detail {position:sticky;top:16px;min-width:0;max-height:calc(100dvh - 72px);overflow:auto}
  }
</style>

