import { getCartoTileUrl, transformMapRequest } from "./basemap.ts";

function equal(actual: unknown, expected: unknown): void {
  if (actual !== expected) {
    throw new Error(
      `Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
  }
}

Deno.test("CARTO authenticates background and label tiles on every map host", () => {
  for (const style of ["dark_nolabels", "dark_only_labels"] as const) {
    for (const host of ["a", "b", "c", "{s}"] as const) {
      const template = getCartoTileUrl(style, host, "  test+key&value=1  ");
      const url = new URL(
        template.replace("{s}", "a").replace("{z}", "7")
          .replace("{x}", "35").replace("{y}", "50"),
      );
      equal(url.searchParams.get("key"), "test+key&value=1");
      equal([...url.searchParams].length, 1);
      equal(url.pathname, `/${style}/7/35/50.png`);
      equal(template.includes("/{z}/{x}/{y}.png?"), true);
    }
  }
});

Deno.test("CARTO bypasses persistent caching without changing weather requests", () => {
  const carto = getCartoTileUrl("dark_nolabels", "a", "test-key");
  equal(transformMapRequest(carto).cache, "no-store");
  equal(transformMapRequest(carto).url, carto);
  const radar =
    "https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad/7/35/50.png";
  equal(transformMapRequest(radar).cache, undefined);
  equal(transformMapRequest(radar).url, radar);
});

Deno.test("CARTO rejects missing keys before creating unauthenticated tile URLs", () => {
  for (const key of ["", "   "]) {
    let rejected = false;
    try {
      getCartoTileUrl("dark_nolabels", "a", key);
    } catch {
      rejected = true;
    }
    equal(rejected, true);
  }
});
