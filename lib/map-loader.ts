import { record } from "./feeds.ts";
export type Engine = "MapLibre" | "Leaflet";
const scripts = {
  MapLibre: "https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js",
  Leaflet: "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js",
};
const pending = new Map<Engine, Promise<void>>();
export function loadEngine(engine: Engine) {
  const available = () =>
    engine === "MapLibre" ? "maplibregl" in globalThis : "L" in globalThis;
  if (available()) return Promise.resolve();
  const running = pending.get(engine);
  if (running) return running;
  const start = Date.now();
  const task = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = scripts[engine];
    const fail = () => {
      script.onerror = script.onload = null;
      clearTimeout(timer);
      script.remove();
      record(engine, "failed", start);
      reject(Error(engine + " unavailable"));
    };
    const timer = setTimeout(fail, 9000);
    script.onerror = fail;
    script.onload = () => {
      if (!available()) {
        fail();
        return;
      }
      clearTimeout(timer);
      record(engine, "ready", start, Date.now());
      resolve();
    };
    document.head.append(script);
  }).finally(() => pending.delete(engine));
  pending.set(engine, task);
  return task;
}
