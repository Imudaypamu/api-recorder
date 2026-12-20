# Changelog

## 1.0.1 — 2026-12-20

- Credits: the extension's pages, README and manifest now show © 2026 Imudaypamu with a link to the source on GitHub. No feature changes.

## 1.0.0

- First release: an **API Recorder** tab in DevTools that records XHR and fetch calls, plus a standalone HAR viewer from the toolbar button.
- Request list with status, method, path, type, size, time and a colour-coded waterfall; filters for API-only, status class and text; sortable columns; keyboard navigation.
- Detail pane: headers, query and body, syntax-highlighted JSON response, timing breakdown, and code.
- Code generation: cURL (bash and cmd), PowerShell, Python requests, Python + pandas (finds the records array for `json_normalize`), fetch, axios, HTTPie.
- Secret masking on by default: Authorization, cookies, API keys, tokens in query strings, passwords in bodies.
- Endpoints dashboard: endpoint patterns (`/jobs/{uuid}`), p50/p95/max, errors, status donut, hosts, slowest requests.
- Insights: server errors, 401/403, 4xx, slow endpoints, repeated identical calls, large or uncompressed responses, secrets in query strings, plain HTTP.
- OpenAPI 3 generation (YAML or JSON) with inferred schemas, path and query parameters and security schemes.
- HAR import (file or drag and drop) and export with masking.
