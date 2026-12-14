import { alertCache } from "./cache.ts";

const NWS_API_BASE = "https://api.weather.gov";
const USER_AGENT = "ICAW-Radar/1.0 (weather@example.com)";

export interface WeatherAlert {
  id: string;
  event: string;
  headline: string;
  description: string;
  severity: "Extreme" | "Severe" | "Moderate" | "Minor" | "Unknown";
  urgency: "Immediate" | "Expected" | "Future" | "Past" | "Unknown";
  certainty: "Observed" | "Likely" | "Possible" | "Unlikely" | "Unknown";
  onset: string;
  expires: string;
  senderName: string;
  areaDesc: string;
  color: string;
  isEmergency: boolean;
}

/** Alert severity colors for display. */
export const ALERT_COLORS: Record<string, string> = {
  // Tornado
  "Tornado Warning": "#FF0000",
  "Tornado Watch": "#FFFF00",
  "Tornado Emergency": "#FF0000",

  // Severe Thunderstorm
  "Severe Thunderstorm Warning": "#FFA500",
  "Severe Thunderstorm Watch": "#DB7093",

  // Flash Flood
  "Flash Flood Warning": "#8B0000",
  "Flash Flood Watch": "#2E8B57",
  "Flash Flood Emergency": "#8B0000",

  // Flood
  "Flood Warning": "#00FF00",
  "Flood Watch": "#2E8B57",

  // Winter
  "Winter Storm Warning": "#FF69B4",
  "Winter Storm Watch": "#4682B4",
  "Blizzard Warning": "#FF4500",
  "Ice Storm Warning": "#8B008B",
  "Winter Weather Advisory": "#7B68EE",

  // Wind
  "High Wind Warning": "#DAA520",
  "Wind Advisory": "#D2B48C",

  // Heat
  "Excessive Heat Warning": "#C71585",
  "Heat Advisory": "#FF7F50",

  // Default
  default: "#808080",
};

/** Events classified as watches (dashed outline, lighter fill). */
export const WATCH_EVENTS = [
  "Tornado Watch",
  "Severe Thunderstorm Watch",
  "Flash Flood Watch",
  "Flood Watch",
  "Winter Storm Watch",
];

/** Events that trigger full-screen overlay. */
const EMERGENCY_EVENTS = [
  "Tornado Warning",
  "Tornado Emergency",
  "Severe Thunderstorm Warning",
  "Flash Flood Emergency",
  "Particularly Dangerous Situation",
];

export function getAlertColor(event: string): string {
  return ALERT_COLORS[event] || ALERT_COLORS.default;
}

export function isEmergencyAlert(event: string, headline: string): boolean {
  if (EMERGENCY_EVENTS.some((e) => event.includes(e))) {
    return true;
  }
  // Check for PDS in headline
  if (headline.toLowerCase().includes("particularly dangerous situation")) {
    return true;
  }
  return false;
}

interface Feature {
  id: string;
  geometry: unknown;
  properties: WeatherAlert & {
    geocode?: { UGC?: string[]; SAME?: string[] };
    affectedZones?: string[];
  };
}
interface Bulletin {
  features: Feature[];
  checked: number;
}
const pending = new Map<string, Promise<Bulletin>>();

// The list and geometry endpoints share a single validated NWS snapshot.
export function bulletin(state: string): Promise<Bulletin> {
  if (!/^[A-Z]{2}$/.test(state)) throw Error("Invalid state");
  const cached = alertCache.get(state) as Bulletin | null;
  if (cached) return Promise.resolve(cached);
  const running = pending.get(state);
  if (running) return running;
  const request = fetch(`${NWS_API_BASE}/alerts/active?area=${state}`, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/geo+json" },
    signal: AbortSignal.timeout(8000),
  }).then(async (res) => {
    if (!res.ok) throw Error(`NWS alerts HTTP ${res.status}`);
    const data = await res.json();
    if (
      !Array.isArray(data?.features) ||
      data.features.some((f: Feature) =>
        !f?.id || !f.properties?.event ||
        !Number.isFinite(Date.parse(f.properties.expires))
      )
    ) throw Error("Invalid alert response");
    const snapshot = { features: data.features, checked: Date.now() };
    alertCache.set(state, snapshot, 25);
    return snapshot;
  }).finally(() => pending.delete(state));
  pending.set(state, request);
  return request;
}

// Iredell county and public forecast zone. Include county-wide alerts without geometry.
function inIredell({ properties: p }: Feature) {
  const codes = p.geocode?.UGC ?? [];
  return codes.includes("NCC097") || codes.includes("NCZ036") ||
    p.geocode?.SAME?.some((code) => code.endsWith("37097")) ||
    p.affectedZones?.some((zone) => /\/(NCC097|NCZ036)$/.test(zone)) ||
    /\bIredell\b/i.test(p.areaDesc ?? "");
}
export function countyAlerts(features: Feature[]): WeatherAlert[] {
  const alerts = features.filter(inIredell).map((feature): WeatherAlert => {
    const props = feature.properties;
    return {
      id: feature.id,
      event: props.event,
      headline: props.headline || props.event,
      description: props.description || "",
      severity: props.severity || "Unknown",
      urgency: props.urgency || "Unknown",
      certainty: props.certainty || "Unknown",
      onset: props.onset,
      expires: props.expires,
      senderName: props.senderName,
      areaDesc: props.areaDesc,
      color: getAlertColor(props.event),
      isEmergency: isEmergencyAlert(props.event, props.headline || ""),
    };
  });

  // Sort by severity (emergencies first)
  alerts.sort((a, b) => {
    if (a.isEmergency && !b.isEmergency) return -1;
    if (!a.isEmergency && b.isEmergency) return 1;
    return 0;
  });

  return alerts;
}
