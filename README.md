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
operator review; this code review does not verify them. `/overlay` is unused
(owner confirmed September 23, 2026).

### Usage

Make sure to install Deno:
https://docs.deno.com/runtime/getting_started/installation

Then start the project in development mode:

```
deno task dev
```

This will watch the project directory and restart as necessary.
