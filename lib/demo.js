/* API Recorder - a demo HAR for a made-up data-platform API (used by ?demo=1 and the tests). */
(function (root) {
  'use strict';
  function demoHar() {
    const t0 = Date.parse('2026-12-01T09:30:00.000Z');
    const H = 'https://api.acme-data.example';
    const jwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJkZW1vLXVzZXIiLCJyb2xlIjoiZW5naW5lZXIifQ.c2lnbmF0dXJlLWRlbW8';
    const reqH = (extra) => [{ name: ':authority', value: 'api.acme-data.example' }, { name: 'accept', value: 'application/json' }, { name: 'authorization', value: 'Bearer ' + jwt },
      { name: 'x-api-key', value: 'ak_live_demo_4f9a2c81' }, { name: 'user-agent', value: 'Mozilla/5.0' }, { name: 'cookie', value: 'session=abc123; theme=dark' }].concat(extra || []);
    const resH = (extra) => [{ name: 'content-type', value: 'application/json; charset=utf-8' }, { name: 'content-encoding', value: 'br' }, { name: 'x-request-id', value: 'req-' + Math.random().toString(16).slice(2, 10) }].concat(extra || []);
    let at = t0; let k = 0;
    const entry = (method, path, status, time, body, opts = {}) => {
      at += opts.gap === undefined ? 180 : opts.gap; k++;
      const text = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body);
      const wait = Math.round(time * 0.78); const recv = Math.max(1, Math.round(time * 0.12));
      const url = (opts.host || H) + path;
      const u = new URL(url);
      return {
        _id: 'demo' + k, _resourceType: opts.type || 'fetch', startedDateTime: new Date(at).toISOString(), time,
        request: { method, url, httpVersion: 'h2', headers: reqH(opts.reqHeaders), queryString: [...u.searchParams].map(([name, value]) => ({ name, value })), cookies: [], headersSize: -1, bodySize: opts.post ? opts.post.length : 0,
          postData: opts.post ? { mimeType: opts.postMime || 'application/json', text: opts.post } : undefined },
        response: { status, statusText: opts.statusText || ({ 200: 'OK', 201: 'Created', 204: 'No Content', 401: 'Unauthorized', 404: 'Not Found', 422: 'Unprocessable Entity', 500: 'Internal Server Error' })[status] || '', httpVersion: 'h2',
          headers: resH(opts.resHeaders), cookies: [], content: { size: text.length, mimeType: opts.mime || 'application/json', text }, redirectURL: '', headersSize: -1, bodySize: Math.round(text.length * 0.3), _transferSize: Math.round(text.length * 0.3) + 220 },
        cache: {}, timings: { blocked: 2, dns: k === 1 ? 18 : -1, connect: k === 1 ? 40 : -1, ssl: k === 1 ? 26 : -1, send: 1, wait, receive: recv }, serverIPAddress: '203.0.113.10'
      };
    };
    const pipelines = Array.from({ length: 24 }, (_, i) => ({ id: 1000 + i, name: ['orders_daily', 'clickstream_hourly', 'crm_sync', 'finance_close', 'inventory_snap', 'ml_features'][i % 6] + (i >= 6 ? '_' + Math.floor(i / 6) : ''), owner: ['data-eng', 'analytics', 'platform'][i % 3],
      engine: i % 4 === 0 ? 'glue' : 'emr', schedule: ['0 2 * * *', '0 * * * *', '*/15 * * * *'][i % 3], last_run: { status: i % 7 === 3 ? 'FAILED' : 'SUCCEEDED', duration_s: 120 + i * 37, finished_at: new Date(t0 - i * 3600e3).toISOString() }, enabled: i % 5 !== 4 }));
    const runs = Array.from({ length: 50 }, (_, i) => ({ run_id: '8d3e5c1a-0b7f-4c2e-9a11-' + String(100000000000 + i), status: i % 9 === 0 ? 'FAILED' : 'SUCCEEDED', started_at: new Date(t0 - i * 86400e3).toISOString(), rows_written: 120000 + i * 731, dpu_hours: Math.round((1.5 + (i % 5) * 0.25) * 100) / 100 }));
    const entries = [
      entry('GET', '/v1/me', 200, 64, { id: 'u-42', email: 'demo.user@acme-data.example', roles: ['engineer'], org: { id: 7, name: 'Acme Data' } }),
      entry('GET', '/v1/pipelines?limit=25&offset=0&sort=-last_run', 200, 312, { data: pipelines, total: 24, next: null }),
      entry('GET', '/v1/pipelines/1003', 200, 141, pipelines[3]),
      entry('GET', '/v1/pipelines/1003/runs?limit=50', 200, 486, { pipeline_id: 1003, runs }),
      entry('GET', '/v1/jobs/8d3e5c1a-0b7f-4c2e-9a11-100000000009/logs?tail=200', 200, 233, { lines: ['INFO starting', 'WARN skew detected on key customer_id', 'ERROR task 41 failed: OutOfMemoryError'], truncated: true }),
      entry('POST', '/v1/pipelines/1003/runs', 201, 205, { run_id: '8d3e5c1a-0b7f-4c2e-9a11-200000000001', status: 'QUEUED' }, { post: JSON.stringify({ parameters: { run_date: '2026-12-01', full_refresh: false, partitions: ['us', 'eu'] }, notify: true }) }),
      entry('GET', '/v1/jobs/8d3e5c1a-0b7f-4c2e-9a11-200000000001', 200, 90, { run_id: '8d3e5c1a-0b7f-4c2e-9a11-200000000001', status: 'RUNNING', progress: 0.12 }, { gap: 1000 }),
      entry('GET', '/v1/jobs/8d3e5c1a-0b7f-4c2e-9a11-200000000001', 200, 84, { run_id: '8d3e5c1a-0b7f-4c2e-9a11-200000000001', status: 'RUNNING', progress: 0.58 }, { gap: 1000 }),
      entry('GET', '/v1/jobs/8d3e5c1a-0b7f-4c2e-9a11-200000000001', 200, 88, { run_id: '8d3e5c1a-0b7f-4c2e-9a11-200000000001', status: 'SUCCEEDED', progress: 1 }, { gap: 1000 }),
      entry('POST', '/v1/athena/query', 200, 2840, { query_id: 'q-77', columns: ['region', 'revenue'], rows: [['us', 1203345.5], ['eu', 803221.25], ['apac', 401002]], scanned_bytes: 1288490188 }, { post: JSON.stringify({ sql: 'SELECT region, sum(revenue) AS revenue FROM sales.orders WHERE dt >= date \'2026-11-01\' GROUP BY 1', workgroup: 'analytics', output: 's3://acme-athena-results/demo/' }) }),
      entry('POST', '/v1/athena/query', 200, 3120, { query_id: 'q-78', columns: ['dt', 'orders'], rows: [['2026-11-29', 18220], ['2026-11-30', 19044]], scanned_bytes: 922337203 }, { post: JSON.stringify({ sql: 'SELECT dt, count(*) AS orders FROM sales.orders GROUP BY 1 ORDER BY 1 DESC LIMIT 2', workgroup: 'analytics' }) }),
      entry('GET', '/v1/datasets?search=orders', 200, 172, { data: [{ name: 'sales.orders', format: 'parquet', location: 's3://acme-lake/sales/orders/', partitions: ['dt'], size_bytes: 88473625600 }, { name: 'sales.orders_raw', format: 'json', location: 's3://acme-raw/orders/', partitions: ['ingest_date'], size_bytes: 301989888000 }] }),
      entry('GET', '/v1/datasets/sales.orders/schema', 404, 58, { error: 'not_found', message: 'Use the dataset id, not its name' }),
      entry('PATCH', '/v1/pipelines/1004', 422, 77, { error: 'validation_error', fields: { schedule: 'must be a valid cron expression' } }, { post: JSON.stringify({ schedule: '0 25 * * *', enabled: true }) }),
      entry('DELETE', '/v1/pipelines/1023/schedules/9', 204, 66, undefined, { mime: '' }),
      entry('GET', '/v1/billing/usage?month=2026-11', 500, 1404, { error: 'internal', trace_id: 'a1b2c3d4' }),
      entry('GET', '/v1/metrics/cluster?api_key=ak_live_demo_4f9a2c81&window=1h', 200, 410, { cpu: [41, 47, 52, 66, 71, 58], memory: [62, 63, 70, 81, 77, 72], window: '1h' }),
      entry('POST', '/oauth/token', 401, 95, { error: 'invalid_client' }, { host: 'https://auth.acme-data.example', post: 'grant_type=client_credentials&client_id=etl-runner&client_secret=s3cr3t-value', postMime: 'application/x-www-form-urlencoded' }),
      entry('GET', '/v1/notifications?unread=true', 200, 48, { data: [], unread: 0 }, { type: 'xhr' }),
      entry('GET', '/v1/notifications?unread=true', 200, 51, { data: [], unread: 0 }, { type: 'xhr', gap: 2000 }),
      entry('GET', '/v1/notifications?unread=true', 200, 46, { data: [], unread: 0 }, { type: 'xhr', gap: 2000 }),
      entry('POST', '/graphql', 200, 260, { data: { lineage: { upstream: ['sales.orders_raw', 'crm.customers'], downstream: ['bi.revenue_daily'] } } }, { post: JSON.stringify({ query: 'query Lineage($ds: String!) { lineage(dataset: $ds) { upstream downstream } }', variables: { ds: 'sales.orders' } }) }),
      entry('GET', '/static/app.9f2c1e.js', 200, 120, 'console.log(1)', { type: 'script', mime: 'application/javascript' })
    ];
    return { log: { version: '1.2', creator: { name: 'API Recorder demo', version: '1.0.0' }, pages: [], entries } };
  }
  const api = { demoHar };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ApiDemo = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
