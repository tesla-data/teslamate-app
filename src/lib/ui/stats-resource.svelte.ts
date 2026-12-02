import {untrack} from 'svelte';
import {messageOf} from './format.ts';

// Each level stays loaded while the user explores its children. A new period
// or vehicle cancels its old request, including requests for record details.
export function statsResource<T>(
  key:()=>string|null,
  revision:()=>number,
  fetchData:(key:string,signal:AbortSignal,refresh:boolean)=>Promise<T>,
  cacheMonths=false
) {
  let data=$state.raw<T|null>(null);
  let error=$state('');
  let pending=$state(false);
  const cached=new Map<string,{value:T; expires:number}>();
  let lastRevision:number|undefined;
  $effect(()=>{
    const period=key();
    const currentRevision=revision();
    const refresh=lastRevision!==undefined && lastRevision!==currentRevision;
    if(refresh) cached.clear();
    lastRevision=currentRevision;
    const saved=period ? cached.get(period) : undefined;
    const value=saved && saved.expires>Date.now() ? saved.value : null;
    data=value;
    error='';
    pending=period!==null && value===null;
    if(period===null || value!==null) return;
    const abort=new AbortController();
    untrack(()=>fetchData(period,abort.signal,refresh))
      .then(result=>{
        if(abort.signal.aborted) return;
        if(cacheMonths) {
          cached.delete(period);
          cached.set(period,{value:result,expires:Date.now()+5*60*1000});
          if(cached.size>4) cached.delete(cached.keys().next().value!);
        }
        data=result;
      })
      .catch(reason=>{if(!abort.signal.aborted) error=messageOf(reason)})
      .finally(()=>{if(!abort.signal.aborted) pending=false});
    return ()=>abort.abort();
  });
  return {get data(){return data},get error(){return error},get pending(){return pending}};
}
