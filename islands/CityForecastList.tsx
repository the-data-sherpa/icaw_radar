import { useSignal } from "@preact/signals";
import { useEffect, useRef } from "preact/hooks";

import {
  eastern,
  hourlyFeed,
  temperature,
  useFeed,
  weatherFeed,
} from "@/lib/feeds.ts";
import { FeedStatus } from "@/components/FeedStatus.tsx";
const CITIES = [
  { name: "Statesville", lat: 35.7826, lon: -80.8873 },
  { name: "Mooresville", lat: 35.5849, lon: -80.8101 },
  { name: "Troutman", lat: 35.7007, lon: -80.8881 },
  { name: "Harmony", lat: 35.9570, lon: -80.7710 },
  { name: "Love Valley", lat: 35.9899, lon: -80.9881 },
].map(({ name, lat, lon }) => {
  const query = `?lat=${lat}&lon=${lon}`;
  return {
    name,
    conditions: weatherFeed(name, query),
    forecast: hourlyFeed(name + " hourly", query),
  };
});
type City = typeof CITIES[number];

// Map icon codes to emoji for display
const ICON_MAP: Record<string, string> = {
  "clear": "☀️",
  "mostly-clear": "🌤️",
  "partly-cloudy": "⛅",
  "overcast": "☁️",
  "fog": "🌫️",
  "drizzle": "🌧️",
  "freezing-drizzle": "🌧️",
  "rain": "🌧️",
  "freezing-rain": "🌧️",
  "showers": "🌧️",
  "snow": "🌨️",
  "snow-showers": "🌨️",
  "thunderstorm": "⛈️",
  "thunderstorm-hail": "⛈️",
  "unknown": "❓",
};

function getIconEmoji(icon: string): string {
  return ICON_MAP[icon] || "\u2753";
}

export default function CityForecastList() {
  const selectedCity = useSignal<City | null>(null);
  const origin = useRef<HTMLButtonElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    let stopped = false;
    let running = false;
    async function load(incompleteOnly = false) {
      if (document.hidden || running) return;
      running = true;
      const queue = CITIES.filter(({ conditions: f }) =>
        !incompleteOnly || f.failed.peek() || f.data.peek()?.temperature == null
      );
      async function worker() {
        while (!stopped && queue.length) {
          await queue.shift()!.conditions.refresh();
        }
      }
      await Promise.all([worker(), worker(), worker()]);
      running = false;
    }
    load();
    const timer = setInterval(load, 120000);
    const retry = setInterval(() => load(true), 30000);
    const resume = () => load();
    document.addEventListener("visibilitychange", resume);
    return () => {
      stopped = true;
      clearInterval(timer);
      clearInterval(retry);
      document.removeEventListener("visibilitychange", resume);
    };
  }, []);
  useEffect(() => {
    if (selectedCity.value) close.current?.focus({ preventScroll: true });
  }, [selectedCity.value]);
  function handleClose() {
    selectedCity.value = null;
    origin.current?.focus({ preventScroll: true });
  }
  return (
    <div class="city-forecast-list">
      <h3 class="city-list-header">Iredell Outlook</h3>
      <div class="city-list-items">
        {CITIES.map((city) => {
          const feed = city.conditions;
          const reading = feed.data.value;
          const selected = selectedCity.value === city;
          return (
            <div key={city.name}>
              <button
                type="button"
                class={`city-item ${selected ? "selected" : ""}`}
                aria-expanded={selected}
                aria-controls="city-hourly-panel"
                onClick={(e) => {
                  origin.current = e.currentTarget;
                  selectedCity.value = selected ? null : city;
                }}
              >
                <span class="city-name">{city.name}</span>
                <span class="city-temp">
                  {reading
                    ? temperature(reading.temperature, reading.temperatureUnit)
                    : feed.failed.value
                    ? ""
                    : "…"}
                </span>
                {reading && (
                  <small>
                    {reading.stationName} ·{" "}
                    {eastern(reading.observationTime, true)} ET
                  </small>
                )}
              </button>
              {feed.failed.value && (
                <span class="city-retry" role="status">
                  {reading ? "Refresh failed" : "Unavailable"}{" "}
                  <button
                    type="button"
                    aria-label={`Retry ${city.name} weather`}
                    onClick={feed.refresh}
                    disabled={feed.loading.value}
                  >
                    {feed.loading.value ? "Retrying…" : "Retry"}
                  </button>
                </span>
              )}
            </div>
          );
        })}
      </div>
      <div
        id="city-hourly-panel"
        class={`city-hourly-panel ${selectedCity.value ? "open" : ""}`}
        onKeyDown={(e) => {
          if (e.key === "Escape") handleClose();
        }}
      >
        {selectedCity.value && (
          <>
            <div class="city-hourly-header">
              <span class="city-hourly-title">
                {selectedCity.value.name} hourly · ET
              </span>
              <button
                ref={close}
                type="button"
                class="city-hourly-close"
                onClick={handleClose}
                aria-label="Close hourly forecast"
              >
                ×
              </button>
            </div>
            <CityHours
              key={selectedCity.value.name}
              city={selectedCity.value}
            />
          </>
        )}
      </div>
    </div>
  );
}
function CityHours({ city }: { city: City }) {
  const feed = useFeed(city.forecast);
  const hours = feed.data.value ?? [];
  return (
    <>
      <FeedStatus feed={feed} />
      <div class="city-hourly-scroll">
        {hours.map((h, i) => (
          <div key={h.timestamp}>
            {i > 0 && h.day !== hours[i - 1].day && (
              <div class="city-hourly-day-separator tomorrow">{h.day}</div>
            )}
            <div class={`city-hourly-item ${h.isNow ? "now" : ""}`}>
              <span class="city-hourly-time">
                {h.isNow && !feed.failed.value ? "Now" : h.hour}
              </span>
              <span class="city-hourly-icon" title={h.conditions}>
                {getIconEmoji(h.icon)}
              </span>
              <span class="city-hourly-temp">{temperature(h.temp, "°")}</span>
              {(h.precipChance ?? 0) > 0 && (
                <span class="city-hourly-precip">💧 {h.precipChance}%</span>
              )}
              <span class="city-hourly-conditions">{h.conditions}</span>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
