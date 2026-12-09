import {test,expect} from 'bun:test';
import {createHash} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {POST} from '../src/routes/api/[action]/+server.ts';
import {readShare} from '../src/lib/server/service.ts';
import {getStore} from '../src/lib/server/storage/bun.ts';

test('the API distinguishes a frontend origin mismatch from Grafana authorization',async()=>{
  const url=new URL('http://localhost:3000/api/vehicles');
  const request=new Request(url,{method:'POST',headers:{origin:'https://app.example','content-type':'application/json'},body:'{}'});
  const res=await POST({url,params:{action:'vehicles'},request});
  expect(res.status).toBe(403);
  expect((await res.json()).error).toContain('ORIGIN');
});

test('Grafana HTTP → API → filesystem → public snapshot and owner revocation',async()=>{
  let calls=0;
  const grafana=Bun.serve({hostname:'127.0.0.1',port:0,async fetch(req){
    if(req.headers.get('authorization')!=='Bearer sample')return new Response(null,{status:401});
    if(new URL(req.url).pathname==='/api/datasources')return Response.json([{uid:'TeslaMate',name:'TeslaMate',type:'postgres'}]);
    const {queries}=await req.json() as {queries:{refId:string}[]};
    calls++;
    return Response.json({results:Object.fromEntries(queries.map(q=>[q.refId,{tables:[{
      ...(q.refId==='drive' ? {columns:[{text:'id'},{text:'start'},{text:'end'}],rows:[[42,20,40]]}
        : {columns:[{text:'lat'},{text:'lon'},{text:'time'},{text:'driveId'}],rows:[[30,115,30,42]]})
    }]}]))});
  }});
  const dir=await mkdtemp(join(tmpdir(),'tm-api-'));
  const saved=Object.fromEntries(['DATA_DIR','STORAGE_DRIVER'].map(k=>[k,process.env[k]]));
  const source=grafana.url.origin;
  Object.assign(process.env,{DATA_DIR:dir,STORAGE_DRIVER:'file'});
  const send=async(action:string,params:Record<string,unknown>)=>{
    const url=new URL('https://frontend.example/api/'+action);
    const request=new Request(url,{method:'POST',headers:{'content-type':'application/json',origin:url.origin},body:JSON.stringify({url:source,key:'sample',car:1,...params})});
    return POST({params:{action},request,url});
  };
  try{
    const res=await send('share',{kind:'drive',id:42});
    expect(res.status).toBe(200);
    const { path } = await res.json() as {path:string};
    const hash = createHash('md5').update(source + '1').digest('hex');
    expect(path).toBe('/s/' + hash + '/d/42.json');
    const store=getStore();
    expect(await readShare(path,store)).toMatchObject({kind:'drive',positions:[{time:30,lat:30,lon:115,driveId:42}]});
    expect((await send('revoke',{path,key:'other'})).status).toBe(404);
    expect((await send('revoke',{path})).status).toBe(200);
    expect(await readShare(path,store)).toBeNull();
    expect(calls).toBe(1);
  }finally{
    grafana.stop(true);
    for(const [k,v] of Object.entries(saved)) if(v===undefined)delete process.env[k];else process.env[k]=v;
    await rm(dir,{recursive:true,force:true});
  }
});
