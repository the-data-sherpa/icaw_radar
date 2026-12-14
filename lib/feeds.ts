import { signal } from "@preact/signals";
import { useEffect } from "preact/hooks";
import type { WeatherAlert } from "./alert-service.ts";
import type { FeatureCollection } from "./alert-geo-service.ts";
import type { CurrentConditions } from "./nws-api.ts";
import type { RadarFrame } from "./radar-service.ts";
import type { StormReport } from "@/components/StormReports.tsx";
import { type LightningData, WINDOW_MS } from "./lightning.ts";

export type HourData = {
  hour: string;
  day: string;
  timestamp: number;
  temp: number | null;
  precipChance: number | null;
  icon: string;
  conditions: string;
  isNow: boolean;
};
type WindPoint = { lat: number; lon: number; speed: number; direction: number };
type Astronomy = {
  sunrise: string;
  sunset: string;
  sunriseHour: number;
  sunsetHour: number;
  moonPhase: string;
  moonEmoji: string;
  moonIllumination: number;
  isDaytime: boolean;
  sunProgress: number;
  solarNoon: string;
  dayLength: string;
};

export function eastern(time: number | string, date = false) {
  return new Date(time).toLocaleString("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
    minute: "2-digit",
    ...(date ? { month: "short", day: "numeric" } : {}),
  });
}
export function temperature(t: number | null | undefined, unit = "°F") {
  return Number.isFinite(t) ? `${t}${unit}` : "Temperature unavailable";
}
export interface Metric {
  result: string;
  attempt: number;
  success?: number;
  duration?: number;
  source?: string;
  failures: number;
  recoveries: number;
  failedTiles: number;
}
// Bounded, per-tab diagnostics. Never collect URLs, coordinates or credentials.
export const diagnostics = signal<Record<string, Metric>>({});
export function record(
  name: string,
  result: string,
  attempt = Date.now(),
  success?: number,
  source?: string,
  failedTiles = 0,
) {
  const prev = diagnostics.peek()[name];
  const failed = ["failed", "timeout", "partial", "unavailable"].includes(
    result,
  );
  diagnostics.value = {
    ...diagnostics.peek(),
    [name]: {
      attempt,
      result,
      success: success ?? prev?.success,
      duration: Math.round(Date.now() - attempt),
      source: source ?? prev?.source,
      failedTiles: (prev?.failedTiles ?? 0) + failedTiles,
      failures: (prev?.failures ?? 0) + Number(failed),
      recoveries: (prev?.recoveries ?? 0) +
        Number(
          !!success && !failed &&
            ["failed", "timeout", "partial", "unavailable"].includes(
              prev?.result,
            ),
        ),
    },
  };
}

export class Feed<T> {
  data = signal<T | null>(null);
  failed = signal(false);
  loading = signal(false);
  checked = signal(0);
  private users = 0;
  private timer = 0;
  private expiry = 0;
  constructor(
    readonly name: string,
    readonly url: string,
    readonly interval: number,
    private parse: (body: T) => T,
    private prune?: (data: T) => { value: T; next: number },
    private sourceTime?: (data: T) => string,
    private result?: (data: T) => string,
  ) {}
  private expire = () => {
    clearTimeout(this.expiry);
    const data = this.data.peek();
    if (!data || !this.prune) return;
    const { value, next } = this.prune(data);
    this.data.value = value;
    if (Number.isFinite(next) && this.users) {
      this.expiry = setTimeout(
        this.expire,
        Math.min(86400000, Math.max(1, next - Date.now() + 1)),
      );
    }
  };
  refresh = async () => {
    if (this.loading.peek()) return;
    const start = Date.now();
    this.loading.value = true;
    this.expire();
    try {
      const response = await fetch(this.url, {
        signal: AbortSignal.timeout(12000),
        cache: this.failed.peek() ? "reload" : "default",
      });
      if (!response.ok) throw Error("Request failed");
      const data = this.parse(await response.json());
      const checked = Number(response.headers.get("X-Checked-At")) ||
        Date.now();
      // An unchanged poll should leave a hovered polygon or open popup alone.
      if (
        !this.prune || JSON.stringify(this.data.peek()) !== JSON.stringify(data)
      ) {
        this.data.value = data;
      }
      this.checked.value = checked;
      this.failed.value = false;
      this.expire();
      const displayed = this.data.peek()!;
      record(
        this.name,
        this.result?.(displayed) ??
          (Array.isArray(displayed) && !displayed.length ? "empty" : "ok"),
        start,
        checked,
        this.sourceTime?.(data),
      );
    } catch (e) {
      this.failed.value = true;
      record(
        this.name,
        e instanceof DOMException && e.name === "TimeoutError"
          ? "timeout"
          : "failed",
        start,
      );
    } finally {
      this.loading.value = false;
    }
  };
  private resume = () => {
    if (!document.hidden) this.refresh();
  };
  subscribe = () => {
    if (++this.users === 1) {
      this.resume();
      this.timer = setInterval(this.resume, this.interval);
      document.addEventListener("visibilitychange", this.resume);
    }
    return () => {
      if (--this.users === 0) {
        clearInterval(this.timer);
        clearTimeout(this.expiry);
        document.removeEventListener("visibilitychange", this.resume);
      }
    };
  };
}
export function useFeed<T>(feed: Feed<T>, enabled = true) {
  useEffect(() => enabled ? feed.subscribe() : undefined, [feed, enabled]);
  return feed;
}
function valid<T>(data: T, condition: boolean) {
  if (!condition) throw Error("Invalid data");
  return data;
}
function prune<T>(rows: T[], time: (r: T) => number) {
  const now = Date.now();
  const remaining = rows.filter((r) => time(r) > now);
  return {
    value: remaining.length === rows.length ? rows : remaining,
    next: Math.min(...remaining.map(time)),
  };
}
export const alerts = new Feed<WeatherAlert[]>(
  "Iredell alerts",
  "/api/alerts",
  30000,
  (a) =>
    valid(
      a,
      Array.isArray(a) &&
        a.every((x) =>
          !!x.id && !!x.event && Number.isFinite(Date.parse(x.expires))
        ),
    ),
  (a) => prune(a, (x) => Date.parse(x.expires)),
);
export const zones = new Feed<FeatureCollection>(
  "Alert zones",
  "/api/alerts/geo",
  30000,
  (a) =>
    valid(
      a,
      a.type === "FeatureCollection" && Array.isArray(a.features) &&
        a.features.every((x) =>
          !!x.properties.event &&
          Number.isFinite(Date.parse(x.properties.expires))
        ),
    ),
  (a) => {
    const { value, next } = prune(
      a.features,
      (x) => Date.parse(x.properties.expires),
    );
    return {
      value: value === a.features ? a : { ...a, features: value },
      next,
    };
  },
  undefined,
  (a) => a.features.length ? "ok" : "empty",
);
export const reports = new Feed<StormReport[]>(
  "Storm reports",
  "/api/storm-reports",
  300000,
  (a) => valid(a, Array.isArray(a)),
  (a) => prune(a, (x) => Date.parse(x.time) + 86400000),
);
export const radar = new Feed<RadarFrame[]>(
  "Radar times",
  "/api/radar/frames",
  60000,
  (a) =>
    valid(
      a,
      Array.isArray(a) && a.length > 0 &&
        a.every((x) => !!x.tileUrl && Number.isFinite(Date.parse(x.timestamp))),
    ),
  undefined,
  (a) => a[0].timestamp,
);
export const wind = new Feed<{ points: WindPoint[]; timestamp: string }>(
  "Wind",
  "/api/wind",
  600000,
  (a) => valid(a, !!a.points?.length),
  undefined,
  (a) => a.timestamp,
);
export const lightning = new Feed<LightningData>(
  "Lightning",
  "/api/lightning",
  30000,
  (a) =>
    valid(
      a,
      Array.isArray(a.flashes) && Number.isFinite(a.through) &&
        typeof a.partial === "boolean" &&
        a.flashes.every((f) => [f.lat, f.lon, f.time].every(Number.isFinite)),
    ),
  (a) => {
    const { value, next } = prune(a.flashes, (x) => x.time + WINDOW_MS);
    return { value: value === a.flashes ? a : { ...a, flashes: value }, next };
  },
  (a) => new Date(a.through).toISOString(),
  (a) => a.partial ? "partial" : a.flashes.length ? "ok" : "empty",
);
export const sky = new Feed<Astronomy>(
  "Sun and moon",
  "/api/astronomy",
  60000,
  (a) => valid(a, !!a.sunrise && !!a.sunset),
);
export function weatherFeed(name = "Conditions", query = "") {
  return new Feed<CurrentConditions>(
    name,
    "/api/weather" + query,
    60000,
    (a) =>
      valid(
        a,
        !!a.temperatureUnit &&
          (a.temperature === null || Number.isFinite(a.temperature)) &&
          Number.isFinite(Date.parse(a.observationTime)),
      ),
    undefined,
    (a) => a.observationTime,
    (a) =>
      a.temperature === null
        ? "partial"
        : Date.now() - Date.parse(a.observationTime) >= 3600000
        ? "stale"
        : "ok",
  );
}
export const weather = weatherFeed();
export function hourlyFeed(name = "Hourly forecast", query = "") {
  return new Feed<HourData[]>(
    name,
    "/api/hourly" + query,
    300000,
    (a) =>
      valid(
        a,
        Array.isArray(a) && a.length > 0 &&
          a.every((h) => Number.isFinite(h.timestamp)),
      ),
    undefined,
    (a) => new Date(a[0].timestamp).toISOString(),
  );
}
export const hourly = hourlyFeed();
