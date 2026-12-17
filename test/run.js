'use strict';
const { describe, test, run, assert } = require('./harness');
const H = require('../lib/har');
const { demoHar } = require('../lib/demo');

const list = demoHar().log.entries.map(H.normalize);
const find = (m, p) => list.find((n) => n.method === m && n.path === p);

describe('normalise', () => {
  test('entries, types and endpoint patterns', () => {
    assert.strictEqual(list.length, 23);
    assert.strictEqual(list.filter(H.isApi).length, 22);
    assert.strictEqual(H.pattern('/v1/jobs/8d3e5c1a-0b7f-4c2e-9a11-100000000009/runs/42'), '/v1/jobs/{uuid}/runs/{id}');
    assert.strictEqual(H.pattern('/files/9f86d081884c7d659a2feaa0c55ad015/raw'), '/files/{hash}/raw');
    assert.strictEqual(H.pattern('/v1/datasets/sales.orders'), '/v1/datasets/sales.orders');
    const n = find('GET', '/v1/pipelines');
    assert.deepStrictEqual(n.query.map((q) => q.name), ['limit', 'offset', 'sort']);
    assert.strictEqual(n.mime, 'application/json');
    assert.ok(n.timings.wait > 0 && n.size > 0);
  });
});

describe('masking', () => {
  test('headers, query strings and bodies', () => {
    const n = find('GET', '/v1/metrics/cluster');
    const hs = H.maskHeaders(n.reqHeaders, true);
    assert.strictEqual(hs.find((x) => x.name === 'authorization').value, 'Bearer <redacted>');
    assert.strictEqual(hs.find((x) => x.name === 'x-api-key').value, '<redacted>');
    assert.strictEqual(hs.find((x) => x.name === 'cookie').value, 'session=<redacted>; theme=<redacted>');
    assert.ok(H.maskUrl(n.url, true).includes('api_key=REDACTED') && H.maskUrl(n.url, true).includes('window=1h'));
    assert.strictEqual(H.maskBody('{"user":"a","password":"x","nested":{"api_key":"k"}}', 'application/json', true), '{"user":"a","password":"<redacted>","nested":{"api_key":"<redacted>"}}');
    assert.strictEqual(H.maskBody('grant_type=x&client_secret=s', 'application/x-www-form-urlencoded', true), 'grant_type=x&client_secret=REDACTED');
    assert.deepStrictEqual(H.secretsIn(n), ['header authorization', 'header x-api-key', 'header cookie', 'query api_key']);
  });
});

describe('code generation', () => {
  const post = find('POST', '/v1/pipelines/1003/runs');
  test('cURL bash and cmd quoting', () => {
    const c = H.generate(post, 'curl');
    assert.ok(c.startsWith("curl 'https://api.acme-data.example/v1/pipelines/1003/runs'"));
    assert.ok(c.includes("--data-raw '{\"parameters\"") && !c.includes('-X POST') && !c.includes(':authority') && !c.includes('ak_live'));
    const q = H.generate(Object.assign({}, post, { body: { mimeType: 'application/json', text: '{"name":"it\'s"}' } }), 'curl');
    assert.ok(q.includes("'{\"name\":\"it'\\''s\"}'"));
    const cmd = H.generate(post, 'curl-cmd');
    assert.ok(cmd.includes('curl.exe "https://') && cmd.includes('""run_date""') && cmd.includes(' ^\n'));
    const del = H.generate(find('DELETE', '/v1/pipelines/1023/schedules/9'), 'curl');
    assert.ok(del.includes('-X DELETE'));
  });
  test('unmasked output keeps real values when asked', () => {
    assert.ok(H.generate(post, 'curl', { mask: false }).includes('ak_live_demo_4f9a2c81'));
  });
  test('Python requests with json, params and pandas', () => {
    const py = H.generate(post, 'python');
    assert.ok(py.includes('requests.post(url, headers=headers, json=payload, timeout=30)') && py.includes('"full_refresh": False'));
    const pd = H.generate(find('GET', '/v1/pipelines'), 'pandas');
    assert.ok(pd.includes('params = {') && pd.includes('"limit": "25"') && pd.includes('df = pd.json_normalize(data["data"])') && pd.includes('# 24 records'));
    const form = H.generate(find('POST', '/oauth/token'), 'python');
    assert.ok(form.includes('data=payload') && form.includes('"client_secret": "REDACTED"'));
    assert.strictEqual(H.pyLit({ a: [true, null, 1.5] }), '{\n    "a": [\n        True,\n        None,\n        1.5,\n    ],\n}');
  });
  test('PowerShell, fetch, axios, HTTPie', () => {
    const ps = H.generate(post, 'powershell');
    assert.ok(ps.includes("Invoke-RestMethod -Uri 'https://api.acme-data.example/v1/pipelines/1003/runs' -Method Post -Headers $headers -Body $body -ContentType 'application/json'"));
    const f = H.generate(post, 'fetch');
    assert.ok(f.includes('method: "POST"') && f.includes('body: JSON.stringify(') && f.includes('await response.json()'));
    assert.ok(H.generate(find('GET', '/v1/pipelines'), 'axios').includes('params: {'));
    assert.ok(H.generate(post, 'httpie').includes("'notify:=true'"));
  });
});

describe('analysis', () => {
  test('stats and endpoints', () => {
    const st = H.stats(list);
    assert.deepStrictEqual([st.count, st.errors], [23, 4]);
    assert.deepStrictEqual(st.byStatus, { '2xx': 19, '4xx': 3, '5xx': 1 });
    assert.strictEqual(st.max, 3120);
    const ep = st.endpoints.find((e) => e.key === 'POST api.acme-data.example/v1/athena/query');
    assert.deepStrictEqual([ep.count, ep.p50, ep.p95], [2, 2840, 3120]);
    assert.deepStrictEqual(st.duplicates.map((e) => e.pattern), ['/v1/jobs/{uuid}', '/v1/notifications']);
  });
  test('insights', () => {
    const t = H.insights(list).map((i) => i.severity + ' ' + i.title);
    assert.ok(t.includes('critical 1 server errors or failed requests'));
    assert.ok(t.includes('serious 1 unauthorised responses (401/403)'));
    assert.ok(t.includes('warning 2 slow endpoints (p95 over 1 s)'));
    assert.ok(t.includes('serious Secrets in query strings (1)'));
  });
  test('schema inference merges samples', () => {
    const s = H.mergeSchema(H.schemaOf({ a: 1, b: null, t: '2026-01-01T00:00:00Z' }), H.schemaOf({ a: 2.5, b: 'x', c: true }));
    assert.deepStrictEqual(s, { type: 'object', properties: { a: { type: 'number' }, b: { type: 'string', nullable: true }, t: { type: 'string', format: 'date-time' }, c: { type: 'boolean' } } });
  });
  test('OpenAPI document', () => {
    const o = H.openapi(list);
    assert.deepStrictEqual(o.hosts, ['api.acme-data.example', 'auth.acme-data.example']);
    const p = o.doc.paths;
    assert.ok(p['/v1/pipelines/{pipelineId}/runs'].get && p['/v1/pipelines/{pipelineId}/runs'].post);
    assert.ok(p['/v1/pipelines/{pipelineId}/schedules/{scheduleId}'].delete);
    assert.strictEqual(p['/v1/jobs/{jobId}'].get.parameters[0].schema.format, 'uuid');
    assert.strictEqual(p['/v1/pipelines'].get.parameters[0].example, 25);
    assert.strictEqual(p['/v1/metrics/cluster'].get.parameters.find((x) => x.name === 'api_key').example, undefined);
    assert.strictEqual(p['/v1/pipelines/{pipelineId}/runs'].post.requestBody.content['application/json'].schema.properties.parameters.properties.run_date.format, 'date');
    assert.deepStrictEqual(Object.keys(o.doc.components.securitySchemes), ['bearerAuth', 'apiKey']);
    assert.ok(o.yaml.startsWith('openapi: "3.0.3"\n') && o.yaml.includes('  /v1/jobs/{jobId}:\n    get:\n'));
  });
  test('YAML quoting', () => {
    assert.strictEqual(H.toYaml({ a: 'yes', b: '1.0', c: 'x: y', d: [], e: { f: [{ g: 1, h: 'ok' }] } }), 'a: "yes"\nb: "1.0"\nc: "x: y"\nd: []\ne:\n  f:\n    - g: 1\n      h: ok\n');
  });
  test('HAR export masks secrets', () => {
    const har = H.toHar(list.slice(0, 3), { mask: true });
    const txt = JSON.stringify(har);
    assert.strictEqual(har.log.entries.length, 3);
    assert.ok(!txt.includes('ak_live') && !txt.includes('session=abc123') && txt.includes('Bearer <redacted>'));
    assert.ok(JSON.stringify(H.toHar(list.slice(0, 1))).includes('ak_live'));
  });
});

run();
