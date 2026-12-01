<script lang="ts">
  import type {SoftwareUpdate} from '$lib/types.ts';
  import {fmt} from './format.ts';

  export let updates: SoftwareUpdate[];
  export let currentOdometer: number | null;

  const date = new Intl.DateTimeFormat('zh-CN', {year:'numeric', month:'2-digit', day:'2-digit'});
  function usageDuration(duration: number | null): string {
    if (duration == null) return '—';
    const minutes = Math.round(duration);
    if (minutes < 60) return `${fmt(minutes)}分钟`;
    if (minutes < 1440) return `${fmt(minutes / 60)}小时`;
    return `${fmt(Math.round(minutes / 1440))}天`;
  }
  function distanceDriven(start: number | null, end: number | null): string {
    if (start == null || end == null || end < start) return '—';
    return `${fmt(Math.round(end - start))}km`;
  }
</script>

<section class="tm-panel">
  <h2>车辆软件版本</h2>
  {#if updates.length}
    <ul class="updates" role="list">
      {#each updates as update, index (update.id)}
        <li>
          <div class="update-heading">
            <strong>{update.version}</strong>
            <time datetime={new Date(update.time).toISOString()}>{date.format(update.time)}</time>
          </div>
          <div class="update-facts">
            <span>使用了{usageDuration(update.duration)}</span>
            <span>行驶了{distanceDriven(update.odometer, index === 0 ? currentOdometer : updates[index - 1].odometer)}</span>
            <span>充电{fmt(update.charges)}次</span>
          </div>
          <div class="update-health">更新开始时电池健康度 {update.batteryHealth == null ? '—' : `${fmt(update.batteryHealth)}%`}{#if update.fullRange != null}{' '}{fmt(update.fullRange)} km{/if}</div>
        </li>
      {/each}
    </ul>
  {:else}<div class="tm-empty">暂无软件更新记录</div>{/if}
</section>

<style>
  .updates {list-style:none;margin:0;padding:0}
  .updates li {padding:12px 0;border-bottom:1px solid var(--line)}
  .updates li:first-child {padding-top:0}
  .updates li:last-child {border-bottom:0;padding-bottom:0}
  .update-heading,.update-facts {display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 14px}
  .update-heading {justify-content:space-between}
  .update-heading strong {overflow-wrap:anywhere}
  .update-heading time,.update-health {font-size:12px;color:var(--muted)}
  .update-facts {margin-top:6px;font-size:14px}
  .update-health {margin-top:5px}
</style>
