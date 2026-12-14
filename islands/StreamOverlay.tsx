import { NewsTicker } from "./NewsTicker.tsx";
import { alerts, eastern, temperature, useFeed, weather } from "@/lib/feeds.ts";

export default function StreamOverlay({ className }: { className?: string }) {
  useFeed(alerts);
  useFeed(weather);
  const c = weather.data.value;
  const items = (alerts.data.value ?? []).map((a) =>
    `${
      alerts.failed.value ? "Last known alert" : "Alert"
    } · ${a.event} · ${a.areaDesc}`
  );
  if (alerts.failed.value) items.unshift("Iredell alert check failed");
  if (weather.failed.value) items.push("Weather update failed");
  if (c) {
    const wind = c.windSpeed === null
      ? "Wind unavailable"
      : c.windSpeed === 0
      ? "Calm"
      : `Wind ${c.windDirection} ${c.windSpeed} mph`;
    items.push(
      [
        temperature(c.temperature, c.temperatureUnit),
        c.conditions !== "Unknown" && c.conditions,
        wind,
        `Observed ${eastern(c.observationTime, true)} ET`,
      ].filter(Boolean).join(" · "),
    );
    if (c.feelsLike != null && c.feelsLike !== c.temperature) {
      items.push("Feels like " + temperature(c.feelsLike, c.temperatureUnit));
    }
  }
  return (
    <div class={className}>
      <NewsTicker
        items={items.length ? items : ["Checking Iredell weather…"]}
        speed={100}
      />
    </div>
  );
}
