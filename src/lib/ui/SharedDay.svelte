<script lang="ts">
  import {goto} from '$app/navigation';
  import type {DataMap,PeriodStat,SharedRecord} from '../types.ts';
  import type {ActivitySelection} from './activity-timeline.ts';
  import type {StatsMode} from './stats-route.ts';
  import ChargeDetail from './ChargeDetail.svelte';
  import Icon from './Icon.svelte';
  import StatsDay from './StatsDay.svelte';
  import TripView from './TripView.svelte';

  let {snapshot,record}:{
    snapshot:DataMap['statsDay'] & {day:string;summary?:PeriodStat};
    record:SharedRecord | null;
  } = $props();
  let mode = $state<StatsMode>('list');
  let selected = $state<ActivitySelection | null>(null);
  let navigating = $state(false);
  let parent: string | undefined;
  const focus = $derived(record?.kind==='drive' ? {kind:'drive' as const,id:record.drive.id} :
    record?.kind==='charge' ? {kind:'charge' as const,id:record.charge.id} : selected);

  async function openDetail(selection: ActivitySelection) {
    if (navigating) return;
    const url = new URL(location.href);
    selected = selection;
    if (record) {
      if (url.searchParams.get('record') === selection.kind + '-' + selection.id) return;
    } else {
      parent = url.href;
    }
    url.searchParams.set('record',selection.kind+'-'+selection.id);
    navigating = true;
    try { await goto(url,{replaceState:!!record}); }
    finally { navigating = false; }
  }
  function back() {
    const url = new URL(location.href);
    url.searchParams.delete('record');
    if (parent===url.href) history.back();
    else void goto(url,{replaceState:true});
  }
</script>

<StatsDay day={snapshot.day} summary={snapshot.summary} positions={snapshot.positions}
  drives={snapshot.drives} charges={snapshot.charges} markers={snapshot.markers} hideShortDrives={false}
  {mode} {focus} showDetail={!!record} onMode={next=>mode=next} onFocus={next=>selected=next} onDetail={openDetail}>
  {#if record}
    <div class="tm-stack">
      <div class="tm-actions">
        <button class="tm-btn" type="button" onclick={back}><Icon name="back" size={16}/>返回当日记录</button>
      </div>
      {#key record.kind==='drive' ? 'drive-'+record.drive.id : 'charge-'+record.charge.id}
        {#if record.kind==='drive'}<TripView data={record}/>
        {:else}<ChargeDetail detail={record}/>{/if}
      {/key}
    </div>
  {/if}
</StatsDay>
