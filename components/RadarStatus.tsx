import { radarProtocolUrl, retrying } from "@/lib/radar-tiles.ts";
import { logIssue } from "@/lib/radar-history.ts";
import { createWeatherLayer } from "@/lib/leaflet-basemap.ts";
import { useSignal } from "@preact/signals";
import { useEffect, useRef } from "preact/hooks";
import {
  eastern,
  hourly,
  lightning,
  radar,
  reports,
  useFeed,
  wind,
  zones,
} from "@/lib/feeds.ts";
import {
  type Coverage,
  type Product,
  productUrls,
  regionalStatus,
  selectedIndex,
  type TileCounts,
  titles,
  trackTiles,
} from "@/lib/imagery.ts";
import type { RadarFrame } from "@/lib/radar-service.ts";
import { FeedStatus } from "./FeedStatus.tsx";

// deno-lint-ignore no-explicit-any
type MapApi = any;
export function useRadar(map: MapApi, leaf: boolean, reduceMotion: boolean) {
  useFeed(radar);
  const frames = useSignal<RadarFrame[]>([]);
  const frameIndex = useSignal(0);
  const activeLayer = useSignal<Product>("radar");
  const isPlaying = useSignal(!reduceMotion);
  const animationSpeed = useSignal(1);
  const retry = useSignal(0);
  const state = useSignal<Coverage>("loading");
  const counts = useSignal<TileCounts>();
  const incident = useRef<
    { key: string; at: number; slow: boolean; manual: number } | null
  >(null);
  const background = useSignal<Coverage>("loading");
  const layers = useRef(
    new Map<
      string,
      {
        display: (alpha: number) => void;
        dispose: () => void;
        status: Coverage;
        counts?: TileCounts;
      }
    >(),
  );
  const latest = radar.data.value;
  useEffect(() => {
    if (!latest || latest[0].timestamp === frames.peek()[0]?.timestamp) return;
    frameIndex.value = selectedIndex(frames.peek(), latest, frameIndex.peek());
    frames.value = latest;
  }, [latest]);
  const product = activeLayer.value;
  const idx = frameIndex.value;
  const key = product === "radar" ? "radar-" + idx : product;
  const playing = isPlaying.value && product === "radar";
  const next = idx === 0 ? frames.value.length - 1 : idx - 1;
  const generation = `${product}:${frames.value[0]?.timestamp}:${retry.value}`;
  const current = useRef(key);
  current.current = key;
  useEffect(() => {
    if (!map) return;
    const owned = layers.current;
    state.value = "loading";
    return () => {
      for (const layer of owned.values()) layer.dispose();
      owned.clear();
    };
  }, [map, generation]);
  useEffect(() => {
    if (!map) return;
    function show(id: string, alpha: number) {
      let item = layers.current.get(id);
      if (!item) {
        const url = id === "precip" || id === "velocity"
          ? productUrls[id]
          : frames.peek()[Number(id.slice(6))]?.tileUrl;
        if (!url) return;
        let source: MapApi;
        if (leaf) {
          // deno-lint-ignore no-explicit-any
          source = createWeatherLayer((globalThis as any).L, url, {
            opacity: alpha,
            maxZoom: 19,
          });
        } else {
          map.addSource(id, {
            type: "raster",
            tiles: [product === "radar" ? radarProtocolUrl(url) : url],
            tileSize: 256,
          });
          source = map.getSource(id);
          map.addLayer({
            id: id + "-layer",
            type: "raster",
            source: id,
            paint: {
              "raster-opacity": alpha,
              "raster-fade-duration": 0,
              "raster-opacity-transition": { duration: 0 },
            },
          }, "iredell-boundary-layer");
        }
        let opacity: number | undefined;
        const tracker = trackTiles(
          map,
          source,
          leaf,
          (leaf ? "Leaflet " : "MapLibre ") + titles[product],
          (status, details) => {
            if (!item) return;
            item.status = status;
            item.counts = details;
            if (current.current === id) {
              counts.value = details;
              state.value = status;
            }
          },
          () => opacity !== -1,
        );
        item = {
          status: "loading",
          display(value: number) {
            if (opacity === value) return;
            const hidden = opacity === -1;
            opacity = value;
            if (hidden) {
              this.status = "loading";
              this.counts = undefined;
              tracker.reset();
            }
            if (leaf) {
              if (value < 0) {
                if (map.hasLayer(source)) map.removeLayer(source);
                return;
              }
              source.setOpacity(value);
              if (!map.hasLayer(source)) source.addTo(map);
            } else {
              map.setLayoutProperty(
                id + "-layer",
                "visibility",
                value < 0 ? "none" : "visible",
              );
              if (value >= 0) {
                map.setPaintProperty(id + "-layer", "raster-opacity", value);
              }
            }
          },
          dispose() {
            tracker.stop();
            if (leaf) {
              source.remove();
              return;
            }
            if (
              map.getStyle()?.layers?.some((l: { id: string }) =>
                l.id === id + "-layer"
              )
            ) map.removeLayer(id + "-layer");
            if (map.getStyle() && map.getSource(id)) map.removeSource(id);
          },
        };
        layers.current.set(id, item);
      }
      item.display(alpha);
      if (alpha > 0) {
        counts.value = item.counts;
        state.value = item.status;
      }
    }
    // Only the requested image loads at startup. Once ready, warm one frame ahead.
    show(key, product === "radar" ? 0.7 : 0.8);
    const warm = playing && state.value === "ready" && next !== idx
      ? "radar-" + next
      : "";
    if (warm) show(warm, 0);
    for (const [id, item] of layers.current) {
      if (id !== key && id !== warm) item.display(-1);
    }
  }, [map, generation, key, playing, state.value]);
  useEffect(() => {
    if (
      !playing || state.value !== "ready" || frames.value.length < 2 ||
      radar.failed.value
    ) return;
    const timer = setTimeout(() => {
      if (!document.hidden) frameIndex.value = next;
    }, (idx === 0 ? 2400 : 550) / animationSpeed.value);
    const resume = () => {
      if (!document.hidden) frameIndex.value = 0;
    };
    document.addEventListener("visibilitychange", resume);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [
    playing,
    state.value,
    idx,
    animationSpeed.value,
    generation,
    radar.failed.value,
  ]);
  // Count only gaps on the displayed frame, never a prefetched frame.
  useEffect(() => {
    const details = counts.peek();
    const status = state.peek();
    const frame = frames.peek()[idx];
    const prior = incident.current;
    if (prior && prior.key !== key) incident.current = null;
    if (product !== "radar" || !details || !frame || status === "loading") {
      return;
    }
    const at = Date.now();
    const metadata = {
      at,
      minutes: frame.minutesAgo,
      engine: leaf ? "Leaflet" as const : "MapLibre" as const,
    };
    if (status === "ready") {
      if (incident.current) {
        logIssue({
          ...metadata,
          elapsed: at - incident.current.at,
          reason: retry.peek() !== incident.current.manual
            ? "Manual retry"
            : "Frame ready",
          outcome: "Coverage restored",
        });
        incident.current = null;
      }
      return;
    }
    const slow = details.pending > 0 && !details.failed;
    if (incident.current?.slow === slow) return;
    incident.current = { key, at, slow, manual: retry.peek() };
    logIssue({
      ...metadata,
      elapsed: details.elapsed,
      reason:
        `${details.ok} loaded · ${details.failed} failed · ${details.pending} pending`,
      outcome: slow ? "Still loading" : "Incomplete",
    });
  }, [key, state.value, counts.value]);
  function handleFrameChange(n: number) {
    isPlaying.value = false;
    frameIndex.value = Math.max(0, Math.min(frames.value.length - 1, n));
  }
  const handleStepBack = () => handleFrameChange(frameIndex.value + 1);
  const handleStepForward = () => handleFrameChange(frameIndex.value - 1);
  return {
    frames,
    frameIndex,
    isPlaying,
    animationSpeed,
    activeLayer,
    state,
    background,
    counts,
    retry,
    handleStepBack,
    handleStepForward,
    handleFrameChange,
  };
}
type View = ReturnType<typeof useRadar>;
export function RadarTime({ view }: { view: View }) {
  const product = view.activeLayer.value;
  const time = view.frames.value[view.frameIndex.value]?.timestamp;
  const state = view.state.value;
  return (
    <div class="radar-timestamp">
      {state !== "ready" && view.counts.value?.pending &&
          !view.counts.value.failed
        ? "Loading…"
        : state === "unavailable"
        ? titles[product] + " offline"
        : product !== "radar"
        ? titles[product]
        : !time
        ? radar.failed.value ? "Feed offline" : "Checking…"
        : state === "loading"
        ? "Loading…"
        : (
          <>
            <span>{view.frameIndex.value ? "Past" : "Est."}</span>{" "}
            {eastern(time, radar.failed.value)} ET
          </>
        )}
    </div>
  );
}
function coverageMessage(view: View) {
  const product = view.activeLayer.value;
  const state = view.state.value;
  const details = view.counts.value;
  const minutes = view.frames.value[view.frameIndex.value]?.minutesAgo ?? 0;
  const automatic = product === "radar" && retrying.value[minutes] > 0;
  if (state === "loading") {
    return automatic
      ? "Retrying radar tiles…"
      : "Loading " + titles[product].toLowerCase() + "…";
  }
  if (product === "radar" && details?.pending && !details.failed) {
    return automatic
      ? "Radar delayed · retrying…"
      : "Radar delayed · still loading…";
  }
  const label = titles[product] +
    (state === "partial" ? " incomplete" : " unavailable");
  if (product !== "radar" || !details?.failed) return label;
  return label + " · " + details.failed +
    (details.failed === 1 ? " tile failed" : " tiles failed");
}
export function RadarStatus(
  { view, ready, showWind, showZones, showReports, showLightning }: {
    view: View;
    ready: boolean;
    showWind: boolean;
    showZones: boolean;
    showReports: boolean;
    showLightning: boolean;
  },
) {
  const product = view.activeLayer.value;
  const state = view.state.value;
  const base = view.background.value;
  return (
    <div class="map-notices">
      {!ready && <span role="status">Loading map…</span>}
      {product === "radar" && <FeedStatus feed={radar} />}
      {ready && base === "loading" && state === "ready" && (
        <span role="status">Loading background map…</span>
      )}
      {ready && base !== "loading" && base !== "ready" && (
        <span role="status">
          Background map {base === "partial" ? "incomplete" : "unavailable"}
          {" "}
          <button type="button" onClick={() => location.reload()}>Retry</button>
        </span>
      )}
      {ready && state !== "ready" &&
        (product !== "radar" || view.frames.value.length > 0) &&
        (
          <span role="status">
            {coverageMessage(view)} {state !== "loading" && (
              <button
                type="button"
                onClick={() => view.retry.value++}
              >
                Retry
              </button>
            )}
          </span>
        )}
      {showZones && <FeedStatus feed={zones} />}
      {showWind && <FeedStatus feed={wind} />}
      {showLightning && <FeedStatus feed={lightning} />}
      {showReports && <FeedStatus feed={reports} />}
      {showReports && !reports.failed.value &&
        reports.data.value?.length === 0 && (
        <span>
          No recent storm reports
        </span>
      )}
      {showLightning && !lightning.failed.value &&
        lightning.data.value?.partial && (
        <span role="status">
          Lightning coverage incomplete{" "}
          <button
            type="button"
            onClick={lightning.refresh}
            disabled={lightning.loading.value}
          >
            Retry
          </button>
        </span>
      )}
    </div>
  );
}
const empty: never[] = [];
export function useOverlays(
  showWind: boolean,
  showZones: boolean,
  showLightning: boolean,
) {
  useFeed(reports);
  useFeed(zones, showZones);
  useFeed(wind, showWind);
  useFeed(lightning, showLightning);
  const time = useSignal(Date.now());
  useEffect(() => {
    if (!showLightning) return;
    time.value = Date.now();
    const timer = setInterval(() => time.value = Date.now(), 15000);
    return () => clearInterval(timer);
  }, [showLightning]);
  return {
    windData: wind.data.value?.points ?? empty,
    flashes: lightning.data.value?.flashes ?? empty,
    flashTime: time.value,
    stormReports: reports.data.value ?? empty,
  };
}
export function shortcutAllowed(e: KeyboardEvent) {
  if (
    e.target instanceof Element && e.target !== document.body &&
    !e.target.closest(".radar-map")
  ) return false;
  return !e.defaultPrevented && !e.metaKey && !e.ctrlKey && !e.altKey &&
    !e.shiftKey &&
    !(e.target instanceof Element &&
      e.target.closest(
        "button,a,input,select,textarea,summary,[contenteditable],dialog,[role=button]",
      )) &&
    !document.querySelector(
      "dialog[open],.alert-overlay,.city-hourly-panel.open,.feature-toggles.expanded,.deck-legend-sheet[data-open=true],.deck-tools-sheet[data-open=true]",
    );
}
export function layerStatus(label: string, enabled: boolean) {
  if (!enabled) return "";
  if (label === "Regional View") {
    return regionalStatus.value === "loading"
      ? " · Checking…"
      : regionalStatus.value === "ready"
      ? " · Ready"
      : " · Unavailable";
  }
  const feed = label === "Alert Zones"
    ? zones
    : label === "Lightning"
    ? lightning
    : label === "Storm Reports"
    ? reports
    : label === "Wind Field"
    ? wind
    : label.startsWith("Hourly")
    ? hourly
    : null;
  return feed?.failed.value
    ? " · Unavailable"
    : feed === lightning && lightning.data.value?.partial
    ? " · Partial"
    : feed && !feed.checked.value
    ? " · Checking…"
    : feed
    ? " · Ready"
    : "";
}
