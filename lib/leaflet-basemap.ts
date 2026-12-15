import { radarPrefix } from "./radar-service.ts";
import { fetchRadarTile } from "./radar-tiles.ts";
interface TileCoords {
  x: number;
  y: number;
  z: number;
}

/** Leaflet's normal <img> loader cannot override CARTO's 180-day cache header. */
export function createCartoLeafletLayer(
  // deno-lint-ignore no-explicit-any
  L: any,
  url: string,
  options: Record<string, unknown>,
) {
  return createTiles(L, url, options, "no-store");
}

// A server can return a decodable placeholder image with HTTP 404 or 503.
// Check status before Leaflet marks a weather tile as delivered.
export function createWeatherLayer(
  // deno-lint-ignore no-explicit-any
  L: any,
  url: string,
  options: Record<string, unknown>,
) {
  return createTiles(L, url, options, "default");
}
function createTiles(
  // deno-lint-ignore no-explicit-any
  L: any,
  url: string,
  options: Record<string, unknown>,
  cache: RequestCache,
) {
  const pending = new Map<HTMLImageElement, () => void>();
  const TileLayer = L.TileLayer.extend({
    createTile(
      this: { getTileUrl(coords: TileCoords): string },
      coords: TileCoords,
      done: (error: Error | null, tile: HTMLImageElement) => void,
    ) {
      const tile = document.createElement("img");
      tile.alt = "";
      const controller = new AbortController();
      let objectUrl = "";
      const cleanup = () => {
        controller.abort();
        tile.onload = null;
        tile.onerror = null;
        if (objectUrl) URL.revokeObjectURL(objectUrl);
        pending.delete(tile);
      };
      pending.set(tile, cleanup);

      const request = this.getTileUrl(coords);
      const image = request.startsWith(radarPrefix)
        ? fetchRadarTile(request, controller.signal, "Leaflet").then((
          { data },
        ) => new Blob([data], { type: "image/png" }))
        : fetch(request, {
          cache,
          signal: controller.signal,
        }).then((response) => {
          if (!response.ok) throw new Error("Map tile unavailable");
          return response.blob();
        });
      image.then((blob) => {
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        tile.onload = () => {
          cleanup();
          done(null, tile);
        };
        tile.onerror = () => {
          cleanup();
          done(new Error("Map tile could not be decoded"), tile);
        };
        tile.src = objectUrl;
      }).catch(() => {
        const aborted = controller.signal.aborted;
        cleanup();
        if (!aborted) done(new Error("Map tile unavailable"), tile);
      });
      return tile;
    },
  });
  const layer = new TileLayer(url, options);
  layer.on("tileunload tileabort", ({ tile }: { tile: HTMLImageElement }) => {
    pending.get(tile)?.();
  });
  layer.on("remove", () => {
    for (const cleanup of pending.values()) cleanup();
  });
  return layer;
}
