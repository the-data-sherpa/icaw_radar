import { loadConfig } from "@/lib/config-loader.ts";

// Weather code to icon/conditions mapping (WMO codes used by Open-Meteo)
const WEATHER_CODES: Record<number, { icon: string; conditions: string }> = {
  0: { icon: "clear", conditions: "Clear" },
  1: { icon: "mostly-clear", conditions: "Mostly Clear" },
  2: { icon: "partly-cloudy", conditions: "Partly Cloudy" },
  3: { icon: "overcast", conditions: "Overcast" },
  45: { icon: "fog", conditions: "Fog" },
  48: { icon: "fog", conditions: "Rime Fog" },
  51: { icon: "drizzle", conditions: "Light Drizzle" },
  53: { icon: "drizzle", conditions: "Drizzle" },
  55: { icon: "drizzle", conditions: "Heavy Drizzle" },
  56: { icon: "freezing-drizzle", conditions: "Freezing Drizzle" },
  57: { icon: "freezing-drizzle", conditions: "Heavy Freezing Drizzle" },
  61: { icon: "rain", conditions: "Light Rain" },
  63: { icon: "rain", conditions: "Rain" },
  65: { icon: "rain", conditions: "Heavy Rain" },
  66: { icon: "freezing-rain", conditions: "Freezing Rain" },
  67: { icon: "freezing-rain", conditions: "Heavy Freezing Rain" },
  71: { icon: "snow", conditions: "Light Snow" },
  73: { icon: "snow", conditions: "Snow" },
  75: { icon: "snow", conditions: "Heavy Snow" },
  77: { icon: "snow", conditions: "Snow Grains" },
  80: { icon: "showers", conditions: "Light Showers" },
  81: { icon: "showers", conditions: "Showers" },
  82: { icon: "showers", conditions: "Heavy Showers" },
  85: { icon: "snow-showers", conditions: "Light Snow Showers" },
  86: { icon: "snow-showers", conditions: "Snow Showers" },
  95: { icon: "thunderstorm", conditions: "Thunderstorm" },
  96: { icon: "thunderstorm-hail", conditions: "Thunderstorm with Hail" },
  99: { icon: "thunderstorm-hail", conditions: "Heavy Thunderstorm with Hail" },
};

function getWeatherInfo(code: number): { icon: string; conditions: string } {
  return WEATHER_CODES[code] || { icon: "unknown", conditions: "Unknown" };
}

const east = "America/New_York";
export function forecastHours(times: number[], now = Date.now()) {
  const start = times.findLastIndex((t) => t * 1000 <= now);
  if (start < 0 || now - times[start] * 1000 >= 3600000) {
    throw Error("Forecast out of date");
  }
  const clock = new Intl.DateTimeFormat("en-US", {
    timeZone: east,
    hour: "numeric",
  });
  const day = new Intl.DateTimeFormat("en-US", {
    timeZone: east,
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  return times.slice(start, start + 24).map((t, index) => ({
    i: start + index,
    hour: clock.format(t * 1000),
    day: day.format(t * 1000),
    isNow: index === 0,
    timestamp: t * 1000,
  }));
}

export async function handler(req: Request): Promise<Response> {
  try {
    const config = await loadConfig();
    const url = new URL(req.url);
    const lat = url.searchParams.get("lat")
      ? parseFloat(url.searchParams.get("lat")!)
      : config.location.latitude;
    const lon = url.searchParams.get("lon")
      ? parseFloat(url.searchParams.get("lon")!)
      : config.location.longitude;

    // Fetch hourly forecast from Open-Meteo
    const apiUrl = new URL("https://api.open-meteo.com/v1/forecast");
    apiUrl.searchParams.set("latitude", lat.toString());
    apiUrl.searchParams.set("longitude", lon.toString());
    apiUrl.searchParams.set(
      "hourly",
      "temperature_2m,precipitation_probability,weather_code",
    );
    apiUrl.searchParams.set("temperature_unit", "fahrenheit");
    apiUrl.searchParams.set("timezone", "America/New_York");
    apiUrl.searchParams.set("forecast_days", "3");
    apiUrl.searchParams.set("timeformat", "unixtime");

    const response = await fetch(apiUrl.toString(), {
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) {
      throw new Error(`Open-Meteo API error: ${response.status}`);
    }

    const data = await response.json();
    const { hourly } = data;

    if (!hourly || !hourly.time || !hourly.temperature_2m) {
      throw new Error("Invalid API response format");
    }

    const hourlyData = forecastHours(hourly.time).map(({ i, ...time }) => {
      const temp = hourly.temperature_2m[i];
      return {
        ...time,
        ...getWeatherInfo(hourly.weather_code[i]),
        temp: Number.isFinite(temp) ? Math.round(temp) : null,
        precipChance: hourly.precipitation_probability[i] ?? null,
      };
    });
    return new Response(JSON.stringify(hourlyData), {
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("Hourly forecast API error:", error);
    return new Response(
      JSON.stringify({ error: "Unable to fetch hourly forecast" }),
      {
        status: 500,
        headers: { "Content-Type": "application/json" },
      },
    );
  }
}
