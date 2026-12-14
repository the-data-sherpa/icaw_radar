import { handler as lightning } from "../routes/api/lightning.ts";
import { handler as reports } from "../routes/api/storm-reports.ts";
import { forecastHours } from "../routes/api/hourly.ts";
import {
  alerts as alertFeed,
  diagnostics,
  temperature,
  weatherFeed,
  zones,
} from "./feeds.ts";
import { coverage, selectedIndex } from "./imagery.ts";
import { getRadarFrames } from "./radar-service.ts";

import { handler as alerts } from "../routes/api/alerts/index.ts";
import { handler as polygons } from "../routes/api/alerts/geo.ts";
import { getCurrentConditions } from "./nws-api.ts";
import { alertCache, stationCache, weatherCache } from "./cache.ts";

function equal(value: unknown, expected: unknown) {
  if (value !== expected) throw Error(`Expected ${expected}, got ${value}`);
}
function mock(fetcher: (url: string) => Response) {
  const original = globalThis.fetch;
  globalThis.fetch = (input) => Promise.resolve(fetcher(String(input)));
  return {
    [Symbol.dispose]() {
      globalThis.fetch = original;
      alertCache.clear();
      weatherCache.clear();
      stationCache.clear();
    },
  };
}
const req = new Request("http://localhost/api/alerts");
Deno.test("An upstream failure or malformed response cannot mean zero alerts", async () => {
  let response = new Response("outage", { status: 503 });
  using _mock = mock(() => response.clone());
  for (
    const bad of [
      response,
      Response.json({}),
      Response.json({ features: [{}] }),
    ]
  ) {
    response = bad;
    for (const endpoint of [alerts, polygons]) {
      equal((await endpoint(req)).ok, false);
    }
  }
});
Deno.test("County alerts include both zones, point-independent, even without polygons", async () => {
  using _mock = mock((url) => {
    equal(new URL(url).searchParams.get("area"), "NC");
    return Response.json({
      features: ["NCC097", "NCZ036", "NCC001"].map((id) => ({
        id,
        geometry: null,
        properties: {
          event: "Flood Warning",
          geocode: { UGC: [id] },
          expires: "2099-12-01T00:00:00Z",
        },
      })),
    });
  });
  const res = await alerts(req);
  equal((await res.json()).length, 2);
  equal((await (await polygons(req)).json()).features.length, 0);
});
Deno.test("A missing temperature tries a second station and accepts zero", async () => {
  using _mock = mock((url) => {
    if (url.includes("/points/")) {
      return Response.json({
        properties: { observationStations: "https://api.weather.gov/grid" },
      });
    }
    if (url.endsWith("/grid")) {
      return Response.json({
        features: ["KA", "KB"].map((name) => ({
          properties: { name, stationIdentifier: name },
        })),
      });
    }
    return Response.json({
      properties: {
        timestamp: new Date().toISOString(),
        temperature: { value: url.includes("/KB/") ? 0 : null },
      },
    });
  });
  const data = await getCurrentConditions(35, -80, "C");
  equal(data?.temperature, 0);
  equal(data?.stationName, "KB");
  equal(data?.windSpeed, null);
  equal(data?.humidity, null);
});

Deno.test("County and map checks share a successful snapshot and its verification time", async () => {
  let requests = 0;
  using _mock = mock(() => {
    requests++;
    return Response.json({ features: [] });
  });
  const [a, b] = await Promise.all([alerts(req), polygons(req)]);
  equal(requests, 1);
  equal(Number(a.headers.get("X-Checked-At")) > 0, true);
  equal(a.headers.get("X-Checked-At"), b.headers.get("X-Checked-At"));
  equal((await a.json()).length, 0);
  equal((await b.json()).features.length, 0);
});

Deno.test("A failed refresh retains checked time and unexpired alerts until recovery", async () => {
  const active = { id: "1", event: "Test", expires: "2099-01-01T00:00:00Z" };
  let response = Response.json([active, {
    ...active,
    id: "2",
    expires: "2020-01-01T00:00:00Z",
  }], { headers: { "X-Checked-At": "123456789" } });
  using _mock = mock(() => response);
  await alertFeed.refresh();
  equal(alertFeed.data.value?.length, 1);
  response = new Response("", { status: 503 });
  await alertFeed.refresh();
  equal(alertFeed.checked.value, 123456789);
  equal(alertFeed.failed.value, true);
  equal(alertFeed.data.value?.[0].id, "1");
  response = Response.json([]);
  await alertFeed.refresh();
  equal(alertFeed.failed.value, false);
  equal(alertFeed.data.value?.length, 0);
  equal(diagnostics.value[alertFeed.name].recoveries, 1);
});

Deno.test("Partial and stale observations stay distinct from failed refreshes and real zero", async () => {
  const feed = weatherFeed("test station");
  let reading: number | null = null;
  const observationTime = new Date(Date.now() - 3700000).toISOString();
  using _mock = mock(() =>
    Response.json({
      observationTime,
      temperature: reading,
      temperatureUnit: "°F",
    })
  );
  await feed.refresh();
  equal(temperature(feed.data.value?.temperature), "Temperature unavailable");
  equal(diagnostics.value[feed.name].result, "partial");
  reading = 0;
  await feed.refresh();
  equal(temperature(feed.data.value?.temperature), "0°F");
  equal(diagnostics.value[feed.name].result, "stale");
  equal(diagnostics.value[feed.name].source, observationTime);
});

Deno.test("Forecast hour uses elapsed time through winter, summer, midnight and both time changes", () => {
  for (
    const [instant, expected, next] of [
      ["2026-01-11T19:00Z", "2 PM", "3 PM"],
      ["2026-07-11T19:00Z", "3 PM", "4 PM"],
      ["2026-07-12T03:00Z", "11 PM", "12 AM"],
      ["2026-03-08T06:00Z", "1 AM", "3 AM"],
      ["2026-11-01T05:00Z", "1 AM", "1 AM"],
    ]
  ) {
    const now = Date.parse(instant);
    const [first, second] = forecastHours([
      now / 1000 - 3600,
      now / 1000,
      now / 1000 + 3600,
    ], now + 2940000);
    equal(first.timestamp, now);
    equal(first.isNow, true);
    equal(first.hour, expected);
    equal(second.isNow, false);
    equal(second.hour, next);
    equal(first.day !== second.day, expected === "11 PM");
  }
});
Deno.test("Coverage separates incomplete, failed and delayed tiles from decoded tiles", () => {
  equal(coverage(0, 0, 0), "loading");
  equal(coverage(0, 0, 0, true), "unavailable");
  equal(coverage(0, 4, 0), "unavailable");
  equal(coverage(2, 0, 1), "loading");
  equal(coverage(2, 0, 1, true), "partial");
  equal(coverage(2, 2, 0), "partial");
  equal(coverage(4, 0, 0), "ready");
});
Deno.test("Refresh follows latest and preserves a paused historical time", () => {
  const frames = getRadarFrames();
  const later = frames.map((f) => ({
    ...f,
    timestamp: new Date(Date.parse(f.timestamp) + 300000).toISOString(),
  }));
  equal(selectedIndex([], frames, 0), 0);
  equal(selectedIndex(frames, later, 0), 0);
  equal(selectedIndex(frames, later, 3), 4);
  equal(selectedIndex(frames, later, frames.length - 1), frames.length - 1);
});

Deno.test("Unchanged zone polls keep the interactive source intact, and removal replaces it", async () => {
  const active = { id: "test", event: "Test", expires: "2099-01-01T00:00:00Z" };
  let features = [{
    type: "Feature",
    properties: active,
    geometry: {
      type: "Polygon",
      coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]],
    },
  }];
  using _mock = mock(() =>
    Response.json({ type: "FeatureCollection", features })
  );
  await zones.refresh();
  const first = zones.data.value;
  equal(first?.features.length, 1);
  await zones.refresh();
  equal(zones.data.value === first, true);
  features = [];
  await zones.refresh();
  equal(zones.data.value?.features.length, 0);
});

Deno.test("Unavailable storm report and lightning services cannot report an empty success", async () => {
  using _mock = mock(() => new Response(null, { status: 404 }));
  for (const route of [reports, lightning]) {
    const result = await route(req);
    equal(result.status, 503);
    equal(!!(await result.json()).error, true);
  }
});
