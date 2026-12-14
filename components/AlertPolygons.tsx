import { eastern, record, zones } from "@/lib/feeds.ts";
import type { AlertGeoProperties as Properties } from "@/lib/alert-geo-service.ts";
import { useSignal } from "@preact/signals";
import { useEffect, useLayoutEffect, useRef } from "preact/hooks";

interface AlertPolygonsProps {
  // deno-lint-ignore no-explicit-any
  map: any;
  visible: boolean;
}

const SOURCE_ID = "alert-polygons-source";
const FILL_LAYER = "alert-polygons-fill";
const OUTLINE_LAYER = "alert-polygons-outline";
const DASH_LAYER = "alert-polygons-outline-dash";
const LABEL_LAYER = "alert-polygons-label";

/** The deck breakpoint. MUST stay identical to the `@media (max-width: 63.999rem)`
 * condition in static/styles/deck.css, which is what actually docks the popup. */
const DECK_QUERY = "(max-width: 63.999rem)";

type Point = { x: number; y: number };
type Hit = {
  features?: { properties: Properties }[];
  point: Point;
  lngLat: { lng: number; lat: number };
};
const empty = { type: "FeatureCollection", features: [] };
function id(p: Properties) {
  return p.id || p.headline + p.expires;
}
function hits(e: Hit) {
  return [
    ...new Map((e.features ?? []).map(({ properties: p }) => [id(p), p]))
      .values(),
  ];
}

export function AlertPolygons({ map, visible }: AlertPolygonsProps) {
  const selected = useSignal<{ ids: string[]; anchor: Hit["lngLat"] } | null>(
    null,
  );
  const hover = useSignal<
    { names: string; point: Point; color: string } | null
  >(null);
  const tooltip = useRef<HTMLDivElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const data = zones.data.value;
  const coarse = globalThis.matchMedia?.("(pointer: coarse)").matches;
  const dock = useSignal(globalThis.matchMedia?.(DECK_QUERY).matches ?? false);
  useEffect(() => {
    const mq = matchMedia(DECK_QUERY);
    const resize = () => dock.value = mq.matches;
    mq.addEventListener("change", resize);
    return () => mq.removeEventListener("change", resize);
  }, []);
  // The parent mounts this component after style initialization. Tile loads and
  // camera transitions do not invalidate the style or the delegated listeners.
  useEffect(() => {
    map.addSource(SOURCE_ID, { type: "geojson", data: empty });
    // Semi-transparent fill — lighter for watches, heavier for warnings
    map.addLayer(
      {
        id: FILL_LAYER,
        type: "fill",
        source: SOURCE_ID,
        paint: {
          "fill-color": ["get", "color"],
          "fill-opacity": [
            "case",
            ["==", ["get", "isWatch"], true],
            0.08,
            0.15,
          ],
        },
      },
      "carto-labels-layer",
    );

    // Solid colored outline for warnings (non-watches)
    map.addLayer(
      {
        id: OUTLINE_LAYER,
        type: "line",
        source: SOURCE_ID,
        filter: ["==", ["get", "isWatch"], false],
        paint: {
          "line-color": ["get", "color"],
          "line-width": 2.5,
        },
      },
      "carto-labels-layer",
    );

    // Dashed outline for watches
    map.addLayer(
      {
        id: DASH_LAYER,
        type: "line",
        source: SOURCE_ID,
        filter: ["==", ["get", "isWatch"], true],
        paint: {
          "line-color": ["get", "color"],
          "line-width": 2.5,
          "line-dasharray": [4, 3],
        },
      },
      "carto-labels-layer",
    );

    // Always-on label so a polygon is self-identifying without any
    // interaction. Touch only — see the `coarse` note above.
    if (coarse) {
      map.addLayer({
        id: LABEL_LAYER,
        type: "symbol",
        source: SOURCE_ID,
        layout: {
          "text-field": ["get", "event"],
          "text-font": ["Open Sans Bold"],
          "text-size": 11,
          "text-max-width": 9,
          "text-padding": 4,
        },
        paint: {
          "text-color": "#ffffff",
          "text-halo-color": "#000000",
          "text-halo-width": 2,
        },
      });
    }

    const click = (e: Hit) => {
      const features = map.queryRenderedFeatures(e.point, {
        layers: [FILL_LAYER],
      });
      const ids = hits({ ...e, features }).map(id);
      selected.value = ids.length ? { ids, anchor: e.lngLat } : null;
      leave();
    };
    const move = (e: Hit) => {
      if (!matchMedia("(any-hover: hover)").matches) return;
      const matches = hits(e);
      if (!matches.length) return;
      map.getCanvas().style.cursor = "pointer";
      hover.value = {
        names: matches.map((p) => p.event).join(" · "),
        color: matches[0].color,
        point: e.point,
      };
    };
    const leave = () => {
      map.getCanvas().style.cursor = "";
      hover.value = null;
    };
    map.on("click", click);
    map.on("mousemove", FILL_LAYER, move);
    map.on("mouseleave", FILL_LAYER, leave);
    map.on("movestart", leave);
    return () => {
      map.off("click", click);
      map.off("mousemove", FILL_LAYER, move);
      map.off("mouseleave", FILL_LAYER, leave);
      map.off("movestart", leave);
      if (!map.getStyle()) return;
      for (
        const layer of [LABEL_LAYER, DASH_LAYER, OUTLINE_LAYER, FILL_LAYER]
      ) if (map.getLayer(layer)) map.removeLayer(layer);
      if (map.getSource(SOURCE_ID)) map.removeSource(SOURCE_ID);
    };
  }, [map]);
  useEffect(() => {
    const source = map.getSource(SOURCE_ID);
    if (!source) return;
    const start = Date.now();
    const ready = (e: { sourceId: string; isSourceLoaded: boolean }) => {
      if (e.sourceId !== SOURCE_ID || !e.isSourceLoaded) return;
      map.off("sourcedata", ready);
      if (visible && data) {
        record(
          "Interactive zones",
          data.features.length + " polygons",
          start,
          Date.now(),
        );
      }
    };
    map.on("sourcedata", ready);
    source.setData(visible && data ? data : empty);
    hover.value = null;
    map.getCanvas().style.cursor = "";
    if (
      !visible ||
      !data?.features.some((f) =>
        selected.peek()?.ids.includes(id(f.properties))
      )
    ) selected.value = null;
    return () => {
      map.off("sourcedata", ready);
    };
  }, [map, visible, data]);
  const selection = selected.value;
  const matches =
    data?.features.filter((f) => selection?.ids.includes(id(f.properties))) ??
      [];
  useLayoutEffect(() => {
    const el = popup.current;
    if (!el || !selection) return;
    const position = () => {
      if (dock.value) {
        el.style.left = "";
        el.style.top = "";
        return;
      }
      const { x, y } = map.project(selection.anchor);
      const { width, height } = map.getCanvas().getBoundingClientRect();
      if (x < 0 || x > width || y < 0 || y > height) {
        selected.value = null;
        return;
      }
      const left = Math.max(
        8,
        Math.min(x - el.offsetWidth / 2, width - el.offsetWidth - 8),
      );
      const top = y > el.offsetHeight + 12 ? y - el.offsetHeight - 10 : y + 10;
      const clamped = Math.max(8, Math.min(top, height - el.offsetHeight - 8));
      // Keep the close button clear of the fixed county alert control.
      const county = document.querySelector(".county-alerts")
        ?.getBoundingClientRect();
      const right = map.getCanvas().getBoundingClientRect().right;
      el.style.left = (county && clamped < county.bottom
        ? Math.min(left, width - (right - county.left) - el.offsetWidth - 8)
        : left) + "px";
      el.style.top = clamped + "px";
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        selected.value = null;
      }
    };
    position();
    map.on("move", position);
    map.on("resize", position);
    document.addEventListener("keydown", key);
    return () => {
      map.off("move", position);
      map.off("resize", position);
      document.removeEventListener("keydown", key);
    };
  }, [selection, data, dock.value, map]);
  const tip = hover.value;
  useLayoutEffect(() => {
    const el = tooltip.current;
    if (!el || !tip) return;
    const { width, height } = map.getCanvas().getBoundingClientRect();
    const x = tip.point.x - el.offsetWidth / 2;
    const y = tip.point.y > el.offsetHeight + 12
      ? tip.point.y - el.offsetHeight - 8
      : tip.point.y + 12;
    el.style.left = Math.max(6, Math.min(x, width - el.offsetWidth - 6)) + "px";
    el.style.top = Math.max(6, Math.min(y, height - el.offsetHeight - 6)) +
      "px";
  }, [tip, map]);
  if (!visible) return null;
  return (
    <>
      {tip && !selection && (
        <div
          class="alert-tooltip"
          ref={tooltip}
        >
          <span class="alert-tooltip-dot" style={{ background: tip.color }} />
          {tip.names}
        </div>
      )}
      {matches.length > 0 && (
        <div
          class="alert-popup"
          data-anchor={dock.value ? "dock" : "float"}
          ref={popup}
        >
          {matches.map(({ properties: a }) => (
            <div key={id(a)}>
              <div class="alert-popup-event">{a.event}</div>
              <div class="alert-popup-headline">{a.headline}</div>
              <div class="alert-popup-area">{a.areaDesc}</div>
              <div class="alert-popup-expires">
                Expires {eastern(a.expires, true)} ET
              </div>
            </div>
          ))}
          <button
            class="popup-close"
            type="button"
            onClick={() => selected.value = null}
            aria-label="Close alert details"
          >
            ×
          </button>
        </div>
      )}
    </>
  );
}
