<script lang="ts">
  import {onMount} from 'svelte';
  import type {Vehicle} from '$lib/types.ts';
  import Icon from './Icon.svelte';

  export let vehicles: Vehicle[];
  export let car: number | null;
  export let onSelect: (id: number) => void;

  let dialog: HTMLDialogElement;
  let pressedBackdrop = false;
  const nameOf = (vehicle: Vehicle) => vehicle.name || '车辆 ' + vehicle.id;
  $: current = vehicles.find(vehicle => vehicle.id === car);
  $: currentName = current ? nameOf(current) : '暂无车辆';

  onMount(() => {
    const mobile = window.matchMedia('(max-width: 760px)');
    const closeOnDesktop = () => {if (!mobile.matches) dialog.close()};
    mobile.addEventListener('change', closeOnDesktop);
    return () => mobile.removeEventListener('change', closeOnDesktop);
  });

  function openPicker() {
    dialog.showModal();
    dialog.querySelector('[aria-current="true"]')?.scrollIntoView({block:'nearest'});
  }

  function selectVehicle(id: number) {
    dialog.close();
    onSelect(id);
  }
</script>

<div class="tm-tools vehicle-desktop">
  <Icon name="car"/>
  <select aria-label="当前车辆" value={car} on:change={event=>onSelect(Number(event.currentTarget.value))}>
    {#each vehicles as vehicle (vehicle.id)}<option value={vehicle.id}>{nameOf(vehicle)}</option>{/each}
  </select>
</div>

<button class="vehicle-trigger" type="button" aria-label={'当前车辆：'+currentName} aria-haspopup="dialog" aria-controls="vehicle-picker" disabled={!vehicles.length} on:click={openPicker}>
  <Icon name="car" size={18}/>
  <span class="vehicle-name">{currentName}</span>
  <Icon name="chevronDown" size={16}/>
</button>

<dialog id="vehicle-picker" aria-labelledby="vehicle-picker-title" bind:this={dialog}
  on:pointerdown={event=>pressedBackdrop=event.target===dialog}
  on:pointerup={event=>{if (pressedBackdrop && event.target===dialog) dialog.close(); pressedBackdrop=false}}>
  <div class="vehicle-sheet">
    <div class="vehicle-sheet-heading">
      <h2 id="vehicle-picker-title">选择车辆</h2>
      <button type="button" class="tm-icon-button vehicle-close" aria-label="关闭车辆选择" on:click={()=>dialog.close()}><Icon name="close" size={19}/></button>
    </div>
    <ul class="vehicle-options">
      {#each vehicles as vehicle (vehicle.id)}
        <li><button type="button" aria-current={vehicle.id===car?'true':undefined} on:click={()=>selectVehicle(vehicle.id)}>
          <Icon name="car"/>
          <span>{nameOf(vehicle)}</span>
          {#if vehicle.id===car}<Icon name="check" size={19}/>{/if}
        </button></li>
      {/each}
    </ul>
  </div>
</dialog>

<style>
  select {width:auto;max-width:min(40vw,230px);background:transparent;border:0;font-weight:600;padding:6px 2px;font-size:14px}
  .vehicle-trigger {display:none}
  dialog {position:fixed;inset:auto 0 0;width:100%;max-width:none;max-height:min(80dvh,40rem);margin:0;padding:0;overflow:hidden;color:var(--ink);background:var(--surface);border:1px solid var(--line);border-bottom:0;border-radius:20px 20px 0 0;box-shadow:0 -12px 44px #0003}
  dialog::backdrop {background:#0006}
  .vehicle-sheet {display:flex;flex-direction:column;max-height:inherit;padding:14px 14px max(16px,env(safe-area-inset-bottom))}
  .vehicle-sheet-heading {display:flex;align-items:center;justify-content:space-between;gap:12px;margin:0 2px 8px}
  .vehicle-sheet-heading h2 {margin:0;font-size:18px}
  .vehicle-close {width:44px;height:44px}
  .vehicle-options {display:grid;gap:6px;min-height:0;overflow-y:auto;overscroll-behavior:contain;list-style:none;padding:4px;margin:0}
  .vehicle-options button {display:grid;grid-template-columns:20px minmax(0,1fr) 20px;align-items:center;gap:12px;width:100%;min-height:52px;padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:var(--surface);text-align:left;overflow-wrap:anywhere}
  .vehicle-options button[aria-current=true] {border-color:transparent;background:var(--tint);color:var(--accent);font-weight:650}
  @media(max-width:760px) {
    .vehicle-desktop {display:none}
    .vehicle-trigger {display:grid;grid-template-columns:18px minmax(0,1fr) 16px;align-items:center;gap:7px;min-width:0;min-height:44px;padding:0 11px;border:1px solid var(--line);border-radius:12px;background:var(--surface-alt);font-size:14px;font-weight:650;text-align:left}
    .vehicle-name {overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  }
</style>
