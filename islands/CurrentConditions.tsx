import { useSignal } from "@preact/signals";
import { useEffect } from "preact/hooks";
import { WeatherIcon } from "@/components/WeatherIcon.tsx";
import { FeedStatus } from "@/components/FeedStatus.tsx";
import { eastern, temperature, useFeed, weather } from "@/lib/feeds.ts";

export default function CurrentConditions() {
  useFeed(weather);
  const now = useSignal(Date.now());
  useEffect(() => {
    const id = setInterval(() => now.value = Date.now(), 30000);
    return () => clearInterval(id);
  }, []);
  const c = weather.data.value;
  const age = c
    ? Math.max(
      0,
      Math.floor((now.value - Date.parse(c.observationTime)) / 60000),
    )
    : 0;
  const stale = age >= 60 || weather.failed.value;
  return (
    <div class="conditions">
      <FeedStatus feed={weather} />
      {c && (
        <>
          <div class="temperature-display">
            {c.temperature === null
              ? <span class="temperature-missing">{temperature(null)}</span>
              : (
                <>
                  <span class="temperature-value">{c.temperature}</span>
                  <span class="temperature-unit">{c.temperatureUnit}</span>
                </>
              )}
            {c.feelsLike !== null && c.feelsLike !== c.temperature && (
              <div class="feels-like">
                Feels like {temperature(c.feelsLike, c.temperatureUnit)}
              </div>
            )}
          </div>
          {c.conditions !== "Unknown" && (
            <>
              <WeatherIcon icon={c.icon} conditions={c.conditions} />
              <div class="conditions-text">{c.conditions}</div>
            </>
          )}
          <div class="weather-details">
            <div class="weather-detail">
              <span class="label">Wind</span>
              <span class="value">
                {c.windSpeed === null
                  ? "Unavailable"
                  : c.windSpeed === 0
                  ? "Calm"
                  : `${c.windDirection} ${c.windSpeed} mph`}
                {c.windGust !== null && ` G${c.windGust}`}
              </span>
            </div>
            <div class="weather-detail">
              <span class="label">Humidity</span>
              <span class="value">
                {c.humidity === null ? "Unavailable" : c.humidity + "%"}
              </span>
            </div>
          </div>
          <div class="station-source">{c.stationName}</div>
          <div class={`data-freshness ${stale ? "stale" : "fresh"}`}>
            Observed {eastern(c.observationTime, age >= 1440)} ET ·{" "}
            {age}m ago{stale ? " · May be stale" : ""}
          </div>
        </>
      )}
    </div>
  );
}
