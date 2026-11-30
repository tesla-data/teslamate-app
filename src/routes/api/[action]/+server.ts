import { handleAction, fail } from '#lib/server/service.ts';
import { grafanaBaseUrl } from '#lib/server/grafana.ts';
import { getStore } from '#lib/server/storage.ts';
import { queryData } from '#lib/server/data.ts';
import { DataError } from '#lib/server/errors.ts';

const headers = {'cache-control':'private, no-store', 'x-content-type-options':'nosniff'};

async function payload(request: Request): Promise<Record<string, unknown>> {
  const reader = request.body?.getReader();
  if (!reader) throw fail(400,'缺少请求内容');
  const decoder = new TextDecoder();
  let raw = '', bytes = 0;
  try {
    for (;;) {
      const {value,done} = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 16384) {
        await reader.cancel();
        throw fail(413,'请求过大');
      }
      raw += decoder.decode(value,{stream:true});
    }
  } finally { reader.releaseLock(); }
  try {
    const value: unknown = JSON.parse(raw + decoder.decode());
    if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
    throw new Error();
  }
  catch { throw fail(400,'JSON 无效'); }
}

export async function POST({params,request,url}: {params:{action:string}; request:Request; url:URL}) {
  try {
    if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type') || '')) throw fail(415,'需要 JSON 请求');
    const origin = request.headers.get('origin');
    if (origin && origin !== url.origin) throw fail(403,'浏览器访问地址与应用服务端识别的源不一致，请核对部署的 ORIGIN');
    if (Number(request.headers.get('content-length')) > 16384) throw fail(413,'请求过大');
    const body = await payload(request);
    if (typeof body.url !== 'string') throw fail(400,'实例地址无效');
    body.url = grafanaBaseUrl(body.url);
    const result = await handleAction(params.action, body, {
      store: await getStore(), query:queryData
    });
    return Response.json(result,{headers});
  } catch (e) {
    const status = e instanceof DataError ? e.status : 502;
    const message = e instanceof DataError ? e.message : '应用服务端处理请求失败，请检查服务端配置和存储';
    return Response.json({error:message},{status,headers});
  }
}
