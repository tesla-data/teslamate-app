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
    chargeDelta:{chargeDelta:[]}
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
test('driving queries bypass the previous cache', async () => {
  const ctx = fixture();
  const oldKey = 'cache/v1/' + await digest([base.url.slice(0,-1), base.key, 'drives', {car:1, from:1, to:100}]);
  ctx.files.set(oldKey, JSON.stringify({value:{drives:[],hasMore:false,page:99},expires:Date.now()+60000}));
  expect((await handleAction('drives', {...base,to:100}, ctx)).page).toBe(1);
  expect(ctx.calls).toEqual(['drives']);
});

test('charge history returns all cached and new records independent of page and time range', async () => {
  const ctx = fixture();
  const queries: unknown[] = [];
  let delta = [{id:1, start:100, end:200, endMicros:200100}];
  const service = {...ctx, query: (async (action, params) => {
    ctx.calls.push(action);
    queries.push(params);
    return {chargeDelta:delta};
  }) as ServiceContext['query']};
  expect((await handleAction('charges', {...base, from:500, to:1000, page:2}, service)).charges.map(row=>row.id)).toEqual([1]);
  const dir = new Bun.CryptoHasher('md5').update('https://example.org/grafana1').digest('hex');
  const key = `cache/${dir}/charge.json`;
  expect([...ctx.files.keys()]).toEqual([key]);

  delta = [{id:2, start:50, end:200, endMicros:200900}];
  const result = await handleAction('charges', base, service);
  expect(result.charges.map(row=>row.id)).toEqual([1, 2]);
  expect(result.charges[0]).not.toHaveProperty('endMicros');
  delta = [];
  expect(await handleAction('charges', base, service)).toEqual(result);
  expect(ctx.calls).toEqual(['chargeDelta', 'chargeDelta', 'chargeDelta']);
  expect(queries).toEqual([{car:1}, {car:1, from:200100, id:1}, {car:1, from:200900, id:2}]);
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

test('battery persists session inputs and refreshes from the last completed charge', async () => {
  const ctx = fixture();
  const first = {id:1, endMicros:1000000, time:0, energy:20, efficiency:0.15, ratedRange:200, soc:50, odometer:100};
  const second = {...first, id:2, endMicros:2000000, ratedRange:300, soc:60, odometer:null};
  const requests: string[] = [];
  let status = 200;
  let rows: Record<string, unknown>[] = [first];
  const fetch: NonNullable<ServiceContext['fetch']> = async (url, init) => {
    if (url.endsWith('/api/datasources')) return Response.json([{name:'TeslaMate', type:'postgres', uid:'db'}]);
    if (status !== 200) return new Response(null, {status});
    const {queries} = JSON.parse(String(init.body)) as {queries:{refId:string; rawSql:string}[]};
    requests.push(queries[0].rawSql);
    const table = (records: Record<string, unknown>[]) => {
      const fields = Object.keys(records[0] ?? {});
      return {frames:[{schema:{fields:fields.map(name=>({name}))},
        data:{values:fields.map(field=>records.map(record=>record[field]))}}]};
    };
    return Response.json({results:{battery:table(rows), latest:table([{efficiency:0.16, soc:50, range:210}])}});
  };
  const {queryData} = await import('../src/lib/server/data.ts');
  const service = {...ctx, query:queryData, fetch};
  expect((await handleAction('battery', base, service)).current).toBe(60);
  const dir = new Bun.CryptoHasher('md5').update('https://example.org/grafana1').digest('hex');
  expect([...ctx.files.keys()]).toEqual([`cache/${dir}/battery.json`]);

  rows = [second];
  const result = await handleAction('battery', base, service);
  expect(requests[1]).toContain("(end_date, id) > (timestamp 'epoch' + interval '1000000 microseconds', 1)");
  expect(result).toMatchObject({current:67.5, reference:75, samples:2, lastSample:2000, range:420,
    trend:[{time:0, capacity:67.5, odometer:100}]});

  rows = [];
  expect(await handleAction('battery', base, service)).toEqual(result);

  rows = [3, 4, 5].map(id => ({...second, id, endMicros:id * 1000000, efficiency:0.18}));
  expect(await handleAction('battery', base, service)).toMatchObject({current:86.4, reference:90, samples:5,
    trend:[{time:0, capacity:86.4, odometer:100}]});

  status = 504;
  const saved = [...ctx.files.values()][0];
  expect((await handleAction('battery', base, service))._cache?.stale).toBe(true);
  expect([...ctx.files.values()][0]).toBe(saved);
  await expect(handleAction('battery', {...base, key:'other'}, service)).rejects.toThrow('超时');

  status = 403;
  await expect(handleAction('battery', base, service)).rejects.toThrow('权限不足');
});
