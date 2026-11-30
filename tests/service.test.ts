import {test, expect} from 'bun:test';
import {handleAction, readShare, type ServiceContext} from '../src/lib/server/service.ts';
import type {QueryAction, QueryMap} from '../src/lib/server/data.ts';
import {digest} from '../src/lib/server/digest.ts';
import type {Store} from '../src/lib/server/storage-types.ts';

function fixture() {
  const files = new Map<string, string>(), calls: QueryAction[] = [];
  const store: Store = {
    get: async <T>(key: string) => files.has(key) ? JSON.parse(files.get(key)!) as T : null,
    put: async (k,v) => { files.set(k, JSON.stringify(v)); },
    delete: async k => { files.delete(k); }
  };
  const positions = [{time:10, lat:1, lon:2, speed:3}];
  const results: Partial<QueryMap> = {
    positions:{positions}, trip:{positions, drives:[], charges:[],chargePoints:[]},
    drives:{drives:[],hasMore:false,page:1}, updates:{updates:[]},
    chargeList:{charges:[],hasMore:false,page:1}, chargeStats:{totals:{ac:10,dc:5,unknown:0,total:15}}
  };
  const query: ServiceContext['query'] = async <A extends QueryAction>(action:A) => {
    calls.push(action);
    const result = results[action];
    if (!result) throw new Error('Unexpected fixture action: '+ action);
    return result;
  };
  return {files, calls, store, query};
}
const base = {url:'https://example.org/grafana/', key:'test-key', car:1, from:1};
test('exactly 48h includes detail; longer shares persist only public map points', async () => {
  const ctx = fixture();
  for (const extra of [0, 1]) {
    const res = await handleAction('share', {...base, kind:'range', to:1+172800000+extra}, ctx);
    const data = await readShare(res.path.split('/').pop()!, ctx.store);
    if (!data) throw new Error('Missing share');
    expect(ctx.calls.at(-1)).toBe(extra ? 'positions' : 'trip');
    expect(data.kind).toBe(extra ? 'map' : 'range');
    if (extra) {
      expect(data.positions).toEqual([{time:10,lat:1,lon:2}]);
      expect('drives' in data).toBe(false);
    }
    expect(JSON.stringify(data)).not.toContain(base.key);
  }
});
test('identical requests share cache only within an instance and credential', async () => {
  const ctx = fixture();
  for (const change of [{},{},{key:'second'},{url:'https://another.example'}])
    await handleAction('updates',{...base,to:100,...change},ctx);
  expect(ctx.calls.length).toBe(3);
  expect([...ctx.files.keys()].join(' ')).not.toContain(base.key);
});
test('live queries bypass existing cache and charging pages share only their statistics', async () => {
  const ctx = fixture();
  const oldKey = 'cache/v1/' + await digest([base.url.slice(0,-1), base.key, 'drives', {car:1, from:1, to:100}]);
  ctx.files.set(oldKey, JSON.stringify({value:{drives:[],hasMore:false,page:99},expires:Date.now()+60000}));
  for (let page=1; page<=2; page++) {
    expect((await handleAction('drives', {...base,to:100}, ctx)).page).toBe(1);
    expect((await handleAction('charges', {...base,to:100,page}, ctx)).totals.total).toBe(15);
  }
  await handleAction('charges', {...base,to:200}, ctx);
  expect(ctx.calls.filter(a=>a==='drives')).toHaveLength(2);
  expect(ctx.calls.filter(a=>a==='chargeList')).toHaveLength(3);
  expect(ctx.calls.filter(a=>a==='chargeStats')).toHaveLength(2);
  expect(ctx.files.size).toBe(3);
});
test('invalid dates and arbitrary actions are rejected before querying',async()=>{
 const ctx=fixture();
 for(const [action,params] of [['share',{kind:'range',to:0}],['sql',{}]] as const) {
   await expect(handleAction(action,{...base,...params},ctx)).rejects.toThrow();
 }
 expect(ctx.calls.length).toBe(0);
});

test('expired data survives a timeout but is withheld on access denial',async()=>{
 const ctx=fixture(), params={...base,to:100};
 await handleAction('updates',params,ctx);
 const [key, json]=[...ctx.files.entries()][0];
 const entry = JSON.parse(json) as { expires:number; savedAt:number };
 entry.expires=0;
 ctx.files.set(key,JSON.stringify(entry));
 ctx.query=async()=>{throw Object.assign(new Error('timeout'),{status:504})};
 expect((await handleAction('updates',params,ctx))._cache).toEqual({stale:true,savedAt:entry.savedAt});
 ctx.query=async()=>{throw Object.assign(new Error('denied'),{status:403})};
 await expect(handleAction('updates',params,ctx)).rejects.toThrow('denied');
});
