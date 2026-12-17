/*
 * API Recorder - pure HAR logic: normalise entries, endpoint patterns, secret masking, code generation
 * (cURL bash / cmd, PowerShell, Python requests + pandas, fetch, axios, HTTPie), statistics,
 * JSON schema inference, OpenAPI 3 generation (YAML) and HAR export.
 */
(function (root) {
  'use strict';

  // ---------------------------------------------------------------- normalise
  const SKIP_HEADERS = /^(:|content-length$|host$|connection$|accept-encoding$|sec-|upgrade-insecure-requests$|priority$|proxy-|te$|keep-alive$|transfer-encoding$)/i;
  const SECRET_HEADERS = /^(authorization|proxy-authorization|cookie|set-cookie|x-api-key|api-key|apikey|x-auth-token|x-access-token|x-csrf-token|x-xsrf-token|x-amz-security-token|x-goog-api-key|ocp-apim-subscription-key)$/i;
  const SECRET_PARAMS = /^(api[_-]?key|apikey|key|token|access[_-]?token|id[_-]?token|refresh[_-]?token|client[_-]?secret|secret|password|passwd|pwd|sig|signature|x-amz-signature|x-amz-credential|x-amz-security-token|code|session|sessionid|auth)$/i;
  const SECRET_FIELDS = /(password|passwd|secret|token|api[_-]?key|private[_-]?key|credential|ssn|card[_-]?number|cvv)/i;

  function typeOf(e) {
    const t = (e._resourceType || '').toLowerCase();
    if (t) return t === 'xhr' || t === 'fetch' ? t : t;
    const mime = ((e.response && e.response.content && e.response.content.mimeType) || '').toLowerCase();
    if (/json|xml|graphql|protobuf|grpc|event-stream/.test(mime)) return 'fetch';
    if (/html/.test(mime)) return 'document';
    if (/javascript/.test(mime)) return 'script';
    if (/css/.test(mime)) return 'stylesheet';
    if (/image/.test(mime)) return 'image';
    if (/font/.test(mime)) return 'font';
    return 'other';
  }
  const isApi = (n) => n.type === 'xhr' || n.type === 'fetch' || (n.type === 'other' && /json|xml/.test(n.mime)) || n.type === 'websocket' || n.type === 'eventsource';

  let seq = 0;
  function normalize(e, i) {
    const req = e.request || {}; const res = e.response || {};
    let u; try { u = new URL(req.url); } catch (x) { u = { host: '', pathname: req.url || '', search: '', origin: '', searchParams: new Map() }; }
    const hdr = (list) => (list || []).map((x) => ({ name: x.name, value: String(x.value) }));
    const reqHeaders = hdr(req.headers); const resHeaders = hdr(res.headers);
    const get = (list, n) => { const x = list.find((y) => y.name.toLowerCase() === n); return x ? x.value : ''; };
    const t = e.timings || {};
    const pos = (v) => (v > 0 ? v : 0);
    const content = res.content || {};
    const body = req.postData ? { mimeType: req.postData.mimeType || get(reqHeaders, 'content-type'), text: req.postData.text || '', params: req.postData.params } : null;
    const n = {
      id: e._id || ('r' + (++seq)), idx: i, method: (req.method || 'GET').toUpperCase(), url: req.url || '', host: u.host, path: u.pathname, search: u.search || '',
      query: (req.queryString || []).map((q) => ({ name: q.name, value: q.value })), status: res.status || 0, statusText: res.statusText || '',
      mime: (content.mimeType || get(resHeaders, 'content-type') || '').split(';')[0].trim().toLowerCase(), type: typeOf(e),
      started: Date.parse(e.startedDateTime) || 0, time: Math.max(0, e.time || 0),
      timings: { blocked: pos(t.blocked), dns: pos(t.dns), connect: Math.max(0, pos(t.connect) - pos(t.ssl)), ssl: pos(t.ssl), send: pos(t.send), wait: pos(t.wait), receive: pos(t.receive) },
      reqHeaders, resHeaders, body, size: res._transferSize > 0 ? res._transferSize : (res.bodySize > 0 ? res.bodySize + (res.headersSize > 0 ? res.headersSize : 0) : 0),
      contentSize: content.size || 0, responseText: content.text !== undefined ? (content.encoding === 'base64' && !/json|text|xml|javascript/.test(content.mimeType || '') ? null : content.encoding === 'base64' ? safeAtob(content.text) : content.text) : undefined,
      httpVersion: res.httpVersion || '', server: e.serverIPAddress || '', fromCache: !!(e._fromCache || (res.status === 304)), raw: e
    };
    n.pattern = pattern(n.path);
    if (!n.query.length && n.search) n.query = [...new URLSearchParams(n.search)].map(([name, value]) => ({ name, value }));
    return n;
  }
  function safeAtob(s) { try { const b = typeof atob === 'function' ? atob(s) : Buffer.from(s, 'base64').toString('binary'); return decodeURIComponent(escape(b)); } catch (e) { return null; } }

  /** /v1/jobs/8d3e...-.../runs/42 -> /v1/jobs/{id}/runs/{id} */
  function pattern(path) {
    return String(path || '/').split('/').map((seg) => {
      if (!seg) return seg;
      if (/^\d+$/.test(seg)) return '{id}';
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(seg)) return '{uuid}';
      if (/^[0-9a-f]{16,}$/i.test(seg)) return '{hash}';
      if (/^(?=.*\d)[A-Za-z0-9_-]{20,}$/.test(seg)) return '{token}';
      if (/^[a-z]+[-_]\d{2,}$/i.test(seg) || /^\d{4}-\d{2}-\d{2}/.test(seg)) return '{key}';
      return seg;
    }).join('/');
  }

  // ---------------------------------------------------------------- masking
  function maskValue(name, value) {
    const v = String(value);
    if (/^bearer\s+/i.test(v)) return 'Bearer <redacted>';
    if (/^basic\s+/i.test(v)) return 'Basic <redacted>';
    if (/^cookie$/i.test(name)) return v.split(/;\s*/).map((c) => c.split('=')[0] + '=<redacted>').join('; ');
    return '<redacted>';
  }
  function maskHeaders(list, on) { return on ? list.map((x) => (SECRET_HEADERS.test(x.name) ? { name: x.name, value: maskValue(x.name, x.value), masked: true } : x)) : list; }
  function maskUrl(url, on) {
    if (!on) return url;
    try { const u = new URL(url); let changed = false; [...u.searchParams.keys()].forEach((k) => { if (SECRET_PARAMS.test(k)) { u.searchParams.set(k, 'REDACTED'); changed = true; } }); return changed ? u.toString() : url; } catch (e) { return url; }
  }
  function maskJson(v) {
    if (Array.isArray(v)) return v.map(maskJson);
    if (v && typeof v === 'object') { const o = {}; Object.keys(v).forEach((k) => { o[k] = SECRET_FIELDS.test(k) && (typeof v[k] === 'string' || typeof v[k] === 'number') ? '<redacted>' : maskJson(v[k]); }); return o; }
    return v;
  }
  function maskBody(text, mime, on) {
    if (!on || !text) return text;
    if (/json/.test(mime || '') || /^\s*[{[]/.test(text)) { try { return JSON.stringify(maskJson(JSON.parse(text))); } catch (e) { /* not JSON */ } }
    if (/x-www-form-urlencoded/.test(mime || '')) { const p = new URLSearchParams(text); [...p.keys()].forEach((k) => { if (SECRET_PARAMS.test(k) || SECRET_FIELDS.test(k)) p.set(k, 'REDACTED'); }); return p.toString(); }
    return text;
  }
  function secretsIn(n) {
    const found = [];
    n.reqHeaders.forEach((x) => { if (SECRET_HEADERS.test(x.name)) found.push('header ' + x.name); });
    n.query.forEach((q) => { if (SECRET_PARAMS.test(q.name)) found.push('query ' + q.name); });
    if (n.body && n.body.text) { try { const walk = (v) => { if (v && typeof v === 'object') Object.keys(v).forEach((k) => { if (SECRET_FIELDS.test(k)) found.push('body ' + k); walk(v[k]); }); }; walk(JSON.parse(n.body.text)); } catch (e) { /* not JSON */ } }
    return found;
  }

  // ---------------------------------------------------------------- code generation
  const sq = (s) => "'" + String(s).replace(/'/g, "'\\''") + "'";
  const dq = (s) => '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
  const psq = (s) => "'" + String(s).replace(/'/g, "''") + "'";
  const cmdq = (s) => '"' + String(s).replace(/"/g, '""').replace(/%/g, '%%') + '"';

  function prep(n, opts = {}) {
    const mask = opts.mask !== false;
    const headers = maskHeaders(n.reqHeaders.filter((x) => !SKIP_HEADERS.test(x.name) && (opts.keepCookies || !/^cookie$/i.test(x.name) || mask)), mask)
      .filter((x) => opts.allHeaders || !/^(user-agent|accept-language|referer|origin|dnt|cache-control|pragma|if-none-match|if-modified-since)$/i.test(x.name));
    const url = maskUrl(n.url, mask);
    const ct = (n.body && n.body.mimeType) || (headers.find((x) => /^content-type$/i.test(x.name)) || {}).value || '';
    const bodyText = n.body ? maskBody(n.body.text, ct, mask) : '';
    let json; if (bodyText && /json/.test(ct)) { try { json = JSON.parse(bodyText); } catch (e) { json = undefined; } }
    let base = url; let params = [];
    try { const u = new URL(url); params = [...u.searchParams.entries()]; u.search = ''; base = u.toString(); } catch (e) { /* keep */ }
    return { method: n.method, url, base, params, headers, ct, bodyText, json, form: /x-www-form-urlencoded/.test(ct) && bodyText ? [...new URLSearchParams(bodyText).entries()] : null };
  }

  function pyLit(v, ind = 0) {
    const pad = '    '.repeat(ind + 1); const end = '    '.repeat(ind);
    if (v === null || v === undefined) return 'None';
    if (v === true) return 'True'; if (v === false) return 'False';
    if (typeof v === 'number') return String(v);
    if (typeof v === 'string') return JSON.stringify(v);
    if (Array.isArray(v)) return v.length ? '[\n' + v.map((x) => pad + pyLit(x, ind + 1)).join(',\n') + ',\n' + end + ']' : '[]';
    const k = Object.keys(v); return k.length ? '{\n' + k.map((x) => pad + JSON.stringify(x) + ': ' + pyLit(v[x], ind + 1)).join(',\n') + ',\n' + end + '}' : '{}';
  }
  function jsLit(v, ind = 0) { return JSON.stringify(v, null, 2).split('\n').join('\n' + '  '.repeat(ind)); }

  /** Path to the largest array of objects in a JSON value, for pandas.json_normalize. */
  function findRecords(v, path = []) {
    let best = null;
    const visit = (x, p, depth) => {
      if (depth > 6) return;
      if (Array.isArray(x)) { const objs = x.filter((y) => y && typeof y === 'object' && !Array.isArray(y)).length; if (objs && objs >= x.length / 2 && (!best || x.length > best.n)) best = { path: p, n: x.length }; x.slice(0, 3).forEach((y, i) => visit(y, p.concat(i), depth + 1)); }
      else if (x && typeof x === 'object') Object.keys(x).forEach((k) => visit(x[k], p.concat(k), depth + 1));
    };
    visit(v, path, 0); return best;
  }

  const GENERATORS = {
    curl(n, o) {
      const p = prep(n, o); const parts = ['curl ' + sq(p.url)];
      if (p.method !== 'GET' && !(p.method === 'POST' && p.bodyText)) parts.push('-X ' + p.method);
      p.headers.forEach((x) => parts.push('-H ' + sq(x.name + ': ' + x.value)));
      if (p.bodyText) parts.push('--data-raw ' + sq(p.bodyText));
      return parts.join(' \\\n  ');
    },
    'curl-cmd'(n, o) {
      const p = prep(n, o); const parts = ['curl.exe ' + cmdq(p.url)];
      if (p.method !== 'GET' && !(p.method === 'POST' && p.bodyText)) parts.push('-X ' + p.method);
      p.headers.forEach((x) => parts.push('-H ' + cmdq(x.name + ': ' + x.value)));
      if (p.bodyText) parts.push('--data-raw ' + cmdq(p.bodyText));
      return parts.join(' ^\n  ');
    },
    powershell(n, o) {
      const p = prep(n, o); const lines = [];
      const hs = p.headers.filter((x) => !/^content-type$/i.test(x.name));
      if (hs.length) lines.push('$headers = @{', ...hs.map((x) => `    ${psq(x.name)} = ${psq(x.value)}`), '}');
      if (p.bodyText) lines.push(p.json !== undefined ? `$body = @'\n${JSON.stringify(p.json, null, 2)}\n'@` : `$body = ${psq(p.bodyText)}`);
      const args = [`-Uri ${psq(p.url)}`, `-Method ${p.method.charAt(0) + p.method.slice(1).toLowerCase()}`];
      if (hs.length) args.push('-Headers $headers');
      if (p.bodyText) { args.push('-Body $body'); if (p.ct) args.push(`-ContentType ${psq(p.ct)}`); }
      lines.push(`$response = Invoke-RestMethod ${args.join(' ')}`, '$response | ConvertTo-Json -Depth 10');
      return lines.join('\n');
    },
    python(n, o = {}) {
      const p = prep(n, o); const L = ['import requests'];
      let records = null;
      if (o.pandas && n.responseText) { try { records = findRecords(JSON.parse(n.responseText)); } catch (e) { records = null; } }
      if (o.pandas) L.push('import pandas as pd');
      L.push('', `url = ${JSON.stringify(p.base)}`);
      if (p.params.length) L.push('params = ' + pyLit(Object.fromEntries(p.params)));
      if (p.headers.length) L.push('headers = ' + pyLit(Object.fromEntries(p.headers.map((x) => [x.name, x.value]))));
      if (p.json !== undefined) L.push('payload = ' + pyLit(p.json));
      else if (p.form) L.push('payload = ' + pyLit(Object.fromEntries(p.form)));
      else if (p.bodyText) L.push('payload = ' + JSON.stringify(p.bodyText));
      const args = ['url']; if (p.params.length) args.push('params=params'); if (p.headers.length) args.push('headers=headers');
      if (p.json !== undefined) args.push('json=payload'); else if (p.bodyText) args.push('data=payload');
      args.push('timeout=30');
      L.push('', `response = requests.${['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].includes(p.method) ? p.method.toLowerCase() : 'request'}(${p.method.match(/^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/) ? '' : JSON.stringify(p.method) + ', '}${args.join(', ')})`, 'response.raise_for_status()');
      if (/json/.test(n.mime) || o.pandas) {
        L.push('data = response.json()');
        if (o.pandas) {
          const path = records ? records.path.filter((x) => typeof x === 'string').map((x) => `[${JSON.stringify(x)}]`).join('') : '';
          L.push('', records ? `# ${records.n} records found at data${path}` : '# point json_normalize at the list of records', `df = pd.json_normalize(data${path})`, 'print(df.shape)', 'print(df.head())', '# df.to_parquet("output.parquet", index=False)');
        } else L.push('print(data)');
      } else L.push('print(response.text)');
      return L.join('\n');
    },
    fetch(n, o) {
      const p = prep(n, o); const init = [];
      if (p.method !== 'GET') init.push(`  method: ${JSON.stringify(p.method)}`);
      if (p.headers.length) init.push('  headers: ' + jsLit(Object.fromEntries(p.headers.map((x) => [x.name, x.value])), 1));
      if (p.json !== undefined) init.push('  body: JSON.stringify(' + jsLit(p.json, 1) + ')'); else if (p.bodyText) init.push('  body: ' + JSON.stringify(p.bodyText));
      return `const response = await fetch(${JSON.stringify(p.url)}${init.length ? ', {\n' + init.join(',\n') + '\n}' : ''});\nif (!response.ok) throw new Error(\`HTTP \${response.status}\`);\nconst data = await response.${/json/.test(n.mime) ? 'json' : 'text'}();\nconsole.log(data);`;
    },
    axios(n, o) {
      const p = prep(n, o); const cfg = [`  method: ${JSON.stringify(p.method.toLowerCase())}`, `  url: ${JSON.stringify(p.base)}`];
      if (p.params.length) cfg.push('  params: ' + jsLit(Object.fromEntries(p.params), 1));
      if (p.headers.length) cfg.push('  headers: ' + jsLit(Object.fromEntries(p.headers.map((x) => [x.name, x.value])), 1));
      if (p.json !== undefined) cfg.push('  data: ' + jsLit(p.json, 1)); else if (p.bodyText) cfg.push('  data: ' + JSON.stringify(p.bodyText));
      return `import axios from 'axios';\n\nconst { data } = await axios({\n${cfg.join(',\n')}\n});\nconsole.log(data);`;
    },
    httpie(n, o) {
      const p = prep(n, o); const parts = ['http', p.method, sq(p.url)];
      p.headers.forEach((x) => parts.push(sq(x.name + ':' + x.value)));
      let tail = '';
      if (p.json !== undefined && p.json && typeof p.json === 'object' && !Array.isArray(p.json)) Object.entries(p.json).forEach(([k, v]) => parts.push(typeof v === 'string' ? sq(k + '=' + v) : sq(k + ':=' + JSON.stringify(v))));
      else if (p.bodyText) tail = ' <<< ' + sq(p.bodyText);
      return parts.join(' ') + tail;
    }
  };
  const LANGS = [['curl', 'cURL (bash)'], ['curl-cmd', 'cURL (cmd)'], ['powershell', 'PowerShell'], ['python', 'Python requests'], ['pandas', 'Python + pandas'], ['fetch', 'fetch'], ['axios', 'axios'], ['httpie', 'HTTPie']];
  function generate(n, lang, opts = {}) {
    if (lang === 'pandas') return GENERATORS.python(n, Object.assign({}, opts, { pandas: true }));
    return (GENERATORS[lang] || GENERATORS.curl)(n, opts);
  }

  // ---------------------------------------------------------------- stats
  function pct(sorted, p) { if (!sorted.length) return 0; const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)); return sorted[i]; }
  function statusClass(s) { return !s ? 'failed' : s < 200 ? '1xx' : s < 300 ? '2xx' : s < 400 ? '3xx' : s < 500 ? '4xx' : '5xx'; }
  function stats(list) {
    const times = list.map((n) => n.time).sort((a, b) => a - b);
    const byStatus = {}; const byHost = {}; const byEp = new Map();
    list.forEach((n) => {
      const sc = statusClass(n.status); byStatus[sc] = (byStatus[sc] || 0) + 1;
      const hst = byHost[n.host] || (byHost[n.host] = { host: n.host, count: 0, bytes: 0, time: 0 }); hst.count++; hst.bytes += n.size; hst.time += n.time;
      const key = n.method + ' ' + n.host + n.pattern;
      let ep = byEp.get(key); if (!ep) { ep = { key, method: n.method, host: n.host, pattern: n.pattern, count: 0, errors: 0, times: [], bytes: 0, statuses: {}, sample: n }; byEp.set(key, ep); }
      ep.count++; ep.times.push(n.time); ep.bytes += n.size; ep.statuses[n.status] = (ep.statuses[n.status] || 0) + 1; if (!n.status || n.status >= 400) ep.errors++;
    });
    const endpoints = [...byEp.values()].map((e) => { const t = e.times.sort((a, b) => a - b); return Object.assign(e, { p50: pct(t, 50), p95: pct(t, 95), max: t[t.length - 1] || 0, avg: t.reduce((a, b) => a + b, 0) / (t.length || 1) }); })
      .sort((a, b) => b.count - a.count || b.p95 - a.p95);
    const start = list.length ? Math.min(...list.map((n) => n.started)) : 0;
    const end = list.length ? Math.max(...list.map((n) => n.started + n.time)) : 0;
    const waits = list.reduce((a, n) => a + n.timings.wait, 0); const totalT = list.reduce((a, n) => a + n.time, 0);
    return {
      count: list.length, errors: list.filter((n) => !n.status || n.status >= 400).length, bytes: list.reduce((a, n) => a + n.size, 0),
      p50: pct(times, 50), p95: pct(times, 95), max: times[times.length - 1] || 0, span: end - start, start,
      serverShare: totalT ? waits / totalT : 0, byStatus, hosts: Object.values(byHost).sort((a, b) => b.count - a.count), endpoints,
      slowest: [...list].sort((a, b) => b.time - a.time).slice(0, 10),
      duplicates: endpoints.filter((e) => e.method === 'GET' && e.count >= 3 && new Set(list.filter((n) => n.method + ' ' + n.host + n.pattern === e.key).map((n) => n.url)).size < e.count)
    };
  }

  /** Simple findings for the Insights list. */
  function insights(list) {
    const st = stats(list); const out = [];
    const failed = list.filter((n) => n.status >= 500 || !n.status);
    if (failed.length) out.push({ severity: 'critical', title: `${failed.length} server errors or failed requests`, detail: [...new Set(failed.map((n) => `${n.status || 'failed'} ${n.method} ${n.pattern}`))].slice(0, 5).join(' · '), fix: 'Open the request and check the response body and the server logs.' });
    const auth = list.filter((n) => n.status === 401 || n.status === 403);
    if (auth.length) out.push({ severity: 'serious', title: `${auth.length} unauthorised responses (401/403)`, detail: [...new Set(auth.map((n) => `${n.method} ${n.pattern}`))].slice(0, 5).join(' · '), fix: 'Check that the token is attached and not expired.' });
    const c4 = list.filter((n) => n.status >= 400 && n.status < 500 && n.status !== 401 && n.status !== 403);
    if (c4.length) out.push({ severity: 'warning', title: `${c4.length} client errors (4xx)`, detail: [...new Set(c4.map((n) => `${n.status} ${n.method} ${n.pattern}`))].slice(0, 5).join(' · '), fix: 'Compare the request payload against the API contract.' });
    const slow = st.endpoints.filter((e) => e.p95 > 1000);
    if (slow.length) out.push({ severity: 'warning', title: `${slow.length} slow endpoint${slow.length > 1 ? 's' : ''} (p95 over 1 s)`, detail: slow.slice(0, 5).map((e) => `${e.method} ${e.pattern} p95 ${Math.round(e.p95)} ms`).join(' · '), fix: 'Add caching or pagination, or move the work to a background job.' });
    st.duplicates.forEach((e) => out.push({ severity: 'info', title: `Repeated identical calls: ${e.method} ${e.pattern}`, detail: `${e.count} calls, some with the same URL.`, fix: 'Cache or deduplicate the request on the client (for example SWR or React Query).' }));
    const big = list.filter((n) => n.contentSize > 1024 * 1024);
    if (big.length) out.push({ severity: 'info', title: `${big.length} response${big.length > 1 ? 's' : ''} over 1 MB`, detail: big.slice(0, 3).map((n) => `${n.method} ${n.pattern}`).join(' · '), fix: 'Paginate, select fewer fields, or enable compression.' });
    const unenc = list.filter((n) => n.contentSize > 10240 && /json|text|xml|javascript/.test(n.mime) && !n.resHeaders.some((x) => /^content-encoding$/i.test(x.name)));
    if (unenc.length) out.push({ severity: 'info', title: `${unenc.length} uncompressed text response${unenc.length > 1 ? 's' : ''}`, detail: unenc.slice(0, 3).map((n) => `${n.method} ${n.pattern}`).join(' · '), fix: 'Enable gzip or brotli on the server or CDN.' });
    const leaks = list.filter((n) => n.query.some((q) => SECRET_PARAMS.test(q.name) && !/^(code|key)$/i.test(q.name)));
    if (leaks.length) out.push({ severity: 'serious', title: `Secrets in query strings (${leaks.length})`, detail: [...new Set(leaks.flatMap((n) => n.query.filter((q) => SECRET_PARAMS.test(q.name)).map((q) => q.name)))].join(', '), fix: 'Send tokens in headers: query strings end up in logs, history and referrers.' });
    const http = list.filter((n) => /^http:/.test(n.url) && !/^(localhost|127\.|\[::1\])/.test(n.host));
    if (http.length) out.push({ severity: 'serious', title: `${http.length} API calls over plain HTTP`, detail: [...new Set(http.map((n) => n.host))].join(', '), fix: 'Use HTTPS for every API call.' });
    return out;
  }

  // ---------------------------------------------------------------- schema + OpenAPI
  function schemaOf(v, depth = 0) {
    if (v === null) return { nullable: true };
    if (Array.isArray(v)) { const items = v.slice(0, 20).map((x) => schemaOf(x, depth + 1)).reduce((a, b) => merge(a, b), null); return { type: 'array', items: items || {} }; }
    if (typeof v === 'object') { if (depth > 8) return { type: 'object' }; const props = {}; Object.keys(v).forEach((k) => { props[k] = schemaOf(v[k], depth + 1); }); return { type: 'object', properties: props }; }
    if (typeof v === 'number') return { type: Number.isInteger(v) ? 'integer' : 'number' };
    if (typeof v === 'boolean') return { type: 'boolean' };
    const s = { type: 'string' };
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) s.format = 'date-time'; else if (/^\d{4}-\d{2}-\d{2}$/.test(v)) s.format = 'date';
    else if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)) s.format = 'uuid'; else if (/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(v)) s.format = 'email'; else if (/^https?:\/\//.test(v)) s.format = 'uri';
    return s;
  }
  function merge(a, b) {
    if (!a) return b; if (!b) return a;
    if (a.nullable && !a.type) return Object.assign({}, b, { nullable: true });
    if (b.nullable && !b.type) return Object.assign({}, a, { nullable: true });
    if (a.type === 'integer' && b.type === 'number') return b; if (a.type === 'number' && b.type === 'integer') return a;
    if (a.type !== b.type) return { oneOf: [a, b] };
    if (a.type === 'object') { const props = Object.assign({}, a.properties); Object.keys(b.properties || {}).forEach((k) => { props[k] = merge(props[k], b.properties[k]); }); return { type: 'object', properties: props }; }
    if (a.type === 'array') return { type: 'array', items: merge(a.items, b.items) };
    if (a.format !== b.format) { const r = Object.assign({}, a); delete r.format; return r; }
    return a;
  }

  function openapi(list, opts = {}) {
    const api = list.filter((n) => isApi(n) || /json/.test(n.mime));
    const hosts = [...new Set(api.map((n) => n.host))];
    const host = opts.host || hosts[0] || 'api.example.com';
    const scheme = (api.find((n) => n.host === host) || { url: 'https://' }).url.split(':')[0];
    const paths = {};
    api.filter((n) => n.host === host).forEach((n) => {
      const p = n.pattern; const m = n.method.toLowerCase();
      if (!/^(get|post|put|patch|delete|head|options)$/.test(m)) return;
      const names = {}; const segs = p.split('/');
      const tpl = segs.map((seg, i) => {
        const m2 = /^\{(id|uuid|hash|token|key)\}$/.exec(seg); if (!m2) return seg;
        const prev = (segs.slice(0, i).reverse().find((x) => x && !x.startsWith('{')) || 'item').replace(/[^A-Za-z0-9]+(.)/g, (x, c) => c.toUpperCase());
        let nm = prev.replace(/ies$/, 'y').replace(/s$/, '') + (m2[1] === 'id' || m2[1] === 'uuid' ? 'Id' : m2[1].charAt(0).toUpperCase() + m2[1].slice(1));
        while (names[nm]) nm += '2';
        names[nm] = m2[1]; return '{' + nm + '}';
      }).join('/');
      const item = paths[tpl] || (paths[tpl] = {});
      const op = item[m] || (item[m] = { summary: `${n.method} ${tpl}`, operationId: (m + tpl.replace(/\{([^}]+)\}/g, (x, nm) => 'by-' + nm).split(/[^A-Za-z0-9]+/).filter(Boolean).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join('')).replace(/^./, (c) => c.toLowerCase()), parameters: [], responses: {}, _q: {} });
      Object.entries(names).forEach(([nm, k]) => { if (!op.parameters.some((x) => x.name === nm)) op.parameters.push({ name: nm, in: 'path', required: true, schema: { type: k === 'id' ? 'integer' : 'string', ...(k === 'uuid' ? { format: 'uuid' } : {}) } }); });
      n.query.forEach((q) => {
        if (op._q[q.name]) return; op._q[q.name] = true;
        const ty = /^-?\d{1,15}$/.test(q.value) ? 'integer' : /^(true|false)$/.test(q.value) ? 'boolean' : 'string';
        op.parameters.push({ name: q.name, in: 'query', schema: { type: ty }, example: SECRET_PARAMS.test(q.name) ? undefined : ty === 'integer' ? Number(q.value) : ty === 'boolean' ? q.value === 'true' : q.value });
      });
      if (n.body && n.body.text && /json/.test(n.body.mimeType || '')) { try { const sch = schemaOf(maskJson(JSON.parse(n.body.text))); op.requestBody = { required: true, content: { 'application/json': { schema: op.requestBody ? merge(op.requestBody.content['application/json'].schema, sch) : sch } } }; } catch (e) { /* skip */ } }
      const code = String(n.status || 'default');
      const r = op.responses[code] || (op.responses[code] = { description: n.statusText || (n.status >= 400 ? 'Error' : 'OK') });
      if (n.responseText && /json/.test(n.mime)) { try { const sch = schemaOf(JSON.parse(n.responseText)); r.content = { 'application/json': { schema: r.content ? merge(r.content['application/json'].schema, sch) : sch } }; } catch (e) { /* skip */ } }
    });
    Object.values(paths).forEach((item) => Object.values(item).forEach((op) => { delete op._q; if (!op.parameters.length) delete op.parameters; op.parameters && op.parameters.forEach((x) => { if (x.example === undefined) delete x.example; }); }));
    const auth = api.some((n) => n.host === host && n.reqHeaders.some((x) => /^authorization$/i.test(x.name) && /^bearer/i.test(x.value)));
    const key = api.find((n) => n.host === host && n.reqHeaders.some((x) => /^x-api-key$/i.test(x.name)));
    const doc = { openapi: '3.0.3', info: { title: opts.title || host + ' API', version: '1.0.0', description: `Generated by API Recorder from ${api.filter((n) => n.host === host).length} recorded requests. Review before publishing.` }, servers: [{ url: `${scheme}://${host}` }], paths: Object.fromEntries(Object.keys(paths).sort().map((k) => [k, paths[k]])) };
    if (auth || key) {
      doc.components = { securitySchemes: {} }; doc.security = [];
      if (auth) { doc.components.securitySchemes.bearerAuth = { type: 'http', scheme: 'bearer' }; doc.security.push({ bearerAuth: [] }); }
      if (key) { doc.components.securitySchemes.apiKey = { type: 'apiKey', in: 'header', name: 'x-api-key' }; doc.security.push({ apiKey: [] }); }
    }
    return { doc, hosts, yaml: toYaml(doc) };
  }

  function toYaml(v, ind = 0) {
    const pad = '  '.repeat(ind);
    const scalar = (x) => {
      if (x === null || x === undefined) return 'null';
      if (typeof x === 'number' || typeof x === 'boolean') return String(x);
      const s = String(x);
      return s === '' || /^[\s]|[\s]$|^[-?:,[\]{}#&*!|>'"%@`]|: |\s#|^(true|false|null|yes|no|on|off|~)$|^[-+]?(\d|\.\d)/i.test(s) || /[\n\r]/.test(s) ? JSON.stringify(s) : s;
    };
    if (Array.isArray(v)) {
      if (!v.length) return pad + '[]\n';
      return v.map((x) => {
        if (x && typeof x === 'object' && !Array.isArray(x) && Object.keys(x).length) { const inner = toYaml(x, ind + 1); return pad + '- ' + inner.slice(pad.length + 2); }
        return pad + '- ' + (x && typeof x === 'object' ? (Array.isArray(x) ? '[]' : '{}') : scalar(x)) + '\n';
      }).join('');
    }
    if (v && typeof v === 'object') {
      return Object.keys(v).map((k) => {
        const x = v[k]; const key = /^[A-Za-z0-9_./{}$-]+$/.test(k) && !/^\d+$/.test(k) ? k : JSON.stringify(k);
        if (x && typeof x === 'object' && (Array.isArray(x) ? x.length : Object.keys(x).length)) return pad + key + ':\n' + toYaml(x, ind + 1);
        if (x && typeof x === 'object') return pad + key + ': ' + (Array.isArray(x) ? '[]' : '{}') + '\n';
        return pad + key + ': ' + scalar(x) + '\n';
      }).join('');
    }
    return pad + scalar(v) + '\n';
  }

  // ---------------------------------------------------------------- HAR export
  function toHar(list, opts = {}) {
    const mask = !!opts.mask;
    return {
      log: {
        version: '1.2', creator: { name: 'API Recorder', version: opts.version || '1.0.0' },
        entries: list.map((n) => {
          const e = JSON.parse(JSON.stringify(n.raw || {}));
          e.request = e.request || {}; e.response = e.response || {};
          if (n.responseText !== undefined && n.responseText !== null) { e.response.content = Object.assign({}, e.response.content, { text: n.responseText }); delete e.response.content.encoding; }
          if (mask) {
            e.request.url = maskUrl(e.request.url, true);
            e.request.headers = maskHeaders(e.request.headers || [], true).map(({ name, value }) => ({ name, value }));
            e.response.headers = maskHeaders(e.response.headers || [], true).map(({ name, value }) => ({ name, value }));
            e.request.cookies = []; e.response.cookies = [];
            e.request.queryString = (e.request.queryString || []).map((q) => (SECRET_PARAMS.test(q.name) ? { name: q.name, value: 'REDACTED' } : q));
            if (e.request.postData && e.request.postData.text) e.request.postData.text = maskBody(e.request.postData.text, e.request.postData.mimeType, true);
          }
          return e;
        })
      }
    };
  }

  const api = { normalize, pattern, isApi, statusClass, maskHeaders, maskUrl, maskBody, maskJson, secretsIn, generate, LANGS, findRecords, pyLit, stats, insights, schemaOf, mergeSchema: merge, openapi, toYaml, toHar, SECRET_HEADERS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Har = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
