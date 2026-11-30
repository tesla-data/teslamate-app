<script lang="ts">
  import TripView from './TripView.svelte';
  import ShareForm from './ShareForm.svelte';
  import Chart from '$lib/Chart.svelte';
  import Metrics from './Metrics.svelte';
  import Icon from './Icon.svelte';
  import {fmt,minutes,when,updatedAt,modes,type ListResult,type DetailResult,type Profile} from './format.ts';
  export let data: ListResult;
  export let detail: DetailResult | null;
  export let detailError: string;
  export let detailBusy: boolean;
  export let id: number | null;
  export let page: number;
  export let connection: Profile;
  export let car: number;
  export let selectRecord: (id: number | null) => void;
  export let changePage: (page: number) => void;
  export let retryDetail: () => void;
  $: driving = data.action === 'drives';
  $: rows = data.action === 'drives' ? data.drives : data.charges;
  const modeKeys = ['ac','dc','unknown'] as const;
  const chargeSeries = [{key:'power',label:'充电功率',unit:'kW'},{key:'soc',label:'电量',unit:'%'}] as const;
</script>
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
    {#each rows as row (row.id)}
      <button class="tm-record" class:selected={Number(id)===Number(row.id)} on:click={()=>selectRecord(row.id)}>
        <span><strong>{'distance' in row ? (row.from || '起点')+' → '+(row.to || '终点') : (row.address || modes[row.mode] || '充电')}</strong>
        <small>{when(row.start)} · {'distance' in row ? fmt(row.distance)+' km' : fmt(row.energy)+' kWh'}</small></span><Icon name="arrow" size={15}/>
      </button>
    {:else}<div class="tm-empty">所选范围内没有记录</div>{/each}
    {#if page>1 || data.hasMore}<div class="tm-paging"><button class="tm-btn" disabled={page<=1} on:click={()=>changePage(page-1)}>上一页</button><span>第 {page} 页</span><button class="tm-btn" disabled={!data.hasMore} on:click={()=>changePage(page+1)}>下一页</button></div>{/if}
  </section>
  <div class="tm-detail tm-stack">
    {#if detail?._cache?.stale}<p class="tm-msg" role="status">上游暂时不可用，详情保存于 {updatedAt(detail._cache.savedAt)}。</p>{/if}
    {#if id}<button class="tm-btn tm-mobile" on:click={()=>selectRecord(null)}><Icon name="back" size={15}/> 返回列表</button>{/if}
    {#if detailError}<section class="tm-panel"><p class="tm-msg error" role="alert">{detailError}</p><button class="tm-btn" on:click={retryDetail}>重试</button></section>
    {:else if detailBusy}<section class="tm-panel" role="status">读取详情中…</section>
    {:else if detail?.action === 'drive'}
      <TripView data={detail}/>
      {#key detail.drive.id}<ShareForm {connection} {car} drive={detail.drive}/>{/key}
    {:else if detail?.action === 'charge'}
      <section class="tm-panel"><h2>{detail.charge.address || '充电详情'}</h2><p class="tm-msg">{when(detail.charge.start)} — {when(detail.charge.end)}</p>
      <Metrics items={[
        ['充入电量',fmt(detail.charge.energy),'kWh'],['时长',minutes(detail.charge.duration)],
        ['类型',modes[detail.charge.mode] || '未知'],['开始电量',fmt(detail.charge.startSoc),'%'],['结束电量',fmt(detail.charge.endSoc),'%']
      ]}/></section>
      <section class="tm-panel"><h2>充电曲线</h2>{#if detail.points?.length}<Chart points={detail.points} series={chargeSeries}/>{:else}<div class="tm-empty">没有充电采样记录</div>{/if}</section>
    {:else}<section class="tm-panel"><h2>{driving?'行程详情':'充电详情'}</h2><p class="tm-empty">选择左侧的一条记录查看详情</p></section>{/if}
  </div>
</div>
</div>

