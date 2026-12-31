import {test, expect, setSystemTime} from 'bun:test';
import {handleAction, readShare, type ServiceContext} from '../src/lib/server/service.ts';
import {sharedDayPage} from '../src/lib/server/shared-day.ts';
import type {QueryAction, QueryMap} from '../src/lib/server/data.ts';
import {digest} from '../src/lib/server/digest.ts';
import {DataError} from '../src/lib/server/errors.ts';
import type {Store} from '../src/lib/server/storage-types.ts';
import type {MonthShareSnapshot} from '../src/lib/types.ts';

function fixture() {
  const files = new Map<string, string>(), calls: QueryAction[] = [];
  const store: Store = {
    get: async <T>(key: string) => files.has(key) ? JSON.parse(files.get(key)!) as T : null,
    put: async (k,v) => { files.set(k, JSON.stringify(v)); },
    delete: async k => { files.delete(k); }
  };
  const positions = [{time:10, lat:1, lon:2, speed:3}];
  const results: Partial<QueryMap> = {
    positions:{positions}, statsDay:{positions,drives:[],charges:[],markers:[]}, statsMonthDays:{days:[]},
    drives:{drives:[],hasMore:false,page:1}, updates:{updates:[]}, updateDelta:{updates:[]},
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
test('statistics routes forward validated calendar parameters to the selected vehicle query', async () => {
  const calls: unknown[] = [];
  const ctx = {...fixture(), query:(async (action, params) => {
    calls.push({action, params});
    return {};
  }) as ServiceContext['query']};
  for (const action of ['statsMonths','statsMonth','statsMonthDays','statsMonthFootprint','statsDay'] as const) {
    await handleAction(action, {...base,to:100,timezone:'Asia/Shanghai'}, ctx);
    expect(calls.at(-1)).toEqual({action,params:{car:1,from:1,to:100,timezone:'Asia/Shanghai'}});
    await expect(handleAction(action, {...base,timezone:'invalid/timezone'}, ctx)).rejects.toMatchObject({status:400});
  }
});
test('statistics archive closed local months and refresh only the open month after rollover', async () => {
  const ctx = fixture();
  const input = {...base, from:undefined, timezone:'Asia/Shanghai'};
  const jan = Date.parse('2026-01-01T00:00:00+08:00');
  const mar = Date.parse('2026-03-01T00:00:00+08:00');
  const queries: {action:string; from?:number; to?:number}[] = [];
  let denied = false;
  const context = {...ctx, query:(async (action, {from,to}) => {
    queries.push({action,from,to});
    if (denied) throw new DataError(403,'revoked');
    if (action === 'statsArchive') {
      const period = from === 0 ? '2025-12' : '2026-01';
      return {months:[{period}],days:[{period:period+'-02'}]};
    }
    if (action === 'statsMonths') return {months:[{period:from === jan ? '2026-01' : '2026-03'}]};
    return {ok:true};
  }) as ServiceContext['query']};
  try {
    setSystemTime(jan + 1000);
    const first = await handleAction('statsMonths',input,context);
    expect(first.months.map(row=>row.period)).toEqual(['2026-01','2025-12']);
    const [path] = ctx.files.keys();
    expect(path).toMatch(/\/stats\.json$/);
    const saved = ctx.files.get(path);
    expect(saved).not.toContain('2026-01');
    expect(saved).not.toContain(input.key);
    queries.length = 0;
    expect(await handleAction('statsMonths',input,context)).toEqual(first);
    expect(queries).toEqual([{action:'statsMonths',from:jan,to:jan+1000}]);
    expect(ctx.files.get(path)).toBe(saved);

    setSystemTime(mar + 1000);
    denied = true;
    await expect(handleAction('statsMonths',input,context)).rejects.toMatchObject({status:403});
    expect(ctx.files.get(path)).toBe(saved);
    denied = false;
    queries.length = 0;
    expect((await handleAction('statsMonths',input,context)).months.map(row=>row.period))
      .toEqual(['2026-03','2026-01','2025-12']);
    expect(queries).toContainEqual({action:'statsArchive',from:jan,to:mar});
    const january = {...input,from:jan,to:Date.parse('2026-02-01T00:00:00+08:00')};
    queries.length = 0;
    expect((await handleAction('statsMonthDays',january,context)).days.map(row=>row.period)).toEqual(['2026-01-02']);
    expect(queries.map(q=>q.action)).toEqual(['statsArchiveAccess']);
    denied = true;
    await expect(handleAction('statsMonthDays',january,context)).rejects.toMatchObject({status:403});
    denied = false;
    for (const change of [{timezone:'UTC'}, {timezone:'UTC',key:'another'}, {car:2}]) {
      queries.length = 0;
      await handleAction('statsMonths',{...input,...change},context);
      expect(queries).toContainEqual({action:'statsArchive',from:0,to:change.timezone ? Date.UTC(2026,1,1) : mar});
    }
  } finally { setSystemTime(); }
});

test('an ended local month persists its footprint by vehicle and month and can be refreshed', async () => {
  const ctx = fixture();
  const input = {...base, timezone:'Asia/Shanghai',
    from:Date.parse('2025-11-01T00:00:00+08:00'),to:Date.parse('2025-12-01T00:00:00+08:00')};
  let time = input.from;
  let allowed = true;
  const context = {...ctx, query:(async action => {
    ctx.calls.push(action);
    if (action === 'statsArchive') return {months:[],days:[]};
    if (action === 'statsArchiveAccess') return {ok:true};
    if (action === 'statsFootprintAccess') {
      if (!allowed) throw new DataError(403,'revoked');
      return {ok:true};
    }
    if (action === 'statsFootprintTotals') return {distance:12,charges:3};
    return {cells:[{cell:'8828308281fffff',time:time++}],markers:[],totals:{distance:12,charges:3}};
  }) as ServiceContext['query']};

  const first = await handleAction('statsMonthFootprint',input,context);
  const second = await handleAction('statsMonthFootprint',input,context);
  expect(second).toEqual(first);
  expect(ctx.calls).toEqual(['statsMonthFootprint','statsFootprintAccess']);
  allowed = false;
  await expect(handleAction('statsMonthFootprint',input,context)).rejects.toMatchObject({status:403});
  allowed = true;
  const [key] = ctx.files.keys();
  expect(key).toMatch(/^cache\/[a-f0-9]{32}\/footprints\/2025\/11\.json$/);
  expect(ctx.files.get(key)).not.toContain(input.key);

  const saved = JSON.parse(ctx.files.get(key)!);
  const {totals, ...legacyValue} = saved.value;
  ctx.files.set(key,JSON.stringify({...saved,value:legacyValue}));
  ctx.calls.length = 0;
  expect(await handleAction('statsMonthFootprint',input,context)).toEqual(first);
  expect(ctx.calls).toEqual(['statsFootprintAccess','statsFootprintTotals']);
  expect(JSON.parse(ctx.files.get(key)!)).toEqual(saved);

  ctx.files.set(key,JSON.stringify({...saved,version:2}));
  const rebuilt = await handleAction('statsMonthFootprint',input,context);
  expect(rebuilt.cells[0].time).toBe(first.cells[0].time+1);

  const refreshed = await handleAction('statsMonthFootprint',{...input,refresh:true},context);
  expect(refreshed.cells[0].time).toBe(rebuilt.cells[0].time+1);
  expect(await handleAction('statsMonth',{...input},context)).toEqual({days:[],...refreshed});
  expect(await handleAction('statsMonthFootprint',{...input,key:'new-key'},context)).not.toEqual(refreshed);
  expect(await handleAction('statsMonthFootprint',{...input,car:2},context)).not.toEqual(refreshed);
  const utc = {...input, key:'new-key', timezone:'UTC', from:Date.UTC(2025,10,1),to:Date.UTC(2025,11,1)};
  await handleAction('statsMonthFootprint',utc,context);
  expect(ctx.calls.at(-1)).toBe('statsMonthFootprint');
  expect([...ctx.files.keys()].filter(key=>key.includes('/footprints/'))).toHaveLength(2);
});

test('unfinished months and partial intervals bypass the persistent footprint cache', async () => {
  const ctx = fixture();
  const context = {...ctx, query:(async action => {
    ctx.calls.push(action);
    return {cells:[],markers:[],totals:{distance:0,charges:0}};
  }) as ServiceContext['query']};
  const now = new Date();
  const current = {from:Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),1),to:Date.UTC(now.getUTCFullYear(),now.getUTCMonth()+1,1)};
  await handleAction('statsMonthFootprint',{...base,...current,timezone:'UTC'},context);
  await handleAction('statsMonthFootprint',{...base,from:Date.UTC(2025,0,2),to:Date.UTC(2025,1,1)},context);
  expect(ctx.calls).toEqual(['statsMonthFootprint','statsMonthFootprint']);
  expect(ctx.files.size).toBe(0);
});
test('drive, charge and local-day shares use matching public and storage paths', async () => {
  const ctx = fixture();
  const service = {...ctx, query: (async action => {
    if (action === 'drive') return {drive:{id:42},positions:[]};
    if (action === 'charge') return {charge:{id:23},points:[]};
    return action === 'statsMonthDays' ? {days:[]} : {positions:[],drives:[],charges:[],markers:[]};
  }) as ServiceContext['query']};
  const from = Date.parse('2026-11-01T00:00:00-04:00');
  const to = Date.parse('2026-11-02T00:00:00-05:00');
  const hash = '4de5476ea2615c7beb8dc48f22e4b14b';
  await handleAction('charges',base,ctx);
  expect(ctx.files.has('cache/' + hash + '/charge.json')).toBe(true);
  const cases = [
    [{kind:'drive',id:42}, '/d/42.json', {kind:'drive',drive:{id:42}}],
    [{kind:'charge',id:23}, '/c/23.json', {kind:'charge',charge:{id:23},points:[]}],
    [{kind:'day',from,to,timezone:'America/New_York'}, '/s/261101.json', {kind:'day',day:'2026-11-01',from,to}]
  ] as const;
  for (const [params,suffix,snapshot] of cases) {
    const path = '/s/' + hash + suffix;
    expect(await handleAction('share',{...base,...params},service)).toEqual({path});
    expect(ctx.files.has(path.slice(1))).toBe(true);
    expect(await readShare(path,ctx.store)).toMatchObject(snapshot);
    expect(await handleAction('share',{...base,...params,url:'https://another.example'},service))
      .toEqual({path:'/s/f981a8fb7eecafec888b3a6d6cb897c4' + suffix});
    await expect(handleAction('share',{...base,...params,key:'another'},service))
      .rejects.toMatchObject({status:409});
    await expect(handleAction('revoke',{...base,path,key:'another'},service)).rejects.toMatchObject({status:404});
    await handleAction('revoke',{...base,path},service);
    expect(await readShare(path,ctx.store)).toBeNull();
  }
});

test('day shares use the local date and reject partial days', async () => {
  const ctx = fixture();
  const from = Date.parse('2026-12-08T00:00:00+08:00');
  const to = Date.parse('2026-12-09T00:00:00+08:00');
  const day = {...base,kind:'day',from,to,timezone:'Asia/Shanghai'};
  await expect(handleAction('share',{...day,from:from+1},ctx)).rejects.toMatchObject({status:400});
  await expect(handleAction('share',{...day,to:to+86400000},ctx)).rejects.toMatchObject({status:400});
  expect(await handleAction('share',day,ctx)).toEqual({path:'/s/4de5476ea2615c7beb8dc48f22e4b14b/s/261208.json'});
});

test('month shares save only summary metrics, untimed hexagons and charge locations', async () => {
  const ctx = fixture();
  const from = Date.parse('2025-11-01T00:00:00-04:00');
  const to = Date.parse('2025-12-01T00:00:00-05:00');
  const input = {...base,kind:'month',from,to,timezone:'America/New_York'};
  const expectedParams = {car:base.car,from,to,timezone:input.timezone};
  const summary = {distance:90,duration:120,whPerKm:170,chargeEnergy:24,averageOutsideTemperature:12};
  const cell = '8828308281fffff';
  const marker = {id:42,time:from+1000,lat:37,lon:-122,label:'Private location'};
  const service = {...ctx, query:(async (action,params) => {
    ctx.calls.push(action);
    expect(params).toEqual(expectedParams);
    if (action === 'statsMonths') return {months:[{period:'2025-11',drives:4,charges:3,...summary}]};
    if (action === 'statsMonthFootprint') return {
      cells:[{cell,time:from+1000}],
      totals:{distance:90,charges:3},
      markers:[
        {...marker,kind:'start'},
        {...marker,kind:'charge',mode:'ac'},
        {...marker,kind:'end'},
        {...marker,kind:'charge',mode:'dc'},
        {...marker,kind:'charge',lat:38}
      ]
    };
    throw new Error('Unexpected fixture action: ' + action);
  }) as ServiceContext['query']};
  await expect(handleAction('share',{...input,from:from+1},service)).rejects.toMatchObject({status:400});
  await expect(handleAction('share',{...input,to:to+1},service)).rejects.toMatchObject({status:400});
  expect(ctx.calls).toEqual([]);
  const {path} = await handleAction('share',input,service);
  expect(path).toBe('/s/4de5476ea2615c7beb8dc48f22e4b14b/f/202511.json');
  const snapshot: MonthShareSnapshot = {kind:'month',month:'2025-11',summary,cells:[cell],charges:[
    {mode:'ac',lat:37,lon:-122}, {mode:'dc',lat:37,lon:-122}, {mode:'unknown',lat:38,lon:-122}
  ]};
  expect(await readShare(path,ctx.store)).toEqual(snapshot);
  expect(JSON.parse(ctx.files.get(path.slice(1))!).data).toEqual(snapshot);
  await expect(handleAction('share',{...input,key:'another'},service)).rejects.toMatchObject({status:409});
  await expect(handleAction('revoke',{...base,path,key:'another'},service)).rejects.toMatchObject({status:404});
  await handleAction('revoke',{...base,path},service);
  expect(await readShare(path,ctx.store)).toBeNull();
});

test('repeated record shares and day shares reuse existing record files', async () => {
  const ctx = fixture();
  const from = Date.UTC(2026,11,8), to = from + 86400000;
  const drive = {id:42,start:from,end:from+1000};
  const charge = {id:42,start:from+2000,end:from+3000};
  let offline = false;
  const service = {...ctx,query:(async action => {
    if (action === 'statsDay') return {positions:[],drives:[drive],charges:[charge],markers:[]};
    if (action === 'statsMonthDays') return {days:[]};
    if (offline) throw new Error('Existing record should not be queried');
    if (action === 'drive') return {drive,positions:[]};
    return {charge,points:[]};
  }) as ServiceContext['query']};
  const published = [];
  for (const kind of ['drive','charge']) {
    published.push(await handleAction('share',{...base,kind,id:42},service));
  }
  const saved = new Map(ctx.files);
  offline = true;
  for (const [index,kind] of ['drive','charge'].entries()) {
    expect(await handleAction('share',{...base,kind,id:42},service)).toEqual(published[index]);
  }
  expect(ctx.files).toEqual(saved);
  const {path} = await handleAction('share',{...base,kind:'day',from,to,timezone:'UTC'},service);
  expect(await readShare(path,ctx.store)).toMatchObject({records:{
    'drive-42':{kind:'drive',drive},'charge-42':{kind:'charge',charge}
  }});
  for (const [key,value] of saved) expect(ctx.files.get(key)).toBe(value);
});

test('a day share publishes its timeline, markers and complete drive and charge details together', async () => {
  const ctx = fixture();
  const from = Date.UTC(2026,11,8), to = from + 86400000;
  const drive = {id:42,start:from-1000,end:from+1000};
  const charge = {id:42,start:to-1000,end:to+1000};
  const marker = {kind:'end',id:42,time:drive.end,lat:31,lon:121,label:'行程终点'};
  const summary = {period:'2026-12-08',drives:0,charges:1};
  const driveDetail = {drive:{...drive,startOdometer:500},positions:[{time:drive.start,lat:31,lon:121,driveId:42}]};
  const chargeDetail = {charge:{...charge,lat:31,lon:121},points:[{chargeId:42,time:charge.end,power:20}]};
  let failCharge = true;
  const service = {...ctx, query:(async (action,params) => {
    if (action === 'statsDay') return {positions:[],drives:[drive],charges:[charge],markers:[marker]};
    if (action === 'statsMonthDays') return {days:[summary]};
    expect(params).toEqual({car:1,id:42});
    if (action === 'drive') return driveDetail;
    if (action === 'charge') {
      if (failCharge) throw new DataError(502,'读取充电详情失败');
      return chargeDetail;
    }
    throw new Error('Unexpected query: ' + action);
  }) as ServiceContext['query']};
  const input = {...base,kind:'day',from,to,timezone:'UTC'};
  await expect(handleAction('share',input,service)).rejects.toMatchObject({status:502});
  expect(ctx.files.size).toBe(0);

  failCharge = false;
  const {path} = await handleAction('share',input,service);
  const snapshot = await readShare(path,ctx.store);
  expect(snapshot).toMatchObject({
    kind:'day',drives:[drive],charges:[charge],markers:[marker],summary,
    records:{'drive-42':{kind:'drive',...driveDetail},'charge-42':{kind:'charge',...chargeDetail}}
  });
  expect(ctx.files.size).toBe(1);
  if (snapshot?.kind!=='day') throw new Error('Missing day share');
  expect(sharedDayPage(snapshot,null).record).toBeNull();
  expect(sharedDayPage(snapshot,'drive-42').record).toMatchObject({kind:'drive',...driveDetail});
  expect(sharedDayPage(snapshot,'charge-42').record).toMatchObject({kind:'charge',...chargeDetail});
  expect(sharedDayPage(snapshot,'charge-43').record).toBeNull();
  expect(sharedDayPage(snapshot,'drive-42').snapshot).not.toHaveProperty('records');

  failCharge = true;
  const original = ctx.files.get(path.slice(1));
  await expect(handleAction('share',input,service)).rejects.toMatchObject({status:502});
  expect(ctx.files.get(path.slice(1))).toBe(original);
});
test('update history uses one persistent file per instance and vehicle', async () => {
  const ctx = fixture();
  for (const change of [{},{},{key:'second'},{url:'https://another.example'}])
    await handleAction('updates',{...base,from:undefined,...change},ctx);
  expect(ctx.calls).toEqual(['updateDelta','updateDelta','updateDelta','updateDelta']);
  const files = [...ctx.files.keys()];
  expect(files).toHaveLength(2);
  expect(files.every(file=>file.endsWith('/updates.json'))).toBe(true);
  expect(files.join(' ')).not.toContain(base.key);
});

test('updates refresh the latest version and append newer records without reloading battery samples', async () => {
  const ctx = fixture();
  const update = (id: number, startMicros: number, duration: number, charges: number) => ({
    id, startMicros, time: Math.round(startMicros / 1000), version: `2026.${id}`, duration, charges, odometer: id * 1000, efficiency: 0.15
  });
  const older = update(1, 1_000_000, 20, 0);
  const latest = update(2, 2_000_100, 30, 1);
  const sample = {id:1, endMicros:500_000, time:0, energy:20, efficiency:0.15, ratedRange:200, soc:50, odometer:null};
  let delta = [latest, older];
  let batteryUnavailable = false;
  const queries: unknown[] = [];
  const service = {...ctx, query: (async (action, params) => {
    queries.push([action, params]);
    if (action === 'updateDelta') return {updates:delta};
    if (action === 'batteryDelta') {
      if (batteryUnavailable) throw Object.assign(new Error('timeout'),{status:504});
      return {battery:params.from == null ? [sample] : [], latest:[]};
    }
    throw new Error('Unexpected query: ' + action);
  }) as ServiceContext['query']};
  const params = {...base, from:undefined};
  const first = await handleAction('updates', params, service);
  expect(first.updates.map(update=>update.id)).toEqual([2, 1]);
  expect(first.updates[0]).toMatchObject({duration:30, charges:1, batteryHealth:100, fullRange:400});
  expect(first.updates[0]).not.toHaveProperty('startMicros');
  expect(first.updates[0]).not.toHaveProperty('efficiency');
  const filename = [...ctx.files.keys()].find(file=>file.endsWith('/updates.json'))!;
  const cache = JSON.parse(ctx.files.get(filename)!);
  expect(cache).not.toHaveProperty('expires');
  cache.savedAt = 1;
  ctx.files.set(filename, JSON.stringify(cache));

  const active = {...latest,duration:35,charges:2};
  delta = [active];
  const second = await handleAction('updates', params, service);
  expect(second.updates[0]).toMatchObject({duration:35, charges:2, batteryHealth:100});
  expect(second.updates[1]).toEqual(first.updates[1]);

  const next = update(3, 2_000_400, 1, 0);
  delta = [next, {...active,duration:36}];
  const third = await handleAction('updates', params, service);
  expect(third.updates.map(update=>update.id)).toEqual([3, 2, 1]);
  expect(third.updates[0]).toMatchObject({duration:1, batteryHealth:100});
  expect(third.updates[1]).toMatchObject({duration:36, charges:2, batteryHealth:100});
  expect(JSON.parse(ctx.files.get(filename)!).cursor).toEqual({startMicros:2_000_400,id:3});
  expect(queries).toEqual([
    ['updateDelta',{car:1}], ['batteryDelta',{car:1,from:undefined,id:undefined}],
    ['updateDelta',{car:1,from:2_000_100,id:2}], ['updateDelta',{car:1,from:2_000_100,id:2}],
    ['batteryDelta',{car:1,from:500_000,id:1}]
  ]);
  const before = ctx.files.get(filename);
  delta = [update(4, 2_500_000, 1, 0), next];
  batteryUnavailable = true;
  expect(await handleAction('updates', params, service)).toMatchObject({...third,_cache:{stale:true}});
  expect(ctx.files.get(filename)).toBe(before);
  batteryUnavailable = false;
  expect((await handleAction('updates', params, service)).updates.map(update=>update.id)).toEqual([4,3,2,1]);
  expect(queries.at(-2)).toEqual(['updateDelta',{car:1,from:2_000_400,id:3}]);
});

test('existing updates backfill full range without reloading old version rows', async () => {
  const ctx = fixture();
  const url = base.url.slice(0,-1);
  const dir = new Bun.CryptoHasher('md5').update(url + base.car).digest('hex');
  const filename = `cache/${dir}/updates.json`;
  const older = {id:1, time:1000, version:'2026.1', duration:20, charges:0, odometer:100, batteryHealth:98};
  const latest = {...older,id:2,time:2000,version:'2026.2',batteryHealth:97};
  const cursor = {startMicros:2_000_100,id:2};
  ctx.files.set(filename, JSON.stringify({credential:await digest([url,base.car,base.key]),
    cursor, value:{updates:[latest,older]}, savedAt:1}));
  const queries: unknown[] = [];
  const first = {id:1,endMicros:500_000,time:0,energy:20,efficiency:0.15,ratedRange:200,soc:50,odometer:100};
  const service = {...ctx, query: (async (action, params) => {
    queries.push([action, params]);
    if (action === 'updateDelta') return {updates:[{...latest, startMicros:cursor.startMicros,efficiency:0.15}]};
    return {battery:[first,{...first,id:2,endMicros:1500000,ratedRange:190}],latest:[]};
  }) as ServiceContext['query']};
  for (let i=0; i<2; i++) {
    expect((await handleAction('updates',{...base,from:undefined},service)).updates).toEqual([
      {...latest,fullRange:380}, {...older,fullRange:400}
    ]);
  }
  expect(queries).toEqual([
    ['updateDelta',{car:1,from:cursor.startMicros,id:2}], ['batteryDelta',{car:1,from:undefined,id:undefined}],
    ['updateDelta',{car:1,from:cursor.startMicros,id:2}]
  ]);
});

test('bounded update queries leave the full history cache untouched', async () => {
  const ctx = fixture();
  await handleAction('updates', {...base, to:100}, ctx);
  expect(ctx.calls).toEqual(['updates']);
  expect(ctx.files.size).toBe(0);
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
  let delta = [{id:1, start:100, end:200, endMicros:200100, address:'车库'}];
  const service = {...ctx, query: (async (action, params) => {
    ctx.calls.push(action);
    queries.push(params);
    return {chargeDelta:delta};
  }) as ServiceContext['query']};
  expect((await handleAction('charges', {...base, from:500, to:1000, page:2}, service)).charges.map(row=>row.id)).toEqual([1]);
  const dir = new Bun.CryptoHasher('md5').update('https://example.org/grafana1').digest('hex');
  const key = `cache/${dir}/charge.json`;
  expect([...ctx.files.keys()]).toEqual([key]);

  delta = [{id:2, start:50, end:200, endMicros:200900, address:'停车场'}];
  const result = await handleAction('charges', base, service);
  expect(result.charges.map(row=>row.id)).toEqual([1, 2]);
  expect(result.charges[0]).not.toHaveProperty('endMicros');
  delta = [];
  expect(await handleAction('charges', base, service)).toEqual(result);
  expect(ctx.calls).toEqual(['chargeDelta', 'chargeDelta', 'chargeDelta']);
  expect(queries).toEqual([{car:1}, {car:1, from:200100, id:1}, {car:1, from:200900, id:2}]);
});

test('charging history backfills locations in an older cache before resuming incremental sync', async () => {
  const ctx = fixture();
  const dir = new Bun.CryptoHasher('md5').update('https://example.org/grafana1').digest('hex');
  const key = `cache/${dir}/charge.json`;
  const credential = await digest(['https://example.org/grafana', 1, base.key]);
  const charge = {id:1, start:100, end:200, energy:12, meterEnergy:null, duration:30,
    cost:null, startSoc:null, endSoc:null, address:null, mode:'ac'} as const;
  await ctx.store.put(key, {credential, cursor:{endMicros:200100, id:1}, value:{charges:[charge]}, savedAt:10});
  const queries: unknown[] = [];
  const service = {...ctx, query:(async (_action, params) => {
    queries.push(params);
    if (params.from) return {chargeDelta:[]};
    return {chargeDelta:[{...charge, endMicros:200100, lat:31.2, lon:121.5}]};
  }) as ServiceContext['query']};

  const expected = {charges:[{...charge, lat:31.2, lon:121.5}]};
  expect(await handleAction('charges', base, service)).toEqual(expected);
  expect(await handleAction('charges', base, service)).toEqual(expected);
  expect(queries).toEqual([{car:1}, {car:1, from:200100, id:1, missingAddressIds:[1]}]);
});

test('charge history retries only missing addresses until repaired, even with no newer charges', async () => {
  const ctx = fixture();
  const queries: unknown[] = [];
  const charge = (id:number, address:string | null) => ({
    id, address, start:id * 100, end:id * 100 + 50, endMicros:id * 100000 + 50123, lat:31.2, lon:121.5, energy:12
  });
  let chargeDelta = [charge(3,'车库'), charge(2,'  '), charge(1,null)];
  let chargeAddresses: {id:number; address:string | null}[] = [];
  const service = {...ctx, query:(async (_action, params) => {
    queries.push(params);
    return {chargeDelta, chargeAddresses};
  }) as ServiceContext['query']};
  const first = await handleAction('charges', base, service);
  const [key] = ctx.files.keys();
  const saved = ctx.files.get(key);
  chargeDelta = [];
  chargeAddresses = [{id:1,address:null},{id:2,address:'  '}];
  expect(await handleAction('charges', base, service)).toEqual(first);
  expect(ctx.files.get(key)).toBe(saved);

  chargeAddresses = [{id:1,address:'公司'}];
  const repaired = await handleAction('charges', base, service);
  expect(repaired.charges[2]).toEqual({...first.charges[2], address:'公司'});
  expect(repaired.charges.slice(0,2)).toEqual(first.charges.slice(0,2));

  chargeDelta = [charge(4,'')];
  chargeAddresses = [{id:2,address:'商场'}];
  const next = await handleAction('charges', base, service);
  expect(next.charges.map(row=>[row.id,row.address])).toEqual([[4,''],[3,'车库'],[2,'商场'],[1,'公司']]);
  chargeDelta = [];
  chargeAddresses = [{id:4,address:'充电站'}];
  const complete = await handleAction('charges', base, service);
  chargeAddresses = [];
  expect(await handleAction('charges', base, service)).toEqual(complete);
  expect(complete.charges.map(row=>row.address)).toEqual(['充电站','车库','商场','公司']);
  const cursor = {car:1, from:350123, id:3};
  expect(queries).toEqual([
    {car:1}, {...cursor,missingAddressIds:[2,1]}, {...cursor,missingAddressIds:[2,1]}, {...cursor,missingAddressIds:[2]},
    {car:1,from:450123,id:4,missingAddressIds:[4]}, {car:1,from:450123,id:4}
  ]);
});

test('invalid dates and arbitrary actions are rejected before querying',async()=>{
 const ctx=fixture();
 for(const [action,params] of [['share',{kind:'range',to:0}],['sql',{}]] as const) {
   await expect(handleAction(action,{...base,...params},ctx)).rejects.toThrow();
 }
 expect(ctx.calls.length).toBe(0);
});

test('persistent updates survive a timeout and remain isolated by credential',async()=>{
 const ctx=fixture(), params={...base,from:undefined};
 await handleAction('updates',params,ctx);
 const [key, json]=[...ctx.files.entries()][0];
 const entry = JSON.parse(json) as { savedAt:number };
 ctx.query=async()=>{throw Object.assign(new Error('timeout'),{status:504})};
 expect((await handleAction('updates',params,ctx))._cache).toEqual({stale:true,savedAt:entry.savedAt});
 expect(ctx.files.get(key)).toBe(json);
 await expect(handleAction('updates',{...params,key:'another'},ctx)).rejects.toThrow('timeout');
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

test('range footprints reuse monthly cache and share merged visits and charge times for the selected scope', async () => {
  const ctx = fixture();
  const january = Date.UTC(2025,0), february = Date.UTC(2025,1), march = Date.UTC(2025,2);
  const input = {...base,from:january,to:february,timezone:'UTC'};
  const cell = '8828308281fffff';
  const service = {...ctx, query:(async (action,params) => {
    ctx.calls.push(action);
    if (action === 'footprintStart') return {time:january,endTime:march-1};
    if (action === 'vehicles') return {vehicles:[{id:1},{id:2}]};
    if (action === 'statsFootprintAccess') return {ok:true};
    if (action !== 'statsMonthFootprint') throw Error(action);
    const time = params.from! + params.car!*1000;
    const marker = {time,lat:37,lon:-122,id:42,label:'private location'};
    const totals = {distance:params.car! * (params.from === january ? 10 : 25),charges:params.car! * 2};
    return {cells:[{cell,firstTime:time-100,time}],totals,markers:[
      {...marker,kind:'start'},{...marker,kind:'charge',mode:'dc'}
    ]};
  }) as ServiceContext['query']};
  const part = await handleAction('footprintPart',input,service);
  expect(part).toMatchObject({status:'saved',totals:{distance:10,charges:2}});
  expect(await handleAction('footprintPart',input,service)).toEqual({...part,status:'cached'});
  const single = await handleAction('share',{...input,kind:'footprint',to:march},service);
  expect(single.path).toBe('/s/4de5476ea2615c7beb8dc48f22e4b14b/f/202501-202502');
  expect(await readShare(single.path,ctx.store)).toMatchObject({totals:{distance:35,charges:4}});
  const all = await handleAction('share',{...input,kind:'footprint',all:true,to:march},service);
  const hash = new Bun.CryptoHasher('md5').update('https://example.org/grafana' + base.key).digest('hex');
  expect(all.path).toBe('/s/'+hash+'/f/202501-202502');
  const share = await readShare(all.path,ctx.store);
  if (share?.kind !== 'footprint') throw Error('Missing footprint');
  expect(share.totals).toEqual({distance:105,charges:12});
  expect(share.cells).toEqual([{cell,firstTime:january+900,time:february+2000}]);
  expect(share.charges).toEqual([january+1000,january+2000,february+1000,february+2000]
    .map(time=>({lat:37,lon:-122,mode:'dc',time} as const)));
  expect(ctx.calls.filter(action=>action==='statsMonthFootprint')).toHaveLength(4);
  await expect(handleAction('share',{...input,kind:'footprint',from:january+1},service)).rejects.toMatchObject({status:400});
  await handleAction('revoke',{...base,path:all.path},service);
  expect(await readShare(all.path,ctx.store)).toBeNull();
  expect(await readShare(single.path,ctx.store)).toBeTruthy();
});

test('all-vehicle footprint shares skip months outside each vehicle data range and vehicles with no data', async () => {
  const ctx = fixture();
  const january = Date.UTC(2025,0), february = Date.UTC(2025,1), march = Date.UTC(2025,2), april = Date.UTC(2025,3);
  const requests: {car:number|undefined;from:number|undefined;to:number|undefined}[] = [];
  const service = {...ctx, query:(async (action,params) => {
    if (action === 'vehicles') return {vehicles:[{id:1},{id:2},{id:3}]};
    if (action === 'footprintStart') {
      if (params.car === 1) return {time:january+1000,endTime:february-1};
      if (params.car === 2) return {time:march,endTime:march+1000};
      return {time:null,endTime:null};
    }
    if (action !== 'statsMonthFootprint') throw Error(action);
    requests.push({car:params.car,from:params.from,to:params.to});
    return {cells:[],markers:[],totals:{distance:0,charges:0}};
  }) as ServiceContext['query']};
  await handleAction('share',{...base,kind:'footprint',all:true,from:january,to:april,timezone:'UTC'},service);
  expect(requests).toEqual([{car:1,from:january,to:february},{car:2,from:march,to:april}]);
  expect([...ctx.files.keys()].filter(path=>path.includes('/footprints/'))).toHaveLength(2);
});
