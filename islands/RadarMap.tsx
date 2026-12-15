import { registerRadarProtocol } from "@/lib/radar-tiles.ts";
import {
  layerStatus,
  RadarStatus,
  RadarTime,
  shortcutAllowed,
  useOverlays,
  useRadar,
} from "@/components/RadarStatus.tsx";
import { trackTiles } from "@/lib/imagery.ts";
import { record } from "@/lib/feeds.ts";
import { type Engine, loadEngine } from "@/lib/map-loader.ts";
import { type Signal, useSignal } from "@preact/signals";
import { useEffect, useRef } from "preact/hooks";
import { LayerControl } from "@/components/LayerControl.tsx";
import { AnimationControls } from "@/components/AnimationControls.tsx";
import { ZoomControls } from "@/components/ZoomControls.tsx";
import { MiniMap } from "@/components/MiniMap.tsx";
import { WindField } from "@/components/WindField.tsx";
import { AudioToggle } from "@/components/AudioToggle.tsx";
import { audioAlerts } from "@/lib/audio-alerts.ts";
import { StormReports } from "@/components/StormReports.tsx";
import { AlertPolygons } from "@/components/AlertPolygons.tsx";
import { FeatureToggles } from "@/components/FeatureToggles.tsx";
import { PrecipLegend, RadarLegend } from "@/components/RadarLegend.tsx";
import {
  generateLightningGeoJSON,
  getLightningLayerConfig,
  LightningOverlay,
} from "@/components/LightningOverlay.tsx";
import HourlyForecast from "@/islands/HourlyForecast.tsx";
import { isWebGLSupported } from "@/lib/webgl-detect.ts";
import { LeafletFallbackMap } from "@/components/LeafletFallbackMap.tsx";
import { MapAttribution } from "@/components/MapAttribution.tsx";
import {
  getCartoTiles,
  isCartoConfigured,
  transformMapRequest,
} from "@/lib/basemap.ts";
import { getBaseMapStyle } from "@/lib/radar-service.ts";

// ============================================================================
// Interfaces
// ============================================================================

interface RadarMapProps {
  latitude: number;
  longitude: number;
  zoom?: number;
}

// deno-lint-ignore no-explicit-any
type MapLibreMap = any;

/**
 * The saved view is bucketed by viewport width. A single key restored the
 * desktop zoom onto a phone (and vice versa), which is never the right frame.
 */
function getViewKey(): string {
  return `radar-map-view:${
    (globalThis.innerWidth ?? 1920) < 1024 ? "sm" : "lg"
  }`;
}

// Cache WebGL detection at module level (runs once on client)
let _webglSupported: boolean | null = null;
function checkWebGL(): boolean {
  if (_webglSupported === null) {
    _webglSupported = typeof document !== "undefined"
      ? isWebGLSupported()
      : true;
  }
  return _webglSupported;
}

/**
 * Top-level RadarMap component that selects the rendering backend.
 * Uses MapLibre GL (WebGL) when available, falls back to Leaflet (DOM/SVG).
 */
export default function RadarMap(
  { latitude, longitude, zoom = 7 }: RadarMapProps,
) {
  const engine = useSignal<Engine | "loading" | "failed">("loading");
  const fallback = useSignal(false);
  const attempt = useSignal(0);
  const configured = isCartoConfigured();
  useEffect(() => {
    if (!configured) return;
    let cancelled = false;
    const target = fallback.value || !checkWebGL() ? "Leaflet" : "MapLibre";
    engine.value = "loading";
    loadEngine(target).then(() => {
      if (!cancelled) engine.value = target;
    }).catch(() => {
      if (cancelled) return;
      if (target === "MapLibre") fallback.value = true;
      else engine.value = "failed";
    });
    return () => {
      cancelled = true;
    };
  }, [fallback.value, attempt.value]);
  if (!configured) {
    return (
      <div class="radar-container map-error" role="status">
        <h3>Radar map unavailable</h3>
        <p>The map service is not configured.</p>
      </div>
    );
  }
  const props = { latitude, longitude, zoom };
  if (engine.value === "MapLibre") {
    return (
      <MapLibreRadarMap
        {...props}
        onFailure={() => {
          engine.value = "loading";
          fallback.value = true;
        }}
      />
    );
  }
  if (engine.value === "Leaflet") {
    return (
      <LeafletFallbackMap
        {...props}
        onFailure={() => engine.value = "failed"}
      />
    );
  }
  return (
    <div class="radar-container map-error" role="status">
      {engine.value === "loading"
        ? (fallback.value ? "Opening fallback map…" : "Loading map…")
        : (
          <>
            <h3>Map unavailable</h3>
            <button
              type="button"
              onClick={() => {
                fallback.value = false;
                attempt.value++;
              }}
            >
              Retry map
            </button>
          </>
        )}
    </div>
  );
}

// ============================================================================
// Mobile map sheets — split trigger / panel
// ============================================================================

/**
 * MARKUP CONTRACT (static/styles/deck.css:29-34): below 64rem all three
 * `.map-chrome` wrappers become `position: fixed` stacking contexts, and
 * `.map-chrome--rail` / `.map-chrome--bottom` additionally carry a `translate`,
 * which makes them the containing block for `position: fixed` descendants.
 * `.deck-tools-sheet`, `.deck-legend-sheet`, `.deck-backdrop` and
 * `.mini-map-container` must therefore be direct children of
 * `.radar-container`; only the `.deck-tools-btn` and `.deck-legend-chip`
 * triggers may live inside a chrome wrapper.
 *
 * So the tools sheet and the legend are each split into a trigger and a panel
 * that share one signal owned by MapLibreRadarMap, instead of being rendered as
 * one component. Every new element carries `deck-only` (or sits inside
 * `.deck-legend-sheet`, which is `display: contents` in broadcast.css), so
 * /overlay and desktop are unchanged.
 */

interface ToolRow {
  signal: Signal<boolean>;
  icon: string;
  label: string;
  badge?: number;
}

/** The `Layers` trigger. Lives inside `.map-chrome--top`. */
function MapToolsButton(
  { open, triggerRef }: {
    open: Signal<boolean>;
    triggerRef: { current: HTMLButtonElement | null };
  },
) {
  return (
    <button
      type="button"
      ref={triggerRef}
      class="deck-tools-btn deck-only"
      aria-expanded={open.value}
      aria-controls="deck-tools"
      onClick={() => (open.value = !open.value)}
    >
      <span aria-hidden="true">{String.fromCodePoint(0x2699, 0xFE0F)}</span>
      Layers
    </button>
  );
}

/**
 * The layers/data panel + its light-dismiss backdrop. Direct child of
 * `.radar-container` so its z-index is not trapped in the top rail's stacking
 * context. Bound to the SAME signals as components/FeatureToggles.tsx, so
 * there is no forked render path and no duplicated state.
 */
function MapToolsPanel(
  props: {
    open: Signal<boolean>;
    triggerRef: { current: HTMLButtonElement | null };
    showAlertPolygons: Signal<boolean>;
    showLightning: Signal<boolean>;
    showStormReports: Signal<boolean>;
    showWind: Signal<boolean>;
    showMiniMap: Signal<boolean>;
    showHourly: Signal<boolean>;
    stormReportCount?: number;
    lightningCount?: number;
  },
) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const wasOpen = useRef(false);
  const isOpen = props.open.value;

  // Row order matches components/FeatureToggles.tsx so the two UIs agree.
  const rows: ToolRow[] = [
    {
      signal: props.showAlertPolygons,
      icon: String.fromCodePoint(0x26A0, 0xFE0F),
      label: "Alert Zones",
    },
    {
      signal: props.showLightning,
      icon: String.fromCodePoint(0x26A1),
      label: "Lightning",
      badge: props.lightningCount,
    },
    {
      signal: props.showStormReports,
      icon: String.fromCodePoint(0x1F32A, 0xFE0F),
      label: "Storm Reports",
      badge: props.stormReportCount,
    },
    {
      signal: props.showWind,
      icon: String.fromCodePoint(0x1F4A8),
      label: "Wind Field",
    },
    {
      signal: props.showMiniMap,
      icon: String.fromCodePoint(0x1F5FA, 0xFE0F),
      label: "Regional View",
    },
    {
      signal: props.showHourly,
      icon: String.fromCodePoint(0x1F4CA),
      label: "Hourly Forecast",
    },
  ];

  useEffect(() => {
    if (isOpen === wasOpen.current) return;
    if (isOpen) {
      panelRef.current?.focus();
    } else if (wasOpen.current) {
      props.triggerRef.current?.focus();
    }
    wasOpen.current = isOpen;
  }, [isOpen]);

  return (
    <>
      <button
        type="button"
        class="deck-backdrop deck-only"
        data-open={isOpen ? "true" : "false"}
        aria-label="Close layers panel"
        tabIndex={isOpen ? 0 : -1}
        onClick={() => (props.open.value = false)}
      />

      <div
        id="deck-tools"
        ref={panelRef}
        class="deck-tools-sheet deck-only"
        data-open={isOpen ? "true" : "false"}
        role="group"
        aria-label="Map layers and data"
        tabIndex={-1}
        onKeyDown={(e: KeyboardEvent) => {
          if (e.key === "Escape") {
            e.preventDefault();
            props.open.value = false;
          }
        }}
      >
        <h2 class="deck-tools-title">Layers &amp; data</h2>
        <div class="deck-tools-group">
          <div class="deck-tools-group-title">Overlays</div>
          {rows.map((r) => (
            <label key={r.label} class="deck-tools-row">
              <input
                type="checkbox"
                checked={r.signal.value}
                onChange={() => (r.signal.value = !r.signal.value)}
              />
              <span class="deck-tools-row-icon" aria-hidden="true">
                {r.icon}
              </span>
              <span class="deck-tools-row-label">
                {r.label}
                {layerStatus(r.label, r.signal.value)}
              </span>
              {r.badge !== undefined && r.badge > 0 && (
                <span class="deck-tools-row-badge">{r.badge}</span>
              )}
              <span class="deck-tools-switch" aria-hidden="true" />
            </label>
          ))}
        </div>
        <button
          type="button"
          class="deck-tools-close"
          aria-label="Close layers panel"
          onClick={() => (props.open.value = false)}
        >
          <span aria-hidden="true">&times;</span>
        </button>
      </div>
    </>
  );
}

function legendLabel(activeLayer: "radar" | "precip" | "velocity"): string {
  return activeLayer === "velocity"
    ? "Echo Tops (kft)"
    : activeLayer === "precip"
    ? "24h Precipitation"
    : "Reflectivity (dBZ)";
}

/** The legend trigger. Lives inside `.map-chrome--bottom`. */
function LegendChip(
  { open, activeLayer }: {
    open: Signal<boolean>;
    activeLayer: "radar" | "precip" | "velocity";
  },
) {
  return (
    <button
      type="button"
      class="deck-legend-chip deck-only"
      aria-expanded={open.value}
      aria-controls="deck-legend"
      onClick={() => (open.value = !open.value)}
    >
      {legendLabel(activeLayer)}
    </button>
  );
}

/**
 * The legend panel. `.deck-legend-sheet` is `display: contents` in
 * broadcast.css, so on desktop and /overlay it generates no box and
 * `.radar-legend` keeps its absolute bottom-right corner exactly as today.
 * The legend components are rendered exactly ONCE — never duplicate them.
 */
function LegendPanel(
  { open, activeLayer }: {
    open: Signal<boolean>;
    activeLayer: "radar" | "precip" | "velocity";
  },
) {
  return (
    <>
      <button
        type="button"
        class="deck-backdrop deck-only"
        data-open={open.value ? "true" : "false"}
        aria-label="Close legend"
        tabIndex={open.value ? 0 : -1}
        onClick={() => (open.value = false)}
      />

      <div
        id="deck-legend"
        class="deck-legend-sheet"
        data-open={open.value ? "true" : "false"}
        onKeyDown={(e: KeyboardEvent) => {
          if (e.key === "Escape") {
            e.preventDefault();
            open.value = false;
          }
        }}
      >
        {activeLayer === "velocity"
          ? <RadarLegend echo />
          : activeLayer === "precip"
          ? <PrecipLegend />
          : <RadarLegend />}
        <button
          type="button"
          class="deck-legend-close deck-only"
          aria-label="Close legend"
          onClick={() => (open.value = false)}
        >
          <span aria-hidden="true">&times;</span>
        </button>
      </div>
    </>
  );
}

/** WebGL-based radar map using MapLibre GL JS. */
function MapLibreRadarMap(
  { latitude, longitude, zoom = 7, onFailure }: RadarMapProps & {
    onFailure: () => void;
  },
) {
  const mapContainer = useRef<HTMLDivElement>(null);
  const mapInstance = useRef<MapLibreMap>(null);
  const showMiniMap = useSignal(false); // Mini-map visibility toggle - default off, toggle via feature panel
  const mapBounds = useSignal<
    { north: number; south: number; east: number; west: number } | null
  >(null);
  const windEnabled = useSignal(false); // Wind particle overlay toggle
  const stormReportsEnabled = useSignal(false); // Storm reports overlay toggle
  const mapLoaded = useSignal(false); // Track if map is loaded for storm reports component

  // Feature toggle signals for FeatureToggles panel
  const showLightning = useSignal(false);
  const showHourly = useSignal(false);
  const showAlertPolygons = useSignal(true);
  const toolsOpen = useSignal(false); // Mobile map-tools sheet
  const legendOpen = useSignal(false); // Mobile legend sheet
  const toolsTrigger = useRef<HTMLButtonElement | null>(null);

  const coarse = globalThis.matchMedia?.("(pointer: coarse)").matches ?? false;
  const { windData, stormReports, flashes, flashTime } = useOverlays(
    windEnabled.value,
    showAlertPolygons.value,
    showLightning.value,
  );
  const reduceMotion =
    globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ??
      false;
  const view = useRadar(
    mapLoaded.value ? mapInstance.current : null,
    false,
    reduceMotion,
  );
  const {
    activeLayer,
    frames,
    frameIndex,
    isPlaying,
    animationSpeed,
    handleFrameChange,
    handleStepBack,
    handleStepForward,
  } = view;

  // Keyboard shortcuts
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (!shortcutAllowed(e)) return;
      if (
        !frames.value.length &&
        ["ArrowLeft", "ArrowRight", " "].includes(e.key)
      ) return; // Wait for map ready

      switch (e.key) {
        case " ": // Space - play/pause
          e.preventDefault();
          isPlaying.value = !isPlaying.value;
          break;
        case "ArrowLeft": // Previous (older) frame
          e.preventDefault();
          if (frameIndex.value < frames.value.length - 1) {
            handleStepBack();
          }
          break;
        case "ArrowRight": // Next (newer) frame
          e.preventDefault();
          if (frameIndex.value > 0) {
            handleStepForward();
          }
          break;
        case "r":
        case "R":
          // Cycle through layers: radar -> precip -> velocity -> radar
          if (activeLayer.value === "radar") {
            activeLayer.value = "precip";
          } else if (activeLayer.value === "precip") {
            activeLayer.value = "velocity";
          } else {
            activeLayer.value = "radar";
          }
          break;
        case "w":
        case "W":
          // Toggle wind particle overlay
          windEnabled.value = !windEnabled.value;
          break;
        case "s":
        case "S":
          // Toggle storm reports overlay
          stormReportsEnabled.value = !stormReportsEnabled.value;
          break;
        case "a":
        case "A":
          // Toggle alert polygon overlay
          showAlertPolygons.value = !showAlertPolygons.value;
          break;
      }
    }

    globalThis.addEventListener("keydown", handleKeyDown);
    return () => globalThis.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Create map once — does NOT depend on frames
  useEffect(() => {
    if (!mapContainer.current) return;

    // deno-lint-ignore no-explicit-any
    const maplibregl = (globalThis as any).maplibregl;
    if (!maplibregl) {
      onFailure();
      return;
    }

    // Load saved view state
    const viewKey = getViewKey();
    let initialZoom = zoom;
    let initialCenter = [longitude, latitude];

    try {
      const saved = localStorage.getItem(viewKey);
      if (saved) {
        const { lng, lat, zoom: savedZoom } = JSON.parse(saved);
        if (lng && lat && savedZoom) {
          initialZoom = savedZoom;
          initialCenter = [lng, lat];
        }
      }
    } catch { /* ignore error */ }

    const started = Date.now();
    let map;
    try {
      registerRadarProtocol(maplibregl);
      map = new maplibregl.Map({
        container: mapContainer.current!,
        style: getBaseMapStyle(),
        transformRequest: transformMapRequest,
        center: initialCenter,
        zoom: initialZoom,
        attributionControl: false,
        interactive: true,
        // A 2D radar has no use for 3D. An accidental twist is unrecoverable:
        // there is no compass control, so a rotated map can only be fixed by
        // recentering.
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
        renderWorldCopies: false,
        // DELIBERATELY FALSE. The document does not scroll below 64rem
        // (html.web body { overflow: clip }), so there is no page scroll to
        // steal, and requiring two fingers would tax the app's PRIMARY
        // interaction — one-finger pan of the radar. If page scrolling is ever
        // reintroduced below 64rem this MUST become true.
        cooperativeGestures: false,
        // Cap the render resolution on phones: a 3x DPR canvas at full size is
        // ~9x the fragment work for no visible gain on raster radar tiles.
        pixelRatio: coarse
          ? Math.min(globalThis.devicePixelRatio || 1, 2)
          : (globalThis.devicePixelRatio || 1),
        fadeDuration: coarse ? 0 : 300,
      });
      // Belt and braces: dragRotate:false does not cover the two-finger
      // rotate gesture on touch.
      map.touchZoomRotate.disableRotation();
    } catch {
      record("Map startup", "failed", started);
      onFailure();
      return;
    }
    const timeout = setTimeout(() => {
      record("Map startup", "timeout", started);
      onFailure();
    }, 12000);
    let baseTracker: ReturnType<typeof trackTiles> | undefined;
    // Save view state on move and update mini-map bounds.
    // The write is debounced: a touch flick plus inertia settles repeatedly,
    // and a synchronous JSON.stringify + setItem on each settle is main-thread
    // storage I/O in the middle of a pan.
    let saveTimer = 0;
    map.on("moveend", () => {
      const center = map.getCenter();
      const z = map.getZoom();
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        try {
          localStorage.setItem(
            getViewKey(),
            JSON.stringify({
              lng: center.lng,
              lat: center.lat,
              zoom: z,
            }),
          );
        } catch { /* private mode / quota */ }
      }, 400) as unknown as number;

      const bounds = map.getBounds();
      mapBounds.value = {
        north: bounds.getNorth(),
        south: bounds.getSouth(),
        east: bounds.getEast(),
        west: bounds.getWest(),
      };
    });

    map.once("style.load", () => {
      baseTracker = trackTiles(
        map,
        map.getSource("carto-dark"),
        false,
        "MapLibre background",
        (status) => view.background.value = status,
      );
      // Set initial bounds for mini-map
      const bounds = map.getBounds();
      mapBounds.value = {
        north: bounds.getNorth(),
        south: bounds.getSouth(),
        east: bounds.getEast(),
        west: bounds.getWest(),
      };

      // Add labels layer on top of radar (will be above radar frames added later)
      map.addSource("carto-labels", {
        type: "raster",
        tiles: getCartoTiles("dark_only_labels"),
        tileSize: 256,
      });

      map.addLayer({
        id: "carto-labels-layer",
        type: "raster",
        source: "carto-labels",
        minzoom: 0,
        maxzoom: 19,
      });

      // Add Iredell County Boundary
      try {
        map.addSource("iredell-boundary", {
          type: "geojson",
          data: "/iredell-boundary.json",
        });

        map.addLayer({
          id: "iredell-boundary-layer",
          type: "line",
          source: "iredell-boundary",
          paint: {
            "line-color": "#FFFF00",
            "line-width": 2,
            "line-opacity": 0.8,
          },
        });
      } catch (e) {
        console.error("Failed to add boundary layer:", e);
      }

      // Let city labels load independently of radar and warnings.
      try {
        map.addSource("iredell-cities", {
          type: "geojson",
          data: "/iredell-cities.json",
        });

        map.addLayer({
          id: "iredell-cities-dots",
          type: "circle",
          source: "iredell-cities",
          paint: {
            "circle-color": "#ffffff",
            "circle-radius": 3,
            "circle-stroke-width": 1,
            "circle-stroke-color": "#000000",
          },
        });

        map.addLayer({
          id: "iredell-cities-labels",
          type: "symbol",
          source: "iredell-cities",
          layout: {
            "text-field": ["get", "name"],
            "text-font": ["Open Sans Bold"],
            "text-size": 12,
            "text-offset": [0, 1.2],
            "text-anchor": "top",
            "text-allow-overlap": true,
            "text-ignore-placement": true,
          },
          paint: {
            "text-color": "#ffffff",
            "text-halo-color": "#000000",
            "text-halo-width": 2,
          },
        });
      } catch (e) {
        console.error("Failed cities", e);
      }

      // Add Range Rings (10mi, 25mi, 50mi from county center)
      try {
        const countyCenter = [longitude, latitude];
        const rings = [10, 25, 50]; // miles
        const ringFeatures = rings.map((miles) => {
          const radiusKm = miles * 1.60934;
          const points = 64;
          const coords = [];
          for (let i = 0; i <= points; i++) {
            const angle = (i / points) * 2 * Math.PI;
            const dx = radiusKm / 111.32 * Math.cos(angle);
            const dy = radiusKm /
              (111.32 * Math.cos(countyCenter[1] * Math.PI / 180)) *
              Math.sin(angle);
            coords.push([countyCenter[0] + dy, countyCenter[1] + dx]);
          }
          return {
            type: "Feature",
            properties: { miles },
            geometry: { type: "LineString", coordinates: coords },
          };
        });

        map.addSource("range-rings", {
          type: "geojson",
          data: { type: "FeatureCollection", features: ringFeatures },
        });

        map.addLayer({
          id: "range-rings-layer",
          type: "line",
          source: "range-rings",
          paint: {
            "line-color": "rgba(255, 255, 255, 0.3)",
            "line-width": 1,
            "line-dasharray": [4, 4],
          },
        });
      } catch (e) {
        console.error("Failed to add range rings:", e);
      }

      clearTimeout(timeout);
      record("Map startup", "ready", started, Date.now());
      // Mark map as loaded so the frames effect can add radar layers
      mapLoaded.value = true;
    });

    mapInstance.current = map;

    return () => {
      clearTimeout(timeout);
      baseTracker?.stop();
      clearTimeout(saveTimer);
      if (mapInstance.current) {
        mapInstance.current.remove();
        mapInstance.current = null;
      }
    };
  }, [latitude, longitude, zoom]);

  // The mobile sheet covers the bottom of the map. Without this, recenter
  // would frame Iredell County underneath it. The detent controller dispatches
  // `icaw:detent` with the covered height in CSS px — an event, not a shared
  // module, so neither side imports the other.
  useEffect(() => {
    function onDetent(e: Event) {
      const map = mapInstance.current;
      if (!map) return;
      const covered = (e as CustomEvent<{ covered: number }>).detail?.covered ??
        0;
      const rail = (e as CustomEvent).detail?.axis === "inline";
      map.setPadding({
        top: 96,
        right: rail ? covered : 16,
        bottom: rail ? 0 : covered,
        left: 16,
      });
      map.resize();
    }
    // The controller stops dispatching when the deck deactivates, so a
    // desktop-sized window would otherwise keep the last mobile padding.
    const deckQuery = globalThis.matchMedia?.("(max-width: 63.999rem)") ?? null;
    function onDeckChange() {
      const map = mapInstance.current;
      if (!map || deckQuery?.matches) return;
      map.setPadding({ top: 0, right: 0, bottom: 0, left: 0 });
      map.resize();
    }
    globalThis.addEventListener("icaw:detent", onDetent);
    deckQuery?.addEventListener("change", onDeckChange);
    return () => {
      globalThis.removeEventListener("icaw:detent", onDetent);
      deckQuery?.removeEventListener("change", onDeckChange);
    };
  }, []);

  // Orientation change. NOT a ResizeObserver: maplibre-gl 4.7.1 already
  // installs a throttled one on the container (trackResize defaults true).
  // Two rAFs let the visual viewport settle before we measure.
  useEffect(() => {
    function onOrient() {
      requestAnimationFrame(() =>
        requestAnimationFrame(() => mapInstance.current?.resize())
      );
    }
    globalThis.addEventListener("orientationchange", onOrient);
    return () => globalThis.removeEventListener("orientationchange", onOrient);
  }, []);

  // Lightning layer management
  useEffect(() => {
    const map = mapInstance.current;
    if (!map || !mapLoaded.value) return;

    const layerConfig = getLightningLayerConfig();

    // Add or update lightning source and layers
    if (showLightning.value && flashes.length > 0) {
      const geojson = generateLightningGeoJSON(flashes, flashTime);

      if (map.getSource("lightning")) {
        // Update existing source
        map.getSource("lightning").setData(geojson);
      } else {
        // Add new source and layers
        map.addSource("lightning", {
          type: "geojson",
          data: geojson,
        });

        layerConfig.layers.forEach((layer) => {
          if (!map.getLayer(layer.id)) {
            map.addLayer(layer);
          }
        });
      }

      // Make sure layers are visible
      layerConfig.layers.forEach((layer) => {
        if (map.getLayer(layer.id)) {
          map.setLayoutProperty(layer.id, "visibility", "visible");
        }
      });
    } else {
      // Hide lightning layers if disabled or no strikes
      layerConfig.layers.forEach((layer) => {
        if (map.getLayer(layer.id)) {
          map.setLayoutProperty(layer.id, "visibility", "none");
        }
      });
    }
  }, [showLightning.value, flashes, flashTime, mapLoaded.value]);

  function handleZoomIn() {
    mapInstance.current?.zoomIn();
  }

  function handleZoomOut() {
    mapInstance.current?.zoomOut();
  }

  function handleRecenter() {
    // bearing/pitch are reset explicitly: rotation is disabled, but a view
    // restored from an older saved state could still be off-north.
    const opts = {
      center: [longitude, latitude] as [number, number],
      zoom,
      bearing: 0,
      pitch: 0,
    };
    if (reduceMotion) mapInstance.current?.jumpTo(opts);
    else mapInstance.current?.flyTo(opts);
    try {
      localStorage.removeItem(getViewKey());
    } catch { /* private mode */ }
  }

  // Animation control handlers
  return (
    <div class="radar-container">
      <div ref={mapContainer} class="radar-map" />

      {showLightning.value && <LightningOverlay />}
      <RadarStatus
        view={view}
        ready={mapLoaded.value}
        showWind={windEnabled.value}
        showZones={showAlertPolygons.value}
        showReports={stormReportsEnabled.value}
        showLightning={showLightning.value}
      />
      <WindField
        windData={windData}
        mapBounds={mapBounds.value ?? {
          north: latitude + 4,
          south: latitude - 4,
          east: longitude + 4,
          west: longitude - 4,
        }}
        isVisible={windEnabled.value}
      />

      {
        /* TOP RAIL. `.map-chrome` is `display: contents` in broadcast.css, so
          it generates no box and is never a containing block — every child
          keeps resolving its absolute position against `.radar-container`
          exactly as before. Below 64rem deck.css turns it into a real flex
          rail. */
      }
      <div class="map-chrome map-chrome--top">
        {
          /* .radar-timestamp is right-anchored and grows leftward with the timestamp, so a fixed `right` on .audio-toggle collides with it.
            The cluster lays them out as one right-anchored row instead. It is
            `display: contents` below 64rem so the deck's flex rail is
            unaffected. */
        }
        <div class="map-status-cluster">
          <RadarTime view={view} />
          <AudioToggle
            onToggle={(enabled) => {
              if (enabled) audioAlerts.enable();
              else audioAlerts.disable();
            }}
          />
        </div>

        <MapToolsButton open={toolsOpen} triggerRef={toolsTrigger} />

        <LayerControl
          activeLayer={activeLayer.value}
          onLayerChange={(l) => (activeLayer.value = l)}
          windEnabled={windEnabled.value}
          onWindToggle={() => (windEnabled.value = !windEnabled.value)}
          stormReportsEnabled={stormReportsEnabled.value}
          stormReportCount={stormReports.length}
          onStormReportsToggle={() => (stormReportsEnabled.value =
            !stormReportsEnabled.value)}
        />

        <FeatureToggles
          showAlertPolygons={showAlertPolygons}
          showLightning={showLightning}
          showStormReports={stormReportsEnabled}
          showWind={windEnabled}
          showMiniMap={showMiniMap}
          showHourly={showHourly}
        />
      </div>

      {/* RIGHT RAIL */}
      <div class="map-chrome map-chrome--rail">
        <ZoomControls
          onZoomIn={handleZoomIn}
          onZoomOut={handleZoomOut}
          onRecenter={handleRecenter}
        />
        {!showMiniMap.value && (
          <button
            type="button"
            class="mini-map-toggle"
            onClick={() => (showMiniMap.value = true)}
            title="Show regional view"
            aria-label="Show regional view"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              aria-hidden="true"
            >
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <rect x="12" y="3" width="9" height="9" rx="1" />
            </svg>
          </button>
        )}
      </div>

      {/* BOTTOM STACK */}
      <div class="map-chrome map-chrome--bottom">
        {showHourly.value && <HourlyForecast />}
        <LegendChip open={legendOpen} activeLayer={activeLayer.value} />
        {activeLayer.value === "radar" && frames.value.length > 0 && (
          <AnimationControls
            isPlaying={isPlaying.value}
            onPlayPause={() => (isPlaying.value = !isPlaying.value)}
            frameIndex={frameIndex.value}
            totalFrames={frames.value.length}
            onFrameChange={handleFrameChange}
            speed={animationSpeed.value}
            onSpeedChange={(s) => (animationSpeed.value = s)}
            onStepBack={handleStepBack}
            onStepForward={handleStepForward}
          />
        )}
      </div>
      <MapAttribution />

      {
        /* HOISTED OUT OF THE CHROME WRAPPERS. `.map-chrome--rail` and
          `.map-chrome--bottom` carry a `translate` below 64rem, which makes
          them the containing block for `position: fixed` descendants and traps
          their z-index. These three must resolve against the viewport, so they
          are direct children of `.radar-container` (deck.css:29-34). */
      }
      <MiniMap
        latitude={latitude}
        longitude={longitude}
        mainMapBounds={mapBounds.value ?? undefined}
        isVisible={showMiniMap.value}
        onClose={() => (showMiniMap.value = false)}
      />

      <LegendPanel open={legendOpen} activeLayer={activeLayer.value} />

      <MapToolsPanel
        open={toolsOpen}
        triggerRef={toolsTrigger}
        showAlertPolygons={showAlertPolygons}
        showLightning={showLightning}
        showStormReports={stormReportsEnabled}
        showWind={windEnabled}
        showMiniMap={showMiniMap}
        showHourly={showHourly}
        stormReportCount={stormReports.length}
        lightningCount={flashes.length}
      />

      {mapLoaded.value && mapInstance.current && (
        <AlertPolygons
          map={mapInstance.current}
          visible={showAlertPolygons.value}
        />
      )}
      {mapLoaded.value && mapInstance.current && (
        <StormReports
          reports={stormReports}
          map={mapInstance.current}
          visible={stormReportsEnabled.value}
        />
      )}
    </div>
  );
}
