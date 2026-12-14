import { useEffect, useRef } from "preact/hooks";
import { hourly, temperature, useFeed } from "@/lib/feeds.ts";
import { FeedStatus } from "@/components/FeedStatus.tsx";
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
  return ICON_MAP[icon] || "❓";
}

export default function HourlyForecast() {
  useFeed(hourly);
  const hours = hourly.data.value ?? [];
  const scrollRef = useRef<HTMLDivElement>(null);
  // Scroll to "now" item on load
  useEffect(() => {
    if (hours.length > 0 && scrollRef.current) {
      const nowItem = scrollRef.current.querySelector(".hour-item.now");
      if (nowItem) {
        const reduceMotion =
          globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ??
            false;
        // block: "nearest" keeps this from scrolling ANY ancestor vertically —
        // inside the mobile sheet a default "start" would yank the sheet body.
        nowItem.scrollIntoView({
          behavior: reduceMotion ? "auto" : "smooth",
          inline: "start",
          block: "nearest",
        });
      }
    }
  }, [hours]);

  return (
    <div class="hourly-forecast">
      <div class="hourly-header">
        <span class="hourly-title">Hourly Forecast</span>
      </div>
      <FeedStatus feed={hourly} />
      <div class="hourly-scroll" ref={scrollRef}>
        {hours.map((h, i) => (
          <div
            key={i}
            class={`hour-item ${h.isNow ? "now" : ""}`}
          >
            <span class="hour-time">
              {h.isNow && !hourly.failed.value ? "Now" : h.hour}
            </span>
            <span class="hour-icon">{getIconEmoji(h.icon)}</span>
            <span class="hour-temp">{temperature(h.temp, "°")}</span>
            {(h.precipChance ?? 0) > 0 && (
              <span class="hour-precip">
                <span class="drop">💧</span>
                {h.precipChance}%
              </span>
            )}
            {
              /* Conditions text was title-only, i.e. unreachable on touch.
                The emoji is not an equivalent: ICON_MAP collapses
                drizzle/rain/showers onto the same glyph. */
            }
            <span class="hour-conditions">{h.conditions}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
