# ICAW Weather Radar

Fresh 2 / Preact weather radar. `/` is the public website; `/overlay` is the
fixed 1920×1080 OBS browser source.

### CARTO basemap key

CARTO requires a free API key for the dark background map and its labels.
Without it, this app displays a map-unavailable message and sends no basemap
tile requests. CARTO can return watermarked PNGs with HTTP 200 to
unauthenticated clients, so status-only checks cannot detect that failure. The
weather radar tiles come from IEM and use a separate service.

1. Request a key at <https://carto.com/basemaps/apikey/>. Restrict it to
   `radar.iredellcallsandweatheralerts.com` and any development or preview sites
   where you need to use it.
2. For local development, copy `.env.example` to `.env.local` and set
   `VITE_CARTO_API_KEY` to the issued key. Restart the development server.
3. The live radar domain is hosted on Deno Deploy. Add `VITE_CARTO_API_KEY` in
   the application's environment variables with the **Build** context selected,
   then rebuild and deploy the updated code. Setting it only in Production or
   Development (runtime) does not update an existing browser bundle. See
   [Deno Deploy environment contexts](https://docs.deno.com/deploy/reference/env_vars_and_contexts/).
4. Refresh the radar after deployment. If old tiles remain, force-refresh the
   browser.

This is a public browser key: visitors can see it in tile requests. Keep the
actual key out of source control and use CARTO's website restrictions. The same
setting authenticates the main radar, regional mini-map, and Leaflet fallback on
both routes. The maps display the required CARTO and OpenStreetMap attribution.

If a key works on the live domain but local tiles return HTTP 403 or a CORS
error, add your local development website to its allowed websites in CARTO. A
key restricted to the production website cannot load tiles from `localhost`.

The repository also includes `netlify.toml`. For a separate Netlify deployment,
provide the same variable with **Builds** scope and rebuild.

### CARTO operating requirements

Reviewed against [CARTO's basemap terms](https://carto.com/legal/basemap-terms/)
(August 26, 2026 version):

- Monitor the 5,000,000-request monthly allowance across all owner keys.
  Background and label tiles both count; opening the regional map adds requests.
- Keep attribution visible, including in screenshots. Do not crop it out.
- No tile proxy, bulk downloads, server cache, or browser cache exceeding 30
  days.
- Allowlist actual development origins; do not fabricate Referer headers.

The implementation uses direct browser requests, the owner's restricted key, and
`cache: "no-store"` for CARTO tiles in both MapLibre and Leaflet. Live responses
advertise a 180-day cache lifetime, so relying on default browser caching would
exceed the terms' limit. The regional map mounts only when requested. The
`Map privacy` link opens a factual CARTO data notice alongside the existing ICAW
policy. Usage totals, account limits, and broader privacy obligations still need
operator review; this repository does not verify them. `/overlay` is unused
(owner confirmed September 23, 2026).

### Radar status and troubleshooting

On the public radar, open **Alerts** to see county bulletins, including ones
without a map outline. **Data status · this tab** shows the most recent checks,
observation times when available, request durations, tile failures and
recoveries. These diagnostics reset on reload and stay in the browser. Use
**Retry** beside an affected feed to check it again.

**Alerts → Radar reliability** keeps the last 30 radar visits in this browser.
Each page that requests radar tiles counts once. The panel separates visits with
tile errors (including preloaded playback frames) from visits where missing or
delayed coverage affected the displayed frame. It shows how many automatic tile
retries succeeded and the ten most recent issues and recoveries. Elapsed tile
times include the retry delay. **Clear radar history** deletes the saved
summaries. If browser storage is unavailable the panel covers only the current
page. Nothing in this history is uploaded.

Both maps retry an affected IEM radar tile once after a short delay for network
errors, timeouts, HTTP 408 or 5xx responses and malformed PNGs. Pending coverage
after 12 seconds is marked delayed. Each request has an 18-second limit. A late
image can restore coverage automatically. Playback waits for a complete frame.
Use **Retry** if images are still missing.

**Check provider** calls `/api/radar/provider` to test one current Statesville
image from the server. The server reuses the result for up to one minute. A
successful check can help narrow a connection problem, but other areas, older
frames or the visitor’s connection may still fail.

Radar times are estimated from the tile service's five-minute offsets. The map
checks whether visible tiles loaded. That check cannot establish the scan time
or tell whether a successfully delivered transparent image is accurate. The
county list and the map share a statewide NWS snapshot. The map draws available
polygons across the state, while the list covers Iredell County.

Run `deno task test` for feed, time, tile and playback regression tests. Run
`deno task check` for formatting, lint, types and responsive CSS scope.

### Satellite lightning

Enable **Lightning** in Layers. The public map and OBS view use the
[NOAA GOES-19 Geostationary Lightning Mapper](https://registry.opendata.aws/noaa-goes/).
Dots represent approximate satellite flash centers, including in-cloud activity.
They do not identify ground impacts. The count covers 100 miles around the
configured center for the last 15 minutes, regardless of map zoom. Colors show
age, and the timestamp gives the last observation interval in Eastern time.

While enabled, the browser requests `/api/lightning` every 30 seconds. The
server shares in-flight reads and caches decoded 20-second files within each
running instance. No API key is required. Missing intervals or a delay over 90
seconds mark the count as partial. The endpoint returns 503 if no recent files
decode or the newest data is over three minutes old. The map labels retained
points as last known and drops them as they age out.

### Usage

Make sure to install Deno:
https://docs.deno.com/runtime/getting_started/installation

Then start the project in development mode:

```
deno task dev
```

This will watch the project directory and restart as necessary.
