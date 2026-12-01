<script lang="ts">
  import Chart from '$lib/Chart.svelte';
  import Icon from './Icon.svelte';
  import Metrics from './Metrics.svelte';
  import StateHistory from './StateHistory.svelte';
  import {fmt,updatedAt,minutes,nav,type DashboardResult} from './format.ts';
  import type { PlotPoint } from '$lib/timeline.ts';
  import type { Vehicle } from '$lib/types.ts';
  import {estimatedFullRange} from '$lib/range.ts';
  export let data: DashboardResult;
  export let vehicle: Vehicle | undefined;
  export let showFullVin = false;
  let mileage = false;
  let copyFeedback: {vin: string; message: string} | undefined;
  $: model = vehicle?.model && /^[3SXY]$/i.test(vehicle.model) ? 'Model ' + vehicle.model.toUpperCase() : vehicle?.model;
  const states: Record<string,string> = {online:'在线',asleep:'休眠',offline:'离线',charging:'充电中',driving:'行驶中',suspended:'暂停记录',updating:'更新中'};

  // Battery trend timestamps represent the database's UTC day buckets.
  const batteryDate = (time: number) => new Date(time).toLocaleDateString('zh-CN', {year:'numeric',month:'2-digit',day:'2-digit',timeZone:'UTC'});
  function batterySampleReadout(ratedWhPerKm: number | null | undefined) {
    return (point: PlotPoint, capacity: number, measurement: string) => {
      const mileage = point.odometer == null ? '—' : `${fmt(Math.round(point.odometer))} km`;
      const range = ratedWhPerKm != null && ratedWhPerKm > 0 ? `${fmt(capacity * 1000 / ratedWhPerKm)} km` : '—';
      return `${batteryDate(point.time)} · ${mileage} · ${measurement} · ${range}`;
    };
  }

  async function copyVin(vin: string, button: HTMLButtonElement) {
    let copied = false;
    try {
      await navigator.clipboard.writeText(vin);
      copied = true;
    } catch {
      // Clipboard API may be unavailable over HTTP on the local network.
      const input = document.createElement('textarea');
      input.value = vin;
      input.readOnly = true;
      input.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
      document.body.append(input);
      try {
        input.select();
        copied = document.execCommand('copy');
      } catch {
        copied = false;
      } finally {
        input.remove();
        button.focus({preventScroll:true});
      }
    }
    copyFeedback = {vin, message: copied ? '已复制序列号' : '无法复制序列号'};
  }
</script>
{#if data.action === 'overview'}
  {@const percentage = Math.min(100, Math.max(0, data.soc ?? 0))}
  {@const fullRange = estimatedFullRange(data)}
  <div class="tm-stack">
    <section class="tm-hero">
      <div class="tm-hero-meta">
        <small>当前车辆 · {states[data.state ?? ''] || data.state || '状态未知'}</small>
        {#if data.time != null}<small>自 {updatedAt(data.time)}</small>{/if}
      </div>
      <div class="tm-charge-summary">
        <span class="tm-battery-icon" aria-hidden="true"><span style:width={percentage+'%'}></span></span>
        <strong>{data.soc == null ? '电量 —' : fmt(data.soc) + '% 电量'}</strong>
        <span title="当前表显里程 / 推算满电里程">{data.range == null ? '—' : fmt(data.range) + 'KM'}/{fullRange == null ? '—' : fmt(fullRange) + 'KM'}</span>
      </div>
      <h2>{vehicle?.name || 'Tesla'}</h2>
      {#if data.stateHistory}<StateHistory history={data.stateHistory} labels={states}/>{/if}
    </section>
    <div class="tm-columns">
      <section class="tm-panel">
        <h2>车辆信息</h2>
        <dl class="overview-facts">
          <dt>车型</dt><dd>{[model,data.trim].filter(Boolean).join(' ') || '—'}</dd>
          <dt>总里程</dt><dd>{data.odometer == null ? '—' : fmt(data.odometer) + ' km'}</dd>
          <dt>系统版本号</dt><dd>{data.version || '—'}</dd>
          <dt>序列号</dt>
          <dd>
            {#if data.vin}
              {@const vin = data.vin}
              <button type="button" class="tm-link vin-copy" title="复制完整车辆序列号" aria-label="复制完整车辆序列号" on:click={event=>copyVin(vin,event.currentTarget)}>
                {showFullVin ? vin : vin.slice(0,-6) + '******'}
              </button>
              <span class="vin-feedback" role="status">{copyFeedback?.vin===vin ? copyFeedback.message : ''}</span>
            {:else}—{/if}
          </dd>
        </dl>
      </section>
      <section class="tm-panel">
        <h2>温度</h2>
        <dl class="overview-facts">
          <dt>空调</dt><dd>{data.climateSetting == null ? '—' : fmt(data.climateSetting) + ' °C'}</dd>
          <dt>车内</dt><dd>{data.insideTemperature == null ? '—' : fmt(data.insideTemperature) + ' °C'}</dd>
          <dt>车外</dt><dd>{data.temperature == null ? '—' : fmt(data.temperature) + ' °C'}</dd>
        </dl>
      </section>
    </div>
    <section><h2 class="tm-section-title">车辆记录</h2><div class="tm-grid">
      {#each nav.slice(1) as n}<a class="tm-tile" href={'#'+n[0]}><Icon name={n[2]}/>{n[1]}<Icon name="arrow" size={16}/></a>{/each}
    </div></section>
  </div>
{:else if data.action === 'battery'}
  <div class="tm-stack">
    <div class="tm-columns"><section class="tm-hero"><small>估算电池健康度</small><h2>{fmt(data.health)}<span style="font-size:.44em"> %</span></h2>
    <small>{data.health == null ? '充电记录不足，暂无法估算' : '当前可用容量相对于历史参考容量'}</small></section>
    <section class="tm-panel"><h2>容量估算</h2><Metrics items={[['当前可用',fmt(data.current),'kWh'],['历史参考',fmt(data.reference),'kWh']]}/>
      <p class="tm-msg">额定能耗 {vehicle?.ratedWhPerKm == null ? '—' : fmt(vehicle.ratedWhPerKm) + ' Wh/km'}</p>
      <p class="tm-msg">有效充电样本 {fmt(data.samples)} 次{data.lastSample != null ? ' · '+updatedAt(data.lastSample) : ''}</p>
      {#if data.range != null}<p class="tm-msg">满电预估续航 {fmt(data.range)} km</p>{/if}
    </section></div>
    <section class="tm-panel"><div class="tm-section-head"><h2>容量变化</h2><button class="tm-btn" aria-pressed={mileage} on:click={()=>mileage=!mileage}>{mileage?'按里程 · 切换至日期':'按日期 · 切换至里程'}</button></div>
      {#if !data.trend?.length}<div class="tm-empty">暂无容量历史记录</div>
      {:else}<Chart points={data.trend} series={[{key:'capacity',label:'估算可用容量',unit:'kWh'}]}
        xKey={mileage?'odometer':'time'} xUnit="km" compress={false} showMetricButtons={false} formatTime={batteryDate}
        formatSample={batterySampleReadout(vehicle?.ratedWhPerKm)}/>{/if}
    </section>
  </div>
{:else if data.action === 'stats'}
  <div class="tm-stack">
    <Metrics items={[['行驶里程',fmt(data.distance),'km'],['总时长',minutes(data.duration)],['行程',fmt(data.drives),'次'],['累计能耗',fmt(data.energy),'kWh']]}/>
    <section class="tm-panel"><h2>每日里程</h2>
    {#if data.days?.length}<Chart points={data.days} series={[{key:'distance',label:'里程',unit:'km'}]} compress={false}/>
      <div class="tm-scroll"><table class="tm-rows"><thead><tr><th>日期</th><th>里程</th><th>驾驶时长</th><th>行程数</th></tr></thead><tbody>{#each [...data.days].reverse() as d}<tr><td>{new Date(d.time).toLocaleDateString('zh-CN')}</td><td>{fmt(d.distance)} km</td><td>{minutes(d.duration)}</td><td>{fmt(d.drives)}</td></tr>{/each}</tbody></table></div>
    {:else}<div class="tm-empty">这个时段没有行驶统计</div>{/if}</section>
  </div>
{:else if data.action === 'updates'}
  <section class="tm-panel"><h2>车辆软件版本</h2>{#if data.updates?.length}<div class="tm-scroll"><table class="tm-rows"><thead><tr><th>版本</th><th>更新时间</th><th>耗时</th></tr></thead><tbody>{#each data.updates as u}<tr><td><strong>{u.version}</strong></td><td>{updatedAt(u.time)}</td><td>{minutes(u.duration)}</td></tr>{/each}</tbody></table></div>{:else}<div class="tm-empty">暂无软件更新记录</div>{/if}</section>
{/if}

<style>
  .overview-facts {display:grid;grid-template-columns:max-content minmax(0,1fr);gap:12px 16px;margin:0}
  .overview-facts dt {color:var(--muted)}
  .overview-facts dd {margin:0;text-align:right;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
  .vin-copy {padding:0;text-align:inherit;overflow-wrap:anywhere}
  .vin-feedback:not(:empty) {display:block;color:var(--muted);font-size:.8125rem}
</style>

