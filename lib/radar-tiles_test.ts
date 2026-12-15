import { audioAlerts } from "./audio-alerts.ts";
import {
  fetchRadarTile,
  radarProtocolUrl,
  registerRadarProtocol,
  retrying,
} from "./radar-tiles.ts";
import { clearHistory, temporary, visits } from "./radar-history.ts";
import { getRadarTileUrl } from "./radar-service.ts";
import { handler as checkProvider } from "../routes/api/radar/provider.ts";

const url = getRadarTileUrl("900913-m05m", 11, 563, 805);
function equal(actual: unknown, expected: unknown) {
  if (actual !== expected) throw Error(`Expected ${expected}, got ${actual}`);
}

function mock(request: typeof fetch) {
  const originalFetch = globalThis.fetch;
  const storage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const browser = Object.getOwnPropertyDescriptor(globalThis, "window");
  let saved = "";
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: globalThis,
  });
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: () => saved || null,
      setItem: (_key: string, value: string) => saved = value,
      removeItem: () => saved = "",
    },
  });
  globalThis.fetch = request;
  return {
    stored: () => saved,
    [Symbol.dispose]() {
      clearHistory();
      temporary.value = false;
      for (
        const [key, descriptor] of [["window", browser], [
          "localStorage",
          storage,
        ]] as const
      ) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else Reflect.deleteProperty(globalThis, key);
      }
      globalThis.fetch = originalFetch;
    },
  };
}

Deno.test("MapLibre retries only the failed tile once and keeps a sanitized result", async () => {
  let calls = 0;
  using browser = mock((input, options) => {
    equal(input, url);
    equal(options?.cache, calls ? "reload" : "default");
    calls++;
    return Promise.resolve(
      new Response(null, { status: calls === 1 ? 503 : 502 }),
    );
  });
  let request: Promise<unknown> | undefined;
  registerRadarProtocol({
    addProtocol(_name, load) {
      request = load({ url: radarProtocolUrl(url) }, new AbortController());
    },
  });
  await request?.then(() => {
    throw Error("Unexpected success");
  }, (e) => equal(e.message, "HTTP 502"));
  equal(calls, 2);
  equal(retrying.value[5], 0);
  equal(visits.value[0].retries, 1);
  equal(visits.value[0].recovered, 0);
  const issue = visits.value[0].issues[0];
  equal(issue.minutes, 5);
  equal(issue.reason, "HTTP 503 → HTTP 502");
  equal(issue.engine, "MapLibre");
  equal(browser.stored().includes("mesonet"), false);
  equal(browser.stored().includes("563/805"), false);
  clearHistory();
  equal(browser.stored(), "");
  equal(visits.value.length, 0);
});

Deno.test("Permanent errors and rate limits skip retries and bound history", async () => {
  let requests = 0;
  using _browser = mock(() =>
    Promise.resolve(new Response(null, { status: ++requests % 2 ? 404 : 429 }))
  );
  for (let i = 0; i < 12; i++) {
    await fetchRadarTile(url, new AbortController().signal, "Leaflet").then(
      () => {
        throw Error("Unexpected success");
      },
      (e) => equal(e.message, i % 2 ? "HTTP 429" : "HTTP 404"),
    );
  }
  equal(requests, 12);
  equal(visits.value.length, 1);
  equal(visits.value[0].issues.length, 10);
  equal(visits.value[0].retries, 0);
});

Deno.test("Layer removal during backoff cancels retry without recording an outage", async () => {
  let calls = 0;
  using _browser = mock(() => {
    calls++;
    return Promise.reject(Error("connection lost"));
  });
  const controller = new AbortController();
  const request = fetchRadarTile(url, controller.signal, "MapLibre");
  await new Promise((resolve) => setTimeout(resolve, 10));
  equal(retrying.value[5], 1);
  controller.abort();
  await request.then(() => {
    throw Error("Unexpected success");
  }, (e) => equal(e.name, "AbortError"));
  equal(calls, 1);
  equal(retrying.value[5], 0);
  equal(visits.value[0].issues.length, 0);
});

Deno.test("Provider check shares one fixed request and rejects an HTML error page", async () => {
  let calls = 0;
  using _browser = mock((input) => {
    equal(input, getRadarTileUrl("900913", 11, 563, 805));
    calls++;
    return Promise.resolve(new Response("<html>error</html>"));
  });
  const results = await Promise.all([checkProvider(), checkProvider()]);
  equal(calls, 1);
  for (const result of results) {
    equal((await result.json()).result, "Invalid radar image");
  }
});

Deno.test("Blocked storage leaves alerts and the current radar visit usable", async () => {
  using _browser = mock(() =>
    Promise.resolve(new Response(null, { status: 404 }))
  );
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    get() {
      throw new DOMException("Blocked", "SecurityError");
    },
  });
  equal(audioAlerts.loadPreference(), false);
  audioAlerts.disable();
  await fetchRadarTile(url, new AbortController().signal, "Leaflet").then(
    () => {
      throw Error("Unexpected success");
    },
    (e) => equal(e.message, "HTTP 404"),
  );
  equal(temporary.value, true);
  equal(visits.value[0].issues[0].reason, "HTTP 404");
});
