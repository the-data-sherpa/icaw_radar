import {
  createCartoLeafletLayer,
  createWeatherLayer,
} from "./leaflet-basemap.ts";

function equal(actual: unknown, expected: unknown): void {
  if (actual !== expected) {
    throw new Error(
      `Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
  }
}

type Listener = (event: Record<string, unknown>) => void;

function createFakeLeaflet() {
  class TileLayer {
    listeners = new Map<string, Listener[]>();
    constructor(public url: string, public options: Record<string, unknown>) {}
    getTileUrl(coords: { x: number; y: number; z: number }) {
      return this.url.replace("{z}", String(coords.z))
        .replace("{x}", String(coords.x)).replace("{y}", String(coords.y));
    }
    on(types: string, fn: Listener) {
      for (const type of types.split(" ")) {
        this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
      }
      return this;
    }
    fire(type: string, event: Record<string, unknown> = {}) {
      for (const fn of this.listeners.get(type) ?? []) fn(event);
    }
    static extend(props: Record<string, unknown>) {
      class Extended extends TileLayer {}
      Object.assign(Extended.prototype, props);
      return Extended;
    }
  }
  return { TileLayer };
}

async function waitFor(condition: () => boolean) {
  for (let i = 0; i < 100 && !condition(); i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  if (!condition()) throw new Error("Timed out waiting for condition");
}

Deno.test("Leaflet tile aborted while decoding releases its object URL once", async () => {
  const originalFetch = globalThis.fetch;
  const originalDocument = (globalThis as { document?: unknown }).document;
  const originalRevoke = URL.revokeObjectURL;
  const requests: RequestInit[] = [];
  const revoked: string[] = [];
  const doneCalls: unknown[] = [];

  globalThis.fetch = (_input, init) => {
    requests.push(init ?? {});
    return Promise.resolve(
      new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), { status: 200 }),
    );
  };
  (globalThis as { document?: unknown }).document = {
    createElement: () => ({
      alt: "",
      src: "",
      onload: null,
      onerror: null,
    }),
  };
  URL.revokeObjectURL = (url: string) => {
    revoked.push(url);
    originalRevoke(url);
  };

  try {
    const layer = createCartoLeafletLayer(
      createFakeLeaflet(),
      "https://example.test/{z}/{x}/{y}.png?key=synthetic",
      {},
    );
    const tile = layer.createTile(
      { x: 1, y: 2, z: 3 },
      (error: Error | null) => doneCalls.push(error),
    );
    await waitFor(() => tile.src.startsWith("blob:"));
    const objectUrl = tile.src;

    const falseFn = () => false;
    tile.onload = falseFn;
    tile.onerror = falseFn;
    tile.src = "data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=";
    layer.fire("tileabort", { tile, coords: { x: 1, y: 2, z: 3 } });

    equal(revoked.length, 1);
    equal(revoked[0], objectUrl);

    layer.fire("tileunload", { tile });
    layer.fire("remove");
    equal(revoked.length, 1);
    equal(doneCalls.length, 0);
    equal(requests.length, 1);
    equal(requests[0].cache, "no-store");
  } finally {
    globalThis.fetch = originalFetch;
    (globalThis as { document?: unknown }).document = originalDocument;
    URL.revokeObjectURL = originalRevoke;
  }
});

Deno.test("A single 503 on a radar tile recovers without a layer reload", async () => {
  const originalFetch = globalThis.fetch;
  const originalDocument = (globalThis as { document?: unknown }).document;
  const requests: RequestInit[] = [];
  let result = "pending";
  globalThis.fetch = (_input, init) => {
    requests.push(init ?? {});
    return Promise.resolve(
      requests.length === 1
        ? new Response(null, { status: 503 })
        : new Response(
          Uint8Array.from(
            atob(
              "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
            ),
            (c) => c.charCodeAt(0),
          ),
          { headers: { "Content-Type": "image/png" } },
        ),
    );
  };
  (globalThis as { document?: unknown }).document = {
    createElement: () => ({
      onload: null as null | (() => void),
      set src(_value: string) {
        queueMicrotask(() => this.onload?.());
      },
    }),
  };
  try {
    const layer = createWeatherLayer(
      createFakeLeaflet(),
      "https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0q-900913/{z}/{x}/{y}.png",
      {},
    );
    layer.createTile({ x: 1, y: 2, z: 3 }, (error: Error | null) => {
      result = error ? "failed" : "loaded";
    });
    for (let i = 0; i < 100 && result === "pending"; i++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    equal(result, "loaded");
    equal(requests.length, 2);
    equal(requests[1].cache, "reload");
  } finally {
    globalThis.fetch = originalFetch;
    (globalThis as { document?: unknown }).document = originalDocument;
  }
});
