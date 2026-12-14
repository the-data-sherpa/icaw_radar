import { flashStyle } from "@/lib/lightning.ts";
import {
  RadarStatus,
  RadarTime,
  shortcutAllowed,
  useOverlays,
  useRadar,
} from "@/components/RadarStatus.tsx";
import { trackTiles } from "@/lib/imagery.ts";
import { record, zones } from "@/lib/feeds.ts";
import { useSignal } from "@preact/signals";
import { useEffect, useRef } from "preact/hooks";
import { LayerControl } from "@/components/LayerControl.tsx";
import { AnimationControls } from "@/components/AnimationControls.tsx";
import { ZoomControls } from "@/components/ZoomControls.tsx";
import { AudioToggle } from "@/components/AudioToggle.tsx";
import { audioAlerts } from "@/lib/audio-alerts.ts";
import { FeatureToggles } from "@/components/FeatureToggles.tsx";
import { MapToolsSheet } from "@/components/MapToolsSheet.tsx";
import { LegendSheet } from "@/components/LegendSheet.tsx";
import { WindField } from "@/components/WindField.tsx";
import { LightningOverlay } from "@/components/LightningOverlay.tsx";
import HourlyForecast from "@/islands/HourlyForecast.tsx";
import { MapAttribution } from "./MapAttribution.tsx";
import { CARTO_ATTRIBUTION, getCartoTileUrl } from "@/lib/basemap.ts";
import { createCartoLeafletLayer } from "@/lib/leaflet-basemap.ts";

// ============================================================================
// Types
// ============================================================================

interface LeafletFallbackMapProps {
  latitude: number;
  longitude: number;
  zoom?: number;
  onFailure: () => void;
}

/** Mirrors islands/RadarMap.tsx — the saved view is bucketed by viewport width. */
function getViewKey(): string {
  return `radar-map-view:${
    (globalThis.innerWidth ?? 1920) < 1024 ? "sm" : "lg"
  }`;
}

const REPORT_COLORS: Record<string, string> = {
  tornado: "#ff0000",
  hail: "#00aaff",
  wind: "#ff8800",
  flood: "#00ff88",
  other: "#ffff00",
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// deno-lint-ignore no-explicit-any
type LeafletMap = any;
// deno-lint-ignore no-explicit-any
type LeafletTileLayer = any;
// deno-lint-ignore no-explicit-any
type LeafletGeoJSON = any;

/**
 * Leaflet-based radar map fallback for browsers without WebGL support.
 * Provides core functionality: basemap, radar animation, overlays, and layer switching.
 * Uses DOM/SVG rendering instead of WebGL.
 */
export function LeafletFallbackMap(
  { latitude, longitude, zoom = 7, onFailure }: LeafletFallbackMapProps,
) {
  const mapContainer = useRef<HTMLDivElement>(null);
  const mapLoaded = useSignal(false);
  const mapRef = useRef<LeafletMap>(null);

  // Overlay refs
  const boundaryLayer = useRef<LeafletGeoJSON>(null);
  const citiesLayer = useRef<LeafletGeoJSON>(null);

  // Feature toggles (simplified for fallback — no lightning glow, no wind particles)
  const showLightning = useSignal(false);
  const showHourly = useSignal(false);
  const showAlertPolygons = useSignal(true);
  const windEnabled = useSignal(false);
  const stormReportsEnabled = useSignal(false);
  const showMiniMap = useSignal(false);
  const toolsOpen = useSignal(false);
  const mapBounds = useSignal<
    { north: number; south: number; east: number; west: number } | null
  >(null);

  // Alert polygon Leaflet layer ref
  const alertLayer = useRef<LeafletGeoJSON>(null);
  const lightningGroup = useRef<LeafletGeoJSON>(null);
  const stormGroup = useRef<LeafletGeoJSON>(null);

  const { windData, stormReports, flashes, flashTime } = useOverlays(
    windEnabled.value,
    showAlertPolygons.value,
    showLightning.value,
  );
  const reduceMotion =
    globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ??
      false;
  const view = useRadar(
    mapLoaded.value ? mapRef.current : null,
    true,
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

  const data = zones.data.value;
  useEffect(() => {
    // deno-lint-ignore no-explicit-any
    const L = (globalThis as any).L;
    const map = mapRef.current;
    if (
      !mapLoaded.value || !map || !showAlertPolygons.value ||
      !data?.features.length
    ) return;
    const start = Date.now();
    alertLayer.current = L.geoJSON(data, {
      style: (
        feature: { properties: { color: string; isWatch: boolean } },
      ) => ({
        color: feature.properties.color,
        weight: 2.5,
        opacity: 1,
        fillColor: feature.properties.color,
        fillOpacity: feature.properties.isWatch ? 0.08 : 0.15,
        dashArray: feature.properties.isWatch ? "8, 6" : undefined,
      }),
      onEachFeature: (
        feature: {
          properties: {
            event: string;
            headline: string;
            color: string;
            areaDesc: string;
            expires: string;
          };
        },
        layer: {
          bindTooltip: (name: string, options: Record<string, unknown>) => void;
          bindPopup: (html: string, opts?: Record<string, unknown>) => void;
        },
      ) => {
        const p = feature.properties;
        layer.bindTooltip(escapeHtml(p.event), { sticky: true });
        const expiryStr = p.expires
          ? new Date(p.expires).toLocaleString("en-US", {
            timeZone: "America/New_York",
            month: "short",
            day: "numeric",
            hour: "numeric",
            minute: "2-digit",
            hour12: true,
          })
          : "";
        // Escaped: this is third-party (NWS) text going into innerHTML.
        layer.bindPopup(
          `<div class="alert-popup-leaflet">
                <div style="color:${
            escapeHtml(p.color)
          };font-weight:700;font-size:14px;margin-bottom:4px">${
            escapeHtml(p.event)
          }</div>
                <div style="font-size:12px;margin-bottom:4px">${
            escapeHtml(p.headline)
          }</div>
                ${
            p.areaDesc
              ? `<div style="font-size:11px;opacity:0.8;margin-bottom:4px">${
                escapeHtml(p.areaDesc)
              }</div>`
              : ""
          }
                ${
            expiryStr
              ? `<div style="font-size:11px;opacity:0.7">Expires ET: ${
                escapeHtml(expiryStr)
              }</div>`
              : ""
          }
              </div>`,
          { maxWidth: 300 },
        );
      },
    }).addTo(map);
    record(
      "Interactive zones",
      data.features.length + " polygons",
      start,
      Date.now(),
    );
    return () => {
      alertLayer.current?.remove();
      alertLayer.current = null;
    };
  }, [mapLoaded.value, showAlertPolygons.value, data]);
  useEffect(() => {
    // deno-lint-ignore no-explicit-any
    const L = (globalThis as any).L;
    const map = mapRef.current;
    if (!mapLoaded.value || !map) return;
    if (lightningGroup.current && map.hasLayer(lightningGroup.current)) {
      map.removeLayer(lightningGroup.current);
    }
    if (!showLightning.value || flashes.length === 0) return;

    lightningGroup.current = L.layerGroup(
      flashes.map((flash) => {
        const { color, opacity } = flashStyle(flash.time, flashTime);
        return L.circleMarker([flash.lat, flash.lon], {
          radius: 4.5,
          color: "#172035",
          weight: 1,
          fillColor: color,
          fillOpacity: opacity,
          opacity,
          interactive: false,
        });
      }),
    ).addTo(map);

    return () => {
      if (lightningGroup.current && map.hasLayer(lightningGroup.current)) {
        map.removeLayer(lightningGroup.current);
      }
    };
  }, [mapLoaded.value, showLightning.value, flashes, flashTime]);

  // Storm reports. Each report gets a visible dot plus an oversized invisible
  // hit circle, so the tap target is ~44px instead of ~16px.
  useEffect(() => {
    // deno-lint-ignore no-explicit-any
    const L = (globalThis as any).L;
    const map = mapRef.current;
    if (!L || !map) return;

    if (stormGroup.current && map.hasLayer(stormGroup.current)) {
      map.removeLayer(stormGroup.current);
    }
    if (!stormReportsEnabled.value || stormReports.length === 0) return;

    // deno-lint-ignore no-explicit-any
    const markers: any[] = [];
    for (const report of stormReports) {
      const color = REPORT_COLORS[report.type] ?? REPORT_COLORS.other;
      markers.push(
        L.circleMarker([report.lat, report.lon], {
          radius: 8,
          color: "#ffffff",
          weight: 2,
          fillColor: color,
          fillOpacity: 0.9,
          interactive: false,
        }),
      );
      const when = new Date(report.time).toLocaleString("en-US", {
        timeZone: "America/New_York",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
      });
      const place = [report.city, report.county && `${report.county} County`]
        .filter(Boolean).join(", ");
      markers.push(
        L.circleMarker([report.lat, report.lon], {
          radius: 22,
          opacity: 0,
          fillOpacity: 0,
          interactive: true,
        }).bindPopup(
          `<div class="storm-report-popup-leaflet">
            <div style="color:${color};font-weight:700;font-size:14px">${
            escapeHtml(report.type)
          }</div>
            <div style="font-size:12px">${escapeHtml(when)}</div>
            ${
            report.magnitude
              ? `<div style="font-size:12px">${
                escapeHtml(report.magnitude)
              }</div>`
              : ""
          }
            ${
            place
              ? `<div style="font-size:11px;opacity:0.8">${
                escapeHtml(place)
              }</div>`
              : ""
          }
            ${
            report.remarks
              ? `<div style="font-size:11px;opacity:0.8">${
                escapeHtml(report.remarks)
              }</div>`
              : ""
          }
          </div>`,
          { maxWidth: 280 },
        ),
      );
    }
    stormGroup.current = L.layerGroup(markers).addTo(map);

    return () => {
      if (stormGroup.current && map.hasLayer(stormGroup.current)) {
        map.removeLayer(stormGroup.current);
      }
    };
  }, [mapLoaded.value, stormReportsEnabled.value, stormReports]);

  // Initialize Leaflet map
  useEffect(() => {
    if (!mapContainer.current) return;

    // deno-lint-ignore no-explicit-any
    const L = (globalThis as any).L;
    if (!L) {
      onFailure();
      return;
    }

    // Load saved view state
    let initialZoom = zoom;
    let initialCenter: [number, number] = [latitude, longitude];
    try {
      const saved = localStorage.getItem(getViewKey());
      if (saved) {
        const { lng, lat, zoom: savedZoom } = JSON.parse(saved);
        if (lng && lat && savedZoom) {
          initialZoom = savedZoom;
          initialCenter = [lat, lng];
        }
      }
    } catch { /* ignore */ }

    // GESTURE POLICY: no cooperative-gesture equivalent is configured, and
    // none is wanted. The document does not scroll below 64rem, so one-finger
    // pan cannot steal a page scroll. Leaflet has no rotation or pitch at all,
    // so the MapLibre dragRotate/touchPitch lockdown has no counterpart here.
    // `tap` handling is left at Leaflet's default: it is what makes popups
    // openable on iOS.
    const start = Date.now();
    let map: LeafletMap;
    try {
      map = L.map(mapContainer.current, {
        center: initialCenter,
        zoom: initialZoom,
        zoomControl: false,
        attributionControl: false,
      });
    } catch {
      onFailure();
      return;
    }
    const base = createCartoLeafletLayer(
      L,
      getCartoTileUrl("dark_nolabels", "{s}"),
      { subdomains: "abc", maxZoom: 19, attribution: CARTO_ATTRIBUTION },
    );
    const baseTracker = trackTiles(
      map,
      base,
      true,
      "Leaflet background",
      (state) => view.background.value = state,
    );
    base.addTo(map);
    // Labels on top (high zIndex)
    createCartoLeafletLayer(
      L,
      getCartoTileUrl("dark_only_labels", "{s}"),
      { subdomains: "abc", maxZoom: 19, pane: "overlayPane" },
    ).addTo(map);

    // Iredell County Boundary
    fetch("/iredell-boundary.json")
      .then((r) => r.json())
      .then((data) => {
        boundaryLayer.current = L.geoJSON(data, {
          style: {
            color: "#FFFF00",
            weight: 2,
            opacity: 0.8,
            fillOpacity: 0,
            interactive: false,
          },
        }).addTo(map);
      })
      .catch((e) => console.error("Failed to load boundary:", e));

    // Iredell Cities
    fetch("/iredell-cities.json")
      .then((r) => r.json())
      .then((data) => {
        citiesLayer.current = L.geoJSON(data, {
          pointToLayer: (
            _feature: { properties: { name: string } },
            latlng: { lat: number; lng: number },
          ) => {
            return L.circleMarker(latlng, {
              interactive: false,
              radius: 3,
              fillColor: "#ffffff",
              color: "#000000",
              weight: 1,
              fillOpacity: 1,
            });
          },
          onEachFeature: (
            feature: { properties: { name: string } },
            layer: {
              bindTooltip: (
                name: string,
                opts: Record<string, unknown>,
              ) => void;
            },
          ) => {
            if (feature.properties?.name) {
              layer.bindTooltip(feature.properties.name, {
                permanent: true,
                direction: "bottom",
                offset: [0, 8],
                className: "leaflet-city-label",
              });
            }
          },
        }).addTo(map);
      })
      .catch((e) => console.error("Failed to load cities:", e));

    // Range Rings
    const ringFeatures = [10, 25, 50].map((miles) => {
      const radiusKm = miles * 1.60934;
      const points = 64;
      const coords: [number, number][] = [];
      for (let i = 0; i <= points; i++) {
        const angle = (i / points) * 2 * Math.PI;
        const dx = (radiusKm / 111.32) * Math.cos(angle);
        const dy = (radiusKm /
          (111.32 * Math.cos((latitude * Math.PI) / 180))) *
          Math.sin(angle);
        coords.push([latitude + dx, longitude + dy]);
      }
      return coords;
    });

    ringFeatures.forEach((coords) => {
      L.polyline(coords, {
        interactive: false,
        color: "rgba(255, 255, 255, 0.3)",
        weight: 1,
        dashArray: "8, 8",
      }).addTo(map);
    });

    // Save view state on move (debounced — a touch flick settles repeatedly)
    // and publish bounds for the wind overlay.
    let saveTimer = 0;
    const publishBounds = () => {
      const b = map.getBounds();
      mapBounds.value = {
        north: b.getNorth(),
        south: b.getSouth(),
        east: b.getEast(),
        west: b.getWest(),
      };
    };
    publishBounds();
    map.on("moveend", () => {
      const center = map.getCenter();
      const z = map.getZoom();
      publishBounds();
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        try {
          localStorage.setItem(
            getViewKey(),
            JSON.stringify({ lng: center.lng, lat: center.lat, zoom: z }),
          );
        } catch { /* private mode / quota */ }
      }, 400) as unknown as number;
    });

    record("Map startup", "ready", start, Date.now());
    mapRef.current = map;
    mapLoaded.value = true;

    // Leaflet 1.9 binds only `window.resize`; it has NO ResizeObserver. A
    // detent change or an orientation change therefore leaves it with a stale
    // pixel origin (tiles offset, clicks landing in the wrong place).
    let resizeTimer = 0;
    const ro = new ResizeObserver(() => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(
        () => map.invalidateSize({ animate: false }),
        80,
      ) as unknown as number;
    });
    ro.observe(mapContainer.current);

    const onDetent = () => map.invalidateSize({ animate: false });
    const onOrient = () =>
      requestAnimationFrame(() =>
        requestAnimationFrame(() => map.invalidateSize({ animate: false }))
      );
    globalThis.addEventListener("icaw:detent", onDetent);
    globalThis.addEventListener("orientationchange", onOrient);

    return () => {
      clearTimeout(saveTimer);
      clearTimeout(resizeTimer);
      ro.disconnect();
      globalThis.removeEventListener("icaw:detent", onDetent);
      globalThis.removeEventListener("orientationchange", onOrient);
      baseTracker.stop();
      map.remove();
      mapRef.current = null;
    };
  }, [latitude, longitude, zoom]);

  // Keyboard shortcuts
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (!shortcutAllowed(e)) return;
      if (
        !frames.value.length &&
        ["ArrowLeft", "ArrowRight", " "].includes(e.key)
      ) {
        return;
      }

      switch (e.key) {
        case " ":
          e.preventDefault();
          isPlaying.value = !isPlaying.value;
          break;
        case "ArrowLeft":
          e.preventDefault();
          if (frameIndex.value < frames.value.length - 1) {
            handleStepBack();
          }
          break;
        case "ArrowRight":
          e.preventDefault();
          if (frameIndex.value > 0) {
            handleStepForward();
          }
          break;
        case "r":
        case "R":
          if (activeLayer.value === "radar") activeLayer.value = "precip";
          else if (activeLayer.value === "precip") {
            activeLayer.value = "velocity";
          } else activeLayer.value = "radar";
          break;
        case "a":
        case "A":
          showAlertPolygons.value = !showAlertPolygons.value;
          break;
      }
    }

    globalThis.addEventListener("keydown", handleKeyDown);
    return () => globalThis.removeEventListener("keydown", handleKeyDown);
  }, []);

  function handleZoomIn() {
    mapRef.current?.zoomIn();
  }

  function handleZoomOut() {
    mapRef.current?.zoomOut();
  }

  function handleRecenter() {
    mapRef.current?.setView([latitude, longitude], zoom, {
      animate: !reduceMotion,
    });
    try {
      localStorage.removeItem(getViewKey());
    } catch { /* private mode */ }
  }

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
        /* TOP RAIL — same three `.map-chrome` wrappers, same order, as
          islands/RadarMap.tsx, so every responsive rule applies here too. */
      }
      <div class="map-chrome map-chrome--top">
        <div class="map-status-cluster">
          <RadarTime view={view} />
          <AudioToggle
            onToggle={(enabled) => {
              if (enabled) audioAlerts.enable();
              else audioAlerts.disable();
            }}
          />
        </div>
        <MapToolsSheet
          open={toolsOpen}
          showAlertPolygons={showAlertPolygons}
          showLightning={showLightning}
          showStormReports={stormReportsEnabled}
          showWind={windEnabled}
          showMiniMap={showMiniMap}
          showHourly={showHourly}
          stormReportCount={stormReports.length}
          lightningCount={flashes.length}
        />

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

        {
          /* Regional View is the ONE feature this path genuinely cannot
            provide: the mini-map is a second MapLibre instance. It is marked
            unavailable rather than left as a control that silently no-ops. */
        }
        <FeatureToggles
          showAlertPolygons={showAlertPolygons}
          showLightning={showLightning}
          showStormReports={stormReportsEnabled}
          showWind={windEnabled}
          showMiniMap={showMiniMap}
          showHourly={showHourly}
          unavailable={["Regional View"]}
        />
      </div>

      {/* RIGHT RAIL */}
      <div class="map-chrome map-chrome--rail">
        <ZoomControls
          onZoomIn={handleZoomIn}
          onZoomOut={handleZoomOut}
          onRecenter={handleRecenter}
        />
      </div>

      {/* BOTTOM STACK */}
      <div class="map-chrome map-chrome--bottom">
        {showHourly.value && <HourlyForecast />}
        <LegendSheet
          activeLayer={activeLayer.value}
          windEnabled={windEnabled.value}
        />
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
    </div>
  );
}
