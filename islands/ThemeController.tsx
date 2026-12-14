/**
 * ThemeController Island
 * Automatically manages day/night theme transitions based on time of day
 * Uses sunrise/sunset data from the astronomy API
 */

import { sky, useFeed } from "@/lib/feeds.ts";
import { useEffect } from "preact/hooks";
import { useSignal } from "@preact/signals";
import {
  applyTheme,
  calculateSunTimes,
  getDayOfYear,
  getThemeForTime,
  type ThemeMode,
} from "@/lib/theme-manager.ts";

interface ThemeControllerProps {
  latitude: number;
  longitude: number;
  showIndicator?: boolean;
}

export default function ThemeController({
  latitude,
  longitude,
  showIndicator = false,
}: ThemeControllerProps) {
  const currentMode = useSignal<ThemeMode>("night");
  const sun = useFeed(sky).data.value;
  useEffect(() => {
    const now = new Date();
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "America/New_York",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(now).split(":").map(Number);
    const hour = parts[0] + parts[1] / 60;
    const fallback = calculateSunTimes(latitude, getDayOfYear(now));
    const mode = getThemeForTime(
      hour,
      sun?.sunriseHour ?? fallback.sunrise,
      sun?.sunsetHour ?? fallback.sunset,
    );
    if (mode !== currentMode.value) {
      currentMode.value = mode;
      applyTheme(mode);
    }
  }, [sun, latitude, longitude]);

  // Indicator component for debugging/display
  if (!showIndicator) {
    return null;
  }

  const modeEmoji = currentMode.value === "golden"
    ? "\u{1F305}" // sunrise/sunset emoji
    : currentMode.value === "day"
    ? "\u{2600}\u{FE0F}" // sun emoji
    : "\u{1F319}"; // crescent moon emoji

  return (
    <div class="theme-indicator" title={`Current theme: ${currentMode.value}`}>
      {modeEmoji}
    </div>
  );
}
