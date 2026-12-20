# API Recorder

> A DevTools tab for API work: record every XHR and fetch call, see the waterfall and stats, copy any request as cURL, Python, PowerShell or JavaScript, and generate an OpenAPI spec from real traffic. Secrets are masked by default.

© 2026 Imudaypamu · Source: [github.com/Imudaypamu/api-recorder](https://github.com/Imudaypamu/api-recorder)

**API Recorder** is a Microsoft Edge and Google Chrome extension for data engineers and front-end developers who reverse-engineer, debug or script against web APIs. It adds an **API Recorder** tab to DevTools that shows only the API calls (no images, fonts or scripts). Each call can become code you can run.

![Manifest V3](https://img.shields.io/badge/Manifest-V3-1757ac) ![Edge](https://img.shields.io/badge/Edge-supported-0078d7) ![Chrome](https://img.shields.io/badge/Chrome-supported-4285f4) ![DevTools](https://img.shields.io/badge/UI-DevTools%20panel-6a4ce2)

## Features

### Requests
- Live list of XHR / fetch / JSON calls with status, method, path and host, type, size, time and a **waterfall** coloured by phase (queue, DNS, connect, TLS, send, wait, download).
- Filters: **API only**, status class (2xx / 3xx / errors) and free-text search. Columns are sortable, and ↑ / ↓ move through requests.
- The detail pane has 5 tabs:
  - **Headers**
  - **Payload**: query string, JSON or form body
  - **Response**: syntax-highlighted JSON
  - **Timing**: a breakdown with a hint about where the time went
  - **Code**

### Copy as code
| Language | Notes |
|---|---|
| cURL (bash) | Correct single-quote escaping |
| cURL (cmd) | `curl.exe` with `^` continuations for Windows |
| PowerShell | `Invoke-RestMethod` with a `$headers` hashtable and a here-string body |
| Python requests | `params=`, `headers=`, `json=` / `data=` as Python literals (`True`, `None`) |
| **Python + pandas** | Finds the largest array of records in the response and writes `pd.json_normalize(data["data"])` |
| fetch / axios / HTTPie | Ready to paste |

Noise headers (`sec-*`, `user-agent`, `accept-encoding`, pseudo-headers) are left out. Every generated snippet is syntax-checked in the test suite.

### Secret masking (on by default)
`Authorization`, `Cookie`, `x-api-key`, AWS security tokens, `api_key` / `token` / `signature` query parameters, and `password` / `secret` / `token` fields in JSON and form bodies are shown as `<redacted>`. Masking applies in the view, the code snippets and the exported HAR. Untick **Mask secrets** when you need the real values.

### Endpoints dashboard
- Requests are grouped by **endpoint pattern**: `/v1/jobs/8d3e…/runs/42` becomes `/v1/jobs/{uuid}/runs/{id}`.
- For each pattern: calls, errors, p50 / p95 / max latency, data and status codes.
- Also shows a status-code donut, requests per host and the slowest requests.

### Insights
Server errors, 401/403, other 4xx, slow endpoints (p95 over 1 s), repeated identical calls (polling or a missing cache), responses over 1 MB, uncompressed text responses, **secrets in query strings** and API calls over plain HTTP.

### OpenAPI 3 from traffic
Pick a host and get an OpenAPI 3.0 document (YAML or JSON). It includes:
- paths with typed path parameters (`{pipelineId}`, `{jobId}` with `format: uuid`)
- query parameters with examples (never secret values)
- request-body and response schemas inferred from every sample, with formats such as `date-time`, `uuid`, `email` and `uri`
- bearer / API-key security schemes

### HAR in and out
- **Export HAR** saves the visible requests, masked when masking is on.
- **Import HAR** (or drag a `.har` file in) opens HAR files from any browser or tool. The toolbar button opens the same viewer in a tab, without DevTools.

## Using it

1. Open DevTools (**F12**) on any page and choose the **API Recorder** tab. It may be under the `»` overflow menu.
2. Use the page. API calls appear as they finish. Calls made before the tab opened can be loaded with **Load what DevTools already captured** (without response bodies).
3. Click a request, then **Code**, and pick a language.
4. Switch to **Endpoints**, **Insights** or **OpenAPI** for the overview.

**Load demo traffic** in the empty panel shows everything on a made-up data-platform API.

## Privacy

- Permission: `storage` only (it remembers your toggles). DevTools panels get network data from the DevTools API itself, so the extension needs no host permissions.
- Nothing is sent anywhere. Recorded traffic stays in the DevTools panel's memory and is gone when DevTools closes, unless you export it.

## Development

```bash
node test/run.js        # unit tests for lib/har.js
```

<!-- common:start -->
## Installation

Works in **Microsoft Edge** and **Google Chrome** (Manifest V3, version 114 or newer) and other Chromium browsers.

**From a release**

1. Download `api-recorder-x.y.z.zip` from the [Releases](https://github.com/Imudaypamu/api-recorder/releases) page and unzip it.
2. Open `edge://extensions` (Edge) or `chrome://extensions` (Chrome).
3. Turn on **Developer mode**, click **Load unpacked**, and pick the unzipped folder.
4. Pin the extension from the puzzle-piece menu so its icon stays in the toolbar.

**From source**

```bash
git clone https://github.com/Imudaypamu/api-recorder.git
```
Then use **Load unpacked** on the cloned folder. After you edit a file, click the reload icon on the extension's card.

## Development

| Task | Command |
|---|---|
| Run unit tests | `node test/run.js` |
| Build the store / release zip | `python scripts/package.py` → `dist/api-recorder-<version>.zip` |
| Debug | `edge://extensions` → the extension's card → **Inspect views** (service worker or page) |

Plain JavaScript with **no dependencies, no build step and no remote code**. Everything runs locally in your browser, and nothing is sent anywhere.

```
manifest.json   # Manifest V3
background.js   # service worker
lib/            # logic with no browser APIs (unit-tested in Node)
shared/         # UI kit: ui.css, charts.js (SVG charts), theme.js (light/dark)
icons/          # 16, 32, 48 and 128 px icons
test/           # zero-dependency unit tests
```

## Branching model

| Branch | Purpose |
|---|---|
| `main` | Stable, released code. Every release is tagged. |
| `develop` | Integration branch. Feature branches merge here first. |
| `release` | Release staging: version bump, changelog and final checks before merging into `main`. |

Workflow: `feature/*` → `develop` → `release` → `main` (tagged `vX.Y.Z`).

## License

[MIT](LICENSE) · © 2026 Imudaypamu · Source: [github.com/Imudaypamu/api-recorder](https://github.com/Imudaypamu/api-recorder)
<!-- common:end -->
