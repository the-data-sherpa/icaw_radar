import {
  bulletin,
  getAlertColor,
  isEmergencyAlert,
  WATCH_EVENTS,
} from "./alert-service.ts";

/** Geometry types that MapLibre fill/line layers can render. */
const SUPPORTED_GEOMETRY_TYPES = new Set(["Polygon", "MultiPolygon"]);

/**
 * Normalizes a GeoJSON geometry to a Polygon or MultiPolygon.
 * Extracts polygon members from GeometryCollections; returns null for unsupported types.
 */
// deno-lint-ignore no-explicit-any
function normalizeGeometry(geometry: any): any | null {
  if (!geometry) return null;

  if (SUPPORTED_GEOMETRY_TYPES.has(geometry.type)) {
    return geometry;
  }

  if (
    geometry.type === "GeometryCollection" && Array.isArray(geometry.geometries)
  ) {
    const polygons = geometry.geometries.filter(
      // deno-lint-ignore no-explicit-any
      (g: any) => SUPPORTED_GEOMETRY_TYPES.has(g.type),
    );
    if (polygons.length === 0) return null;
    if (polygons.length === 1) return polygons[0];
    // Merge into a single MultiPolygon
    const coordinates = polygons.flatMap(
      // deno-lint-ignore no-explicit-any
      (g: any) => g.type === "Polygon" ? [g.coordinates] : g.coordinates,
    );
    return { type: "MultiPolygon", coordinates };
  }

  return null;
}

/** GeoJSON Feature properties for alert polygons. */
export interface AlertGeoProperties {
  id: string;
  event: string;
  headline: string;
  color: string;
  isWatch: boolean;
  isEmergency: boolean;
  severity: string;
  expires: string;
  areaDesc: string;
}

/** Minimal GeoJSON FeatureCollection shape. */
export interface FeatureCollection {
  type: "FeatureCollection";
  features: {
    type: "Feature";
    geometry: unknown;
    properties: AlertGeoProperties;
  }[];
}
export async function getAlertGeoJSON(state: string) {
  const data = await bulletin(state);
  const collection: FeatureCollection = {
    type: "FeatureCollection",
    features: [],
  };
  for (const feature of data.features) {
    const geometry = normalizeGeometry(feature.geometry);
    if (!geometry) continue;
    const props = feature.properties;
    const event: string = props.event || "Unknown";
    const headline: string = props.headline || event;

    collection.features.push({
      type: "Feature" as const,
      geometry,
      properties: {
        id: feature.id,
        event,
        headline,
        color: getAlertColor(event),
        isWatch: WATCH_EVENTS.includes(event),
        isEmergency: isEmergencyAlert(event, headline),
        severity: props.severity || "Unknown",
        expires: props.expires || "",
        areaDesc: props.areaDesc || "",
      } satisfies AlertGeoProperties,
    });
  }
  return { collection, checked: data.checked };
}
