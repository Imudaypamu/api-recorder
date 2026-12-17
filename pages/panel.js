/* API Recorder - DevTools panel and standalone HAR viewer. */
(function () {
  'use strict';
  const { h, clear, btn, toast, copy, segmented, kpis, card, findingsList, table, fmt } = window.UI;
  const C = window.Charts;
  const H = window.Har;
  const app = document.getElementById('app');
  const qs = new URLSearchParams(location.search);
  const DEMO = qs.get('demo');
  const DEVTOOLS = !!(window.chrome && chrome.devtools && chrome.devtools.network);
  const MAX = 3000;

  const st = { all: [], recording: true, preserve: false, apiOnly: true, status: 'all', query: '', mask: true, view: 'requests', sel: null, dtab: 'headers', lang: 'curl', host: null, sort: null };
  const STATUS_OPTS = [{ value: 'all', label: 'All' }, { value: '2xx', label: '2xx' }, { value: '3xx', label: '3xx' }, { value: 'err', label: 'Errors' }];
  const TIMING_COLORS = { blocked: '#9aa3ad', dns: '#14a3a3', connect: '#f2a600', ssl: '#a35ce0', send: '#257de0', wait: '#00a36c', receive: '#1757ac' };

  // ---------------------------------------------------------------- settings
  try { chrome.storage.local.get(['ar:settings']).then((r) => { const s = r['ar:settings']; if (s) { ['preserve', 'apiOnly', 'mask', 'lang'].forEach((k) => { if (s[k] !== undefined) st[k] = s[k]; }); render(); } }).catch(() => {}); } catch (e) { /* not in extension */ }
  const save = () => { try { chrome.storage.local.set({ 'ar:settings': { preserve: st.preserve, apiOnly: st.apiOnly, mask: st.mask, lang: st.lang } }); } catch (e) { /* ignore */ } };

  // ---------------------------------------------------------------- data
  function add(entry, getContent) {
    const n = H.normalize(entry, st.all.length);
    if (getContent) {
      n.getContent = getContent;
      if (H.isApi(n) && n.contentSize < 2 * 1024 * 1024) loadBody(n);
    }
    st.all.push(n);
    if (st.all.length > MAX) st.all.splice(0, st.all.length - MAX);
    scheduleRender();
  }
  function loadBody(n) {
    if (n.responseText !== undefined || !n.getContent) return Promise.resolve(n.responseText);
    return new Promise((res) => {
      try {
        n.getContent((content, encoding) => {
          n.responseText = content === null || content === undefined ? null : encoding === 'base64' ? (/json|text|xml|javascript/.test(n.mime) ? decodeB64(content) : null) : content;
          res(n.responseText);
        });
      } catch (e) { n.responseText = null; res(null); }
    });
  }
  function decodeB64(s) { try { return new TextDecoder().decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0))); } catch (e) { return null; } }
  function loadHar(har, label) {
    const entries = (har && har.log && har.log.entries) || [];
    if (!entries.length) { toast('No entries in that HAR file'); return; }
    st.all = []; st.sel = null;
    entries.forEach((e) => add(e));
    st.source = label; render();
    toast(`Loaded ${entries.length} requests`);
  }
  function visible() {
    const q = st.query.toLowerCase();
    return st.all.filter((n) => (!st.apiOnly || H.isApi(n))
      && (st.status === 'all' || (st.status === 'err' ? (!n.status || n.status >= 400) : H.statusClass(n.status) === st.status))
      && (!q || (n.method + ' ' + n.url + ' ' + n.status).toLowerCase().includes(q)));
  }

  let pending = false;
  function scheduleRender() { if (pending) return; pending = true; requestAnimationFrame(() => { pending = false; render(); }); }

  // ---------------------------------------------------------------- helpers
  const method = (m) => h('span', { class: 'm ' + (['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(m) ? m : 'OTHER') }, m);
  const statusColor = (s) => (!s || s >= 500 ? 'var(--critical)' : s >= 400 ? 'var(--serious)' : s >= 300 ? 'var(--warning)' : 'var(--good)');
  function download(name, text, type) {
    const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: type || 'application/json' })), download: name });
    document.body.appendChild(a); a.click(); a.remove();
  }
  function jsonTree(text) {
    let v; try { v = JSON.parse(text); } catch (e) { return h('pre', { class: 'code' }, text); }
    const pre = h('pre', { class: 'code jt' });
    const pretty = JSON.stringify(v, null, 2);
    if (pretty.length > 400000) { pre.textContent = pretty; return pre; }
    // light syntax colouring
    const re = /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false)\b|\bnull\b|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g;
    let last = 0; let m;
    while ((m = re.exec(pretty))) {
      if (m.index > last) pre.appendChild(document.createTextNode(pretty.slice(last, m.index)));
      const cls = m[1] ? (m[2] ? 'k' : 's') : m[3] ? 'b' : m[4] ? 'n' : 'z';
      pre.appendChild(h('span', { class: cls }, m[1] || m[0]));
      if (m[2]) pre.appendChild(document.createTextNode(m[2]));
      last = re.lastIndex;
    }
    pre.appendChild(document.createTextNode(pretty.slice(last)));
    return pre;
  }
  function kv(list, mask) {
    if (!list.length) return h('div', { class: 'muted' }, 'None');
    const shown = H.maskHeaders(list, mask);
    return h('div', { class: 'kvs' }, shown.map((x) => [h('div', { class: 'k' }, x.name), h('div', { class: x.masked ? 'masked' : '' }, x.value)]));
  }

  // ---------------------------------------------------------------- render
  function render() {
    const scroll = app.querySelector('.list, .page'); const top = scroll ? scroll.scrollTop : 0;
    const typing = document.activeElement && document.activeElement.classList && document.activeElement.classList.contains('search');
    clear(app);
    app.appendChild(toolbar());
    const list = visible();
    const s = H.stats(list); const ins = st.all.length ? H.insights(list) : [];
    app.appendChild(h('div', { class: 'views' }, [['requests', 'Requests', list.length], ['endpoints', 'Endpoints', s.endpoints.length], ['insights', 'Insights', ins.length], ['openapi', 'OpenAPI']].map(([id, label, c]) =>
      h('button', { class: st.view === id ? 'on' : '', onclick: () => { st.view = id; render(); } }, label, c !== undefined ? h('span', { class: 'c' + (id === 'insights' && ins.some((i) => i.severity === 'critical' || i.severity === 'serious') ? ' bad' : '') }, String(c)) : null))));
    if (!st.all.length) { app.appendChild(emptyState()); return; }
    if (st.view === 'requests') app.appendChild(requestsView(list));
    else {
      const page = h('div', { class: 'page' }); app.appendChild(page);
      if (st.view === 'endpoints') endpointsView(page, list, s);
      else if (st.view === 'insights') insightsView(page, list, ins);
      else openapiView(page, list);
    }
    app.appendChild(h('div', { class: 'foot' },
      h('span', null, h('b', null, fmt.num(list.length)), ' of ', fmt.num(st.all.length), ' requests'),
      h('span', null, h('b', null, fmt.bytes(s.bytes)), ' transferred'),
      h('span', null, 'p50 ', h('b', null, fmt.ms(s.p50)), ' · p95 ', h('b', null, fmt.ms(s.p95))),
      h('span', null, h('b', null, String(s.errors)), ' errors'),
      st.source ? h('span', null, 'Source: ', h('b', null, st.source)) : null));
    const ns = app.querySelector('.list, .page'); if (ns) ns.scrollTop = top;
    if (typing) { const el = app.querySelector('.input.search'); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }
  }

  function toolbar() {
    const search = h('input', { class: 'input search', type: 'search', placeholder: 'Filter URL, method, status…', value: st.query, oninput: (e) => { st.query = e.target.value; clearTimeout(search._t); search._t = setTimeout(render, 150); } });
    const file = h('input', { type: 'file', accept: '.har,.json,application/json', style: { display: 'none' }, onchange: (e) => readFile(e.target.files[0]) });
    const chk = (label, key, title) => h('label', { class: 'chk', title }, h('input', { type: 'checkbox', checked: st[key], onchange: (e) => { st[key] = e.target.checked; save(); render(); } }), label);
    return h('div', { class: 'bar' },
      h('div', { class: 'brand' }, h('i', null, 'AR'), 'API Recorder'),
      DEVTOOLS ? h('button', { class: 'rec' + (st.recording ? ' on' : ''), title: st.recording ? 'Recording: click to pause' : 'Paused: click to record', onclick: () => { st.recording = !st.recording; render(); } }, h('i')) : null,
      btn('Clear', () => { st.all = []; st.sel = null; st.source = null; render(); }, { sm: true, title: 'Clear the list' }),
      DEVTOOLS ? chk('Preserve log', 'preserve', 'Keep requests across page navigations') : null,
      chk('API only', 'apiOnly', 'Show only XHR / fetch / JSON requests'),
      chk('Mask secrets', 'mask', 'Hide tokens, API keys, cookies and passwords in the view, code and exports'),
      h('span', { class: 'sep' }),
      segmented(STATUS_OPTS, st.status, (v) => { st.status = v; render(); }),
      search,
      h('span', { class: 'grow' }),
      file,
      btn('Import HAR', () => file.click(), { sm: true }),
      btn('Export HAR', exportHar, { sm: true, kind: 'primary', disabled: !st.all.length, title: 'Save the visible requests as a HAR file (secrets masked when "Mask secrets" is on)' }));
  }

  function emptyState() {
    return h('div', { class: 'main' }, h('div', { class: 'empty-state' }, h('div', { class: 'big' }, DEVTOOLS ? (st.recording ? '⏺' : '⏸') : '📂'),
      h('h3', null, DEVTOOLS ? (st.recording ? 'Recording API calls…' : 'Recording paused') : 'HAR viewer'),
      DEVTOOLS ? h('p', null, 'Use the page, or reload it, and every XHR and fetch call appears here with its timing, headers, payload and response.')
        : h('div', null, h('p', null, 'Drop a .har file here, or click Import HAR. To record live traffic:'), h('ol', null, h('li', null, 'Open DevTools on any page (F12)'), h('li', null, 'Choose the API Recorder tab'), h('li', null, 'Use the page'))),
      h('div', { class: 'row', style: { justifyContent: 'center', gap: '8px', marginTop: '12px' } },
        btn('Load demo traffic', () => loadHar(window.ApiDemo.demoHar(), 'demo'), { kind: 'primary' }),
        DEVTOOLS ? btn('Load what DevTools already captured', backfill) : null)));
  }

  // ---------------------------------------------------------------- requests
  function requestsView(list) {
    const main = h('div', { class: 'main' });
    const wrap = h('div', { class: 'list' }); main.appendChild(wrap);
    const t0 = list.length ? Math.min(...list.map((n) => n.started)) : 0;
    const t1 = list.length ? Math.max(...list.map((n) => n.started + n.time)) : 1;
    const span = Math.max(1, t1 - t0);
    let rows = list;
    if (st.sort) { const { k, d } = st.sort; rows = [...list].sort((a, b) => { const va = a[k]; const vb = b[k]; const r = typeof va === 'number' ? va - vb : String(va).localeCompare(String(vb)); return d * r; }); }
    const th = (label, k, w, cls) => h('th', { style: { width: w }, class: cls || '', onclick: () => { st.sort = st.sort && st.sort.k === k ? (st.sort.d === 1 ? { k, d: -1 } : null) : { k, d: 1 }; render(); } }, label, st.sort && st.sort.k === k ? (st.sort.d === 1 ? ' ▲' : ' ▼') : '');
    const tbody = h('tbody');
    rows.forEach((n) => {
      const wf = h('div', { class: 'wf' }, h('span', { style: { left: ((n.started - t0) / span) * 100 + '%', width: Math.max(0.3, (n.time / span) * 100) + '%' } },
        ...['blocked', 'dns', 'connect', 'ssl', 'send', 'wait', 'receive'].filter((k) => n.timings[k] > 0).map((k) => h('b', { style: { flex: n.timings[k], background: TIMING_COLORS[k] } }))));
      tbody.appendChild(h('tr', { class: (st.sel === n ? 'sel ' : '') + (!n.status || n.status >= 400 ? 'err' : ''), onclick: () => { st.sel = n; render(); } },
        h('td', { class: 'st' }, h('span', { style: { color: statusColor(n.status) } }, '● '), n.status || 'failed'),
        h('td', null, method(n.method)),
        h('td', { class: 'p', title: n.url }, n.path + (n.search ? n.search : ''), h('small', null, n.host)),
        h('td', null, n.type),
        h('td', { class: 'n' }, fmt.bytes(n.size)),
        h('td', { class: 'n' }, fmt.ms(n.time)),
        h('td', null, wf)));
    });
    wrap.appendChild(h('table', null, h('thead', null, h('tr', null, th('Status', 'status', '72px'), th('Method', 'method', '78px'), th('Path', 'path', 'auto'), th('Type', 'type', '62px'), th('Size', 'size', '74px', 'n'), th('Time', 'time', '70px', 'n'), th('Waterfall', 'started', '22%'))), tbody));
    if (!rows.length) wrap.appendChild(h('div', { class: 'muted', style: { padding: '24px', textAlign: 'center' } }, st.apiOnly && st.all.length ? 'No API calls match. Untick "API only" to see every request.' : 'No requests match the filter.'));
    if (st.sel && st.all.includes(st.sel)) main.appendChild(detail(st.sel));
    return main;
  }

  function detail(n) {
    const pane = h('div', { class: 'detail' });
    pane.appendChild(h('div', { class: 'dh' }, method(n.method), h('b', { style: { color: statusColor(n.status) } }, String(n.status || 'failed')), h('span', { class: 'u', title: n.url }, H.maskUrl(n.url, st.mask)),
      btn('Copy URL', () => copy(H.maskUrl(n.url, st.mask)), { sm: true }), btn('✕', () => { st.sel = null; render(); }, { sm: true, title: 'Close' })));
    const tabsEl = h('div', { class: 'dt' }); const body = h('div', { class: 'db' });
    const items = [['headers', 'Headers'], ['payload', 'Payload'], ['response', 'Response'], ['timing', 'Timing'], ['code', 'Code']];
    items.forEach(([id, label]) => tabsEl.appendChild(h('button', { class: st.dtab === id ? 'on' : '', onclick: () => { st.dtab = id; render(); } }, label)));
    pane.append(tabsEl, body);
    const sec = (title, tools) => h('h5', { class: 'sh' }, title, h('span', { class: 'grow' }), tools || null);
    const found = H.secretsIn(n);
    if (st.dtab === 'headers') {
      body.appendChild(sec('General'));
      body.appendChild(kv([{ name: 'Request URL', value: H.maskUrl(n.url, st.mask) }, { name: 'Method', value: n.method }, { name: 'Status', value: `${n.status} ${n.statusText}` }, { name: 'Type', value: n.type }, { name: 'Protocol', value: n.httpVersion || '–' }, { name: 'Remote address', value: n.server || '–' }], false));
      if (found.length) body.appendChild(h('div', { class: 'secrets' }, `🔐 Sensitive values: ${found.join(', ')}. ${st.mask ? 'Masked in this view, code and exports.' : 'Masking is OFF.'}`));
      body.appendChild(sec(`Response headers (${n.resHeaders.length})`)); body.appendChild(kv(n.resHeaders, st.mask));
      body.appendChild(sec(`Request headers (${n.reqHeaders.length})`)); body.appendChild(kv(n.reqHeaders, st.mask));
    } else if (st.dtab === 'payload') {
      if (n.query.length) { body.appendChild(sec(`Query string (${n.query.length})`)); body.appendChild(kv(n.query.map((q) => ({ name: q.name, value: st.mask && /^(api[_-]?key|apikey|token|access[_-]?token|secret|password|sig|signature|x-amz-signature|x-amz-credential|x-amz-security-token)$/i.test(q.name) ? 'REDACTED' : q.value })), false)); }
      if (n.body && n.body.text) {
        const text = H.maskBody(n.body.text, n.body.mimeType, st.mask);
        body.appendChild(sec('Request body · ' + (n.body.mimeType || 'unknown type'), btn('Copy', () => copy(text), { sm: true })));
        if (/x-www-form-urlencoded/.test(n.body.mimeType || '')) body.appendChild(kv([...new URLSearchParams(text)].map(([name, value]) => ({ name, value })), false));
        else body.appendChild(/json/.test(n.body.mimeType || '') ? jsonTree(text) : h('pre', { class: 'code' }, text));
      }
      if (!n.query.length && !(n.body && n.body.text)) body.appendChild(h('div', { class: 'muted' }, 'No query string or request body.'));
    } else if (st.dtab === 'response') {
      const show = (text) => {
        clear(body);
        if (text === undefined || text === null) { body.appendChild(h('div', { class: 'muted' }, n.getContent ? 'The response body is not available (binary, redirected or evicted).' : 'The response body was not captured. Bodies are captured for requests recorded while the panel is open.')); return; }
        if (!text) { body.appendChild(h('div', { class: 'muted' }, 'Empty response body.')); return; }
        let records = null; try { records = /json/.test(n.mime) ? H.findRecords(JSON.parse(text)) : null; } catch (e) { records = null; }
        body.appendChild(sec(`${n.mime || 'body'} · ${fmt.bytes(text.length)}`, h('span', { class: 'row', style: { gap: '6px' } }, btn('Copy', () => copy(text), { sm: true }), btn('Save', () => download('response.' + (/json/.test(n.mime) ? 'json' : 'txt'), text), { sm: true }))));
        if (records && records.n > 1) body.appendChild(h('div', { class: 'secrets', style: { background: 'var(--accent-soft)' } }, `📊 ${records.n} records at ${records.path.length ? records.path.join('.') : 'the root'}.`, ' ', h('a', { href: '#', onclick: (e) => { e.preventDefault(); st.dtab = 'code'; st.lang = 'pandas'; render(); } }, 'Get them into a pandas DataFrame →')));
        body.appendChild(/json/.test(n.mime) || /^\s*[{[]/.test(text) ? jsonTree(text) : h('pre', { class: 'code' }, text.length > 300000 ? text.slice(0, 300000) + '\n… truncated' : text));
      };
      body.appendChild(h('div', { class: 'muted' }, 'Loading…'));
      loadBody(n).then(show);
    } else if (st.dtab === 'timing') {
      const parts = ['blocked', 'dns', 'connect', 'ssl', 'send', 'wait', 'receive'];
      const total = Math.max(1, parts.reduce((a, k) => a + n.timings[k], 0)); let acc = 0;
      const labels = { blocked: 'Queued / blocked', dns: 'DNS lookup', connect: 'TCP connect', ssl: 'TLS handshake', send: 'Request sent', wait: 'Waiting (TTFB)', receive: 'Content download' };
      body.appendChild(sec(`Total ${fmt.ms(n.time)} · started ${new Date(n.started).toLocaleTimeString()}`));
      body.appendChild(h('div', { class: 'timing' }, parts.map((k) => { const left = acc / total * 100; acc += n.timings[k]; return [h('span', null, labels[k]), h('div', { class: 'tr' }, h('i', { style: { left: left + '%', width: Math.max(n.timings[k] ? 0.6 : 0, n.timings[k] / total * 100) + '%', background: TIMING_COLORS[k] } })), h('span', { class: 'v' }, n.timings[k] ? fmt.ms(n.timings[k]) : '–')]; })));
      const share = n.timings.wait / total;
      body.appendChild(h('p', { class: 'muted mt-16' }, share > 0.6 ? `Most of the time (${Math.round(share * 100)}%) is the server working: look at the backend, query or cache.` : n.timings.receive / total > 0.4 ? 'A large share of time is downloading the body: compress or paginate the response.' : 'Time is spread across network phases.'));
    } else {
      const sel = h('select', { class: 'input', style: { width: 'auto' }, onchange: (e) => { st.lang = e.target.value; save(); render(); } }, H.LANGS.map(([v, l]) => h('option', { value: v, selected: v === st.lang }, l)));
      const out = h('pre', { class: 'code' });
      const draw = () => { out.textContent = H.generate(n, st.lang, { mask: st.mask }); };
      body.appendChild(sec('Code snippet', h('span', { class: 'row', style: { gap: '6px' } }, sel, btn('Copy', () => copy(out.textContent), { sm: true, kind: 'primary' }))));
      if (st.mask && found.length) body.appendChild(h('div', { class: 'secrets' }, '🔐 Secrets are replaced with <redacted>. Untick "Mask secrets" to copy the real values.'));
      body.appendChild(out);
      if (st.lang === 'pandas' && n.responseText === undefined && n.getContent) loadBody(n).then(draw);
      draw();
    }
    return pane;
  }

  // ---------------------------------------------------------------- endpoints
  function endpointsView(page, list, s) {
    page.appendChild(kpis([
      { label: 'Requests', value: fmt.num(s.count) },
      { label: 'Endpoints', value: fmt.num(s.endpoints.length) },
      { label: 'Errors', value: fmt.num(s.errors), status: s.errors ? 'critical' : 'good' },
      { label: 'p50 latency', value: fmt.ms(s.p50) },
      { label: 'p95 latency', value: fmt.ms(s.p95), status: s.p95 > 1000 ? 'warning' : '' },
      { label: 'Transferred', value: fmt.bytes(s.bytes) }]));
    const order = ['2xx', '3xx', '4xx', '5xx', 'failed', '1xx']; const colors = { '2xx': 'var(--good)', '3xx': 'var(--warning)', '4xx': 'var(--serious)', '5xx': 'var(--critical)', failed: 'var(--ink-3)', '1xx': 'var(--info)' };
    const grid = h('div', { class: 'grid mt-16' }); page.appendChild(grid);
    grid.appendChild(card('Status codes', C.donut(order.filter((k) => s.byStatus[k]).map((k) => ({ label: k, value: s.byStatus[k], color: colors[k] })), { center: fmt.num(s.count), centerLabel: 'requests' }), { span: 4 }));
    grid.appendChild(card('Hosts', C.hbars(s.hosts.map((x) => ({ label: x.host, value: x.count, extra: [{ k: 'Data', v: fmt.bytes(x.bytes) }] })), { valueLabel: 'Requests', labelWidth: '180px' }), { span: 4 }));
    grid.appendChild(card('Slowest requests', C.hbars(s.slowest.map((n) => ({ label: `${n.method} ${n.pattern}`, value: n.time, status: n.time > 1000 ? 'warning' : undefined })), { fmt: fmt.ms, valueLabel: 'Time', labelWidth: '180px', onClick: (d, i) => { st.sel = s.slowest[i]; st.view = 'requests'; render(); } }), { span: 4 }));
    grid.appendChild(card('Endpoints', table(s.endpoints, [
      { key: 'method', label: 'Method', render: (r) => method(r.method), width: '80px' },
      { key: 'pattern', label: 'Endpoint', render: (r) => h('span', { class: 'mono', title: r.host + r.pattern }, r.pattern, h('span', { class: 'subtle', style: { marginLeft: '6px' } }, r.host)) },
      { key: 'count', label: 'Calls', num: true, bar: { color: 'var(--s1)' } },
      { key: 'errors', label: 'Errors', num: true, fmt: (v) => (v ? String(v) : '–') },
      { key: 'p50', label: 'p50', num: true, fmt: fmt.ms },
      { key: 'p95', label: 'p95', num: true, fmt: fmt.ms },
      { key: 'max', label: 'Max', num: true, fmt: fmt.ms },
      { key: 'bytes', label: 'Data', num: true, fmt: fmt.bytes },
      { key: 'statuses', label: 'Statuses', sortable: false, render: (r) => Object.entries(r.statuses).map(([k, v]) => h('span', { style: { color: statusColor(+k), marginRight: '6px' } }, `${k}×${v}`)) }
    ], { sort: { key: 'count', dir: 'desc' }, placeholder: 'Filter endpoints…', onRowClick: (r) => { st.sel = r.sample; st.view = 'requests'; render(); } }), { span: 12, flush: true }));
  }

  // ---------------------------------------------------------------- insights
  function insightsView(page, list, ins) {
    const secrets = new Map();
    list.forEach((n) => H.secretsIn(n).forEach((x) => secrets.set(x, (secrets.get(x) || 0) + 1)));
    if (secrets.size) page.appendChild(card('Sensitive values seen', h('div', { class: 'row', style: { flexWrap: 'wrap', gap: '6px' } }, [...secrets.entries()].map(([k, v]) => h('span', { class: 'pill mono' }, `${k} ×${v}`))),
      { hint: st.mask ? 'masked in code and exports' : 'masking is OFF' }));
    page.appendChild(h('div', { class: 'mt-16' }, findingsList(ins, { emptyTitle: 'No problems found', emptyText: 'No errors, slow endpoints, repeated calls or leaked secrets in the visible requests.' })));
  }

  // ---------------------------------------------------------------- OpenAPI
  async function openapiView(page, list) {
    const api = list.filter((n) => H.isApi(n));
    const hosts = [...new Set(api.map((n) => n.host))];
    if (!hosts.length) { page.appendChild(h('div', { class: 'muted' }, 'No API calls to describe.')); return; }
    if (!hosts.includes(st.host)) st.host = hosts[0];
    const out = h('pre', { class: 'code' }, 'Collecting response bodies…');
    const sel = h('select', { class: 'input', style: { width: 'auto' }, onchange: (e) => { st.host = e.target.value; render(); } }, hosts.map((x) => h('option', { value: x, selected: x === st.host }, x)));
    let fmtSel = 'yaml'; let doc = null;
    const draw = () => { out.textContent = fmtSel === 'yaml' ? doc.yaml : JSON.stringify(doc.doc, null, 2); };
    page.appendChild(h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap', alignItems: 'center' } }, h('b', null, 'OpenAPI 3 for'), sel,
      segmented([{ value: 'yaml', label: 'YAML' }, { value: 'json', label: 'JSON' }], fmtSel, (v) => { fmtSel = v; if (doc) draw(); }),
      h('span', { style: { flex: 1 } }),
      btn('Copy', () => copy(out.textContent), { sm: true, kind: 'primary' }),
      btn('Download', () => download('openapi.' + fmtSel, out.textContent, 'text/plain'), { sm: true })));
    page.appendChild(h('p', { class: 'subtle', style: { fontSize: '11.5px' } }, 'Paths, path and query parameters, request bodies and response schemas are inferred from the recorded traffic. Numeric ids, UUIDs and hashes become path parameters. Secret values are never included as examples.'));
    page.appendChild(out);
    await Promise.all(api.filter((n) => n.host === st.host).slice(0, 300).map(loadBody));
    doc = H.openapi(list, { host: st.host });
    draw();
  }

  // ---------------------------------------------------------------- import / export
  function exportHar() {
    const har = H.toHar(visible(), { mask: st.mask, version: chrome.runtime && chrome.runtime.getManifest ? chrome.runtime.getManifest().version : '1.0.0' });
    download(`api-recorder-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.har`, JSON.stringify(har, null, 2));
    toast(st.mask ? 'HAR exported with secrets masked' : 'HAR exported (secrets NOT masked)');
  }
  function readFile(f) {
    if (!f) return;
    const r = new FileReader();
    r.onload = () => { try { loadHar(JSON.parse(r.result), f.name); } catch (e) { toast('Not a valid HAR/JSON file'); } };
    r.readAsText(f);
  }
  function backfill() {
    chrome.devtools.network.getHAR((har) => { (har.entries || []).forEach((e) => add(e)); if (!(har.entries || []).length) toast('Nothing captured yet: reload the page'); render(); });
  }

  let dragDepth = 0; let hint = null;
  document.addEventListener('dragenter', (e) => { e.preventDefault(); dragDepth++; if (!hint) { hint = h('div', { class: 'drop-hint' }, 'Drop a .har file'); document.body.appendChild(hint); } });
  document.addEventListener('dragleave', () => { dragDepth--; if (dragDepth <= 0 && hint) { hint.remove(); hint = null; dragDepth = 0; } });
  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('drop', (e) => { e.preventDefault(); dragDepth = 0; if (hint) { hint.remove(); hint = null; } readFile(e.dataTransfer.files[0]); });
  document.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    if (e.key === 'Escape' && st.sel) { st.sel = null; render(); }
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && st.view === 'requests') {
      const l = visible(); if (!l.length) return; const i = l.indexOf(st.sel);
      st.sel = l[Math.max(0, Math.min(l.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]; render(); e.preventDefault();
    }
  });

  // ---------------------------------------------------------------- wire up
  if (DEVTOOLS) {
    if (chrome.devtools.panels.themeName === 'dark') document.body.classList.add('dark');
    chrome.devtools.network.onRequestFinished.addListener((req) => { if (st.recording) add(req, req.getContent ? req.getContent.bind(req) : null); });
    chrome.devtools.network.onNavigated.addListener(() => { if (!st.preserve) { st.all = []; st.sel = null; render(); } });
    backfill();
  }
  window.APIRecorder = { add, loadHar, state: st };
  render();
  if (DEMO) loadHar(window.ApiDemo.demoHar(), 'demo');
})();
