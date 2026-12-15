import { signal } from "@preact/signals";
import type { RadarFrame } from "./radar-service.ts";
import { diagnostics, record } from "./feeds.ts";
export type Product = "radar" | "precip" | "velocity";
export type Coverage = "loading" | "ready" | "partial" | "unavailable";
export const regionalStatus = signal<Coverage>("loading");
export const titles = {
  radar: "Radar",
  precip: "24h precip",
  velocity: "Echo tops",
};
export const productUrls = {
  precip:
    "https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/q2-p24h/{z}/{x}/{y}.png",
  velocity:
    "https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-eet/{z}/{x}/{y}.png",
};
export function selectedIndex(
  previous: RadarFrame[],
  next: RadarFrame[],
  index: number,
) {
  if (index <= 0 || !previous[index]) return 0;
  const time = Date.parse(previous[index].timestamp);
  return next.reduce(
    (best, f, i) =>
      Math.abs(Date.parse(f.timestamp) - time) <
          Math.abs(Date.parse(next[best].timestamp) - time)
        ? i
        : best,
    0,
  );
}
export function coverage(
  ok: number,
  failed: number,
  pending: number,
  timedOut = false,
): Coverage {
  if (!timedOut && (pending > 0 || !ok && !failed)) return "loading";
  if (!ok) return "unavailable";
  return failed || pending ? "partial" : "ready";
}
type Coord = { x: number; y: number; z: number };
type Tile = { tileID: { canonical: Coord }; state: string };
type Event = { tile?: Tile; coords?: Coord; type: string };
// MapLibre events expose the actual tile instance, including its final state
// for HTTP 404 responses which do not emit a source error. Leaflet publishes
// coordinates with each tile event instead.
type Entry = { coord: Coord; state: string; tile?: Tile };
// deno-lint-ignore no-explicit-any
type MapApi = any;
function visible({ x, y, z }: Coord, map: MapApi) {
  const b = map.getBounds();
  const lon = (x: number) => x / 2 ** z * 360 - 180;
  const lat = (y: number) =>
    Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))) * 180 / Math.PI;
  return lon(x) < b.getEast() && lon(x + 1) > b.getWest() &&
    lat(y) > b.getSouth() && lat(y + 1) < b.getNorth();
}
export type TileCounts = {
  ok: number;
  failed: number;
  pending: number;
  elapsed: number;
};
export function trackTiles(
  map: MapApi,
  layer: MapApi,
  leaf: boolean,
  name: string,
  notify: (state: Coverage, counts: TileCounts) => void,
  active = () => true,
) {
  const entries = new Map<string, Entry>();
  const events = leaf
    ? ["tileloadstart", "tileload", "tileerror", "tileunload", "tileabort"]
    : ["dataloading", "data", "error", "dataabort"];
  let start = Date.now(), last = "", lastCounts = "", timer = 0, frame = 0;
  const check = () => {
    frame = 0;
    if (!active()) return;
    let ok = 0, failed = 0, pending = 0;
    const zoom = Math.round(map.getZoom()) + (leaf ? 0 : 1);
    for (const { coord, state, tile } of entries.values()) {
      if (coord.z !== Math.min(zoom, leaf ? 19 : 22) || !visible(coord, map)) {
        continue;
      }
      const status = tile?.state ?? state;
      if (status === "loaded") ok++;
      else if (status === "errored") failed++;
      else if (status !== "unloaded") pending++;
    }
    if (ok && !diagnostics.peek()[name + " · first tile"]) {
      record(
        name + " · first tile",
        "ready",
        performance.timeOrigin,
        Date.now(),
      );
    }
    const result = coverage(ok, failed, pending, Date.now() - start >= 12000);
    const change = result !== last;
    const summary = `${ok} loaded · ${failed} failed · ${pending} pending`;
    if (
      !change &&
      (result === "loading" || result === "ready" || summary === lastCounts)
    ) return;
    lastCounts = summary;
    last = result;
    notify(result, { ok, failed, pending, elapsed: Date.now() - start });
    if (!change) return;
    if (result !== "loading") {
      record(
        name,
        result,
        start,
        result === "ready" ? Date.now() : undefined,
        summary,
        failed,
      );
    }
  };
  const schedule = () => {
    if (active() && !frame) frame = requestAnimationFrame(check);
  };
  const reset = () => {
    start = Date.now();
    last = "";
    clearTimeout(timer);
    timer = setTimeout(schedule, 12050);
    schedule();
  };
  const event = (e: Event) => {
    const coord = e.coords ?? e.tile?.tileID?.canonical;
    if (!coord) return;
    const key = [coord.z, coord.x, coord.y].join("/");
    if (["tileunload", "tileabort", "dataabort"].includes(e.type)) {
      entries.delete(key);
    } else {
      const state = e.type === "tileload"
        ? "loaded"
        : e.type === "tileerror"
        ? "errored"
        : "loading";
      entries.set(key, { coord, state, tile: leaf ? undefined : e.tile });
      if (entries.size > 512) entries.delete(entries.keys().next().value!);
    }
    schedule();
  };
  for (const type of events) layer.on(type, event);
  map.on("moveend", reset);
  if (!leaf) map.on("idle", schedule);
  reset();
  return {
    reset,
    stop: () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      for (const type of events) layer.off(type, event);
      map.off("moveend", reset);
      if (!leaf) map.off("idle", schedule);
    },
  };
}
