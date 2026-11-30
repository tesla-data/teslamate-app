import { DataError } from './errors.ts';
import { digest } from './digest.ts';
import type { GrafanaSource } from '../types.ts';
export type { GrafanaSource };
export { DataError };

export function grafanaBaseUrl(input: string): string {
  let url;
  try { url = new URL(input); } catch { throw new DataError(400, '实例地址无效'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new DataError(400, '请提供 Grafana 的 HTTP(S) 基础地址');
  }
  return url.href.replace(/\/+$/, '');
}

const MAX_BYTES = 12 * 1024 * 1024;
interface Datasource { type: string; uid: string }
export type GrafanaRow = Record<string, unknown>;
const datasources = new Map<string, { datasource: Datasource; expires: number }>();

async function readJson(response: Response): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) throw new DataError(502, 'Grafana 返回了空响应');
  const decoder = new TextDecoder();
  let body = '', bytes = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_BYTES) {
        await reader.cancel();
        throw new DataError(502, '数据量过大，请缩短时间范围');
      }
      body += decoder.decode(value, { stream: true });
    }
    return JSON.parse(body + decoder.decode());
  } finally {
    reader.releaseLock();
  }
}

function object(value: unknown): GrafanaRow {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new DataError(502, 'Grafana 数据格式无法识别');
  return value as GrafanaRow;
}
function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new DataError(502, 'Grafana 数据格式无法识别');
  return value;
}
function fieldName(value: unknown): string {
  if (typeof value !== 'string') throw new DataError(502, 'Grafana 数据字段无法识别');
  return value;
}
function rows(value: unknown, refId: string): GrafanaRow[] {
  const result = object(value);
  if ([401,403].includes(Number(result.status))) {
    throw new DataError(Number(result.status), 'Grafana API key 无效或权限不足');
  }
  if ([408,504,524].includes(Number(result.status)) ||
      /statement timeout|context deadline exceeded|query timed out/i.test(String(result.error ?? ''))) {
    throw new DataError(504, `Grafana ${refId} 查询超时（/api/ds/query，数据源返回超时）`);
  }
  if (result.error || Number(result.status) >= 400) {
    throw new DataError(502, 'Grafana 数据查询失败，请检查数据源权限及 TeslaMate 版本');
  }
  if (result.tables) {
    return list(result.tables).flatMap(table => {
      const { columns, rows } = object(table);
      const names = list(columns).map(c => fieldName(object(c).text));
      return list(rows).map(row => {
        const cells = list(row);
        return Object.fromEntries(names.map((name, i) => [name, cells[i]]));
      });
    });
  }
  if (!Array.isArray(result.frames)) throw new DataError(502, 'Grafana 数据格式无法识别');
  return list(result.frames).flatMap(frame => {
    const { schema, data } = object(frame);
    const fields = list(object(schema).fields).map(f => fieldName(object(f).name));
    const columns = list(object(data).values).map(list);
    if (columns.length !== fields.length) throw new DataError(502, 'Grafana 数据列数不匹配');
    return (columns[0] ?? []).map((_, row) =>
      Object.fromEntries(fields.map((name, i) => [name, columns[i][row]])));
  });
}

export async function runQueries(queries: Record<string, string>, { url, key, fetch: fetcher = globalThis.fetch }: GrafanaSource): Promise<Record<string, GrafanaRow[]>> {
  const base = url.replace(/\/+$/, '');
  async function request(path: string, payload?: object): Promise<unknown> {
    const signal = AbortSignal.timeout(20000);
    const phase = payload ? Object.keys(queries).join(', ') + ' 查询' : '数据源发现';
    try {
      const response = await fetcher(base + path, {
        method: payload ? 'POST' : 'GET',
        headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
        body: payload ? JSON.stringify(payload) : undefined,
        redirect: 'manual',
        signal
      });
      if (!response.ok) {
        await response.body?.cancel();
        const denied = [401, 403].includes(response.status);
        const timedOut = [408, 504, 524].includes(response.status);
        const status = denied ? response.status : timedOut ? 504 : 502;
        throw new DataError(status, denied ? 'Grafana API key 无效或权限不足'
          : timedOut ? `Grafana ${phase}超时（${path}，HTTP ${response.status}）` : 'Grafana 请求失败（HTTP ' + response.status + '）');
      }
      return await readJson(response);
    } catch (error) {
      if (error instanceof DataError) throw error;
      if (signal.aborted) throw new DataError(504, `Grafana ${phase}等待超过 20 秒（${path}）`);
      if (error instanceof SyntaxError) throw new DataError(502, 'Grafana ' + path + ' 没有返回有效 JSON');
      throw new DataError(502, '应用服务端无法读取 Grafana ' + path + '，请检查服务端网络和 HTTPS 连接');
    }
  }
  const scope = await digest([base,key]);
  const cached = datasources.get(scope);
  let datasource: Datasource;
  if (cached && cached.expires > Date.now()) {
    datasource = cached.datasource;
  } else {
    try {
      const sources = list(await request('/api/datasources')).map(object);
      const postgres = sources.filter(s => s.type === 'postgres' || s.type === 'grafana-postgresql-datasource');
      const selected = postgres.find(s => s.uid === 'TeslaMate' || (typeof s.name === 'string' && s.name.toLowerCase() === 'teslamate'))
        ?? (postgres.length === 1 ? postgres[0] : undefined);
      if (!selected || typeof selected.uid !== 'string' || !selected.uid) throw new DataError(502, '找不到 TeslaMate PostgreSQL 数据源');
      datasource = { type:fieldName(selected.type), uid:selected.uid };
    } catch (error) {
      if (!(error instanceof DataError) || error.status !== 403) throw error;
      // A token with query permission may lack enumeration permission.
      datasource = { type:'grafana-postgresql-datasource', uid:'TeslaMate' };
    }
    const oldest = datasources.keys().next();
    if (!cached && datasources.size >= 256 && !oldest.done) datasources.delete(oldest.value);
    datasources.set(scope, {datasource, expires:Date.now() + 300000});
  }
  try {
    const payload = await request('/api/ds/query', {
      queries: Object.entries(queries).map(([refId, rawSql]) => ({ refId, datasource, rawSql, format: 'table' }))
    });
    const results = object(object(payload).results);
    return Object.fromEntries(Object.keys(queries).map(name => [name, rows(results[name],name)]));
  } catch (error) {
    if (!(error instanceof DataError) || error.status !== 504) datasources.delete(scope);
    throw error;
  }
}
