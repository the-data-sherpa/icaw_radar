import { eastern, lightning } from "@/lib/feeds.ts";
import { type Flash, flashAges, flashStyle } from "@/lib/lightning.ts";

export function LightningOverlay() {
  const data = lightning.data.value;
  if (!data) return null;
  const count = data.flashes.length;
  const failed = lightning.failed.value;
  return (
    <div class="lightning-count">
      <strong>
        {failed ? "Last known · " : data.partial ? "Partial · " : ""}
        {count || !failed && !data.partial
          ? `${count} satellite flash${count === 1 ? "" : "es"}`
          : "Satellite lightning"}
      </strong>
      <span>100 mi · 15 min · NOAA GOES-19</span>
      <span>Data through {eastern(data.through)} ET</span>
      {count > 0 && (
        <div class="flash-key">
          {flashAges.map((b) => (
            <span key={b.minutes}>
              <i style={{ background: b.color }} />
              {b.label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function generateLightningGeoJSON(flashes: Flash[], now: number) {
  return {
    type: "FeatureCollection",
    features: flashes.map((f) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [f.lon, f.lat] },
      properties: flashStyle(f.time, now),
    })),
  };
}

export function getLightningLayerConfig() {
  return {
    layers: [
      {
        id: "lightning-glow",
        type: "circle",
        source: "lightning",
        paint: {
          "circle-radius": 12,
          "circle-color": ["get", "color"],
          "circle-opacity": ["*", ["get", "opacity"], 0.55],
          "circle-blur": 0.85,
        },
      },
      {
        id: "lightning-core",
        type: "circle",
        source: "lightning",
        paint: {
          "circle-radius": 4.5,
          "circle-color": ["get", "color"],
          "circle-opacity": ["get", "opacity"],
          "circle-stroke-color": "#172035",
          "circle-stroke-width": 1,
          "circle-stroke-opacity": ["get", "opacity"],
        },
      },
    ],
  };
}
