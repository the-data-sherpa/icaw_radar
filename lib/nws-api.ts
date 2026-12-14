import { stationCache, weatherCache } from "./cache.ts";

const NWS_API_BASE = "https://api.weather.gov";
const USER_AGENT = "ICAW-Radar/1.0 (weather@example.com)";

interface NWSStation {
  id: string;
  name: string;
  stationIdentifier: string;
}

interface NWSObservation {
  timestamp: string;
  textDescription: string;
  temperature: { value: number | null; unitCode: string };
  dewpoint: { value: number | null; unitCode: string };
  windDirection: { value: number | null; unitCode: string };
  windSpeed: { value: number | null; unitCode: string };
  windGust: { value: number | null; unitCode: string };
  barometricPressure: { value: number | null; unitCode: string };
  relativeHumidity: { value: number | null; unitCode: string };
  heatIndex: { value: number | null; unitCode: string };
  windChill: { value: number | null; unitCode: string };
  icon: string | null;
}

export interface CurrentConditions {
  temperature: number | null;
  temperatureUnit: string;
  feelsLike: number | null;
  conditions: string;
  windSpeed: number | null;
  windDirection: string;
  windGust: number | null;
  humidity: number | null;
  dewpoint: number | null;
  pressure: number | null;
  icon: string | null;
  stationName: string;
  observationTime: string;
}

async function fetchNWS(url: string): Promise<Response> {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(3200),
    headers: {
      "User-Agent": USER_AGENT,
      Accept: "application/geo+json",
    },
  });

  if (!response.ok) {
    throw new Error(`NWS API error: ${response.status} ${response.statusText}`);
  }

  return response;
}

async function nearbyStations(
  lat: number,
  lon: number,
): Promise<NWSStation[] | null> {
  const cacheKey = `station-${lat}-${lon}`;
  const cached = stationCache.get(cacheKey) as NWSStation[] | null;
  if (cached) {
    return cached;
  }

  try {
    // First, get the grid point
    const pointResponse = await fetchNWS(
      `${NWS_API_BASE}/points/${lat.toFixed(4)},${lon.toFixed(4)}`,
    );
    const pointData = await pointResponse.json();

    // Get observation stations for this grid
    const stationsUrl = pointData.properties.observationStations;
    const stationsResponse = await fetchNWS(stationsUrl);
    const stationsData = await stationsResponse.json();

    if (stationsData.features && stationsData.features.length > 0) {
      const stations: NWSStation[] = stationsData.features.slice(0, 3).map((
        { properties: p }: { properties: NWSStation },
      ) => ({ ...p, id: p.stationIdentifier }));
      stationCache.set(cacheKey, stations);
      return stations;
    }

    return null;
  } catch (error) {
    console.error("Failed to find nearest station:", error);
    return null;
  }
}

function celsiusToFahrenheit(celsius: number): number {
  return (celsius * 9) / 5 + 32;
}

function mph({ unitCode, value }: NWSObservation["windSpeed"]): number | null {
  if (value === null) return null;
  return Math.round(value * (unitCode?.endsWith("km_h-1") ? 0.621371 : 2.237));
}

function degreesToCardinal(degrees: number): string {
  const directions = [
    "N",
    "NNE",
    "NE",
    "ENE",
    "E",
    "ESE",
    "SE",
    "SSE",
    "S",
    "SSW",
    "SW",
    "WSW",
    "W",
    "WNW",
    "NW",
    "NNW",
  ];
  const index = Math.round(degrees / 22.5) % 16;
  return directions[index];
}

export async function getCurrentConditions(
  lat: number,
  lon: number,
  temperatureUnit: "F" | "C" = "F",
): Promise<CurrentConditions | null> {
  const cacheKey = `conditions-${lat}-${lon}-${temperatureUnit}`;
  const cached = weatherCache.get(cacheKey) as CurrentConditions | null;
  if (cached) {
    return cached;
  }

  try {
    const stations = await nearbyStations(lat, lon);
    if (!stations) return null;
    let partial: CurrentConditions | null = null;
    for (const station of stations) {
      try {
        const obs = await observation(station.id);
        if (!Number.isFinite(Date.parse(obs.timestamp))) continue;
        // Convert temperature
        let temperature: number | null = null;
        if (
          typeof obs.temperature?.value === "number" &&
          Number.isFinite(obs.temperature.value)
        ) {
          temperature = temperatureUnit === "F"
            ? Math.round(celsiusToFahrenheit(obs.temperature.value))
            : Math.round(obs.temperature.value);
        }

        // Calculate feels like (heat index or wind chill)
        let feelsLike: number | null = null;
        if (obs.heatIndex?.value != null) {
          feelsLike = temperatureUnit === "F"
            ? Math.round(celsiusToFahrenheit(obs.heatIndex.value))
            : Math.round(obs.heatIndex.value);
        } else if (obs.windChill?.value != null) {
          feelsLike = temperatureUnit === "F"
            ? Math.round(celsiusToFahrenheit(obs.windChill.value))
            : Math.round(obs.windChill.value);
        }

        // Convert wind speed
        let windSpeed: number | null = null;
        if (obs.windSpeed?.value != null) {
          windSpeed = mph(obs.windSpeed);
        }

        let windGust: number | null = null;
        if (obs.windGust?.value != null) {
          windGust = mph(obs.windGust);
        }

        // Convert wind direction
        const windDirection = obs.windDirection?.value != null
          ? degreesToCardinal(obs.windDirection.value)
          : windSpeed === 0
          ? "Calm"
          : "Unknown";

        const conditions: CurrentConditions = {
          temperature,
          temperatureUnit: temperatureUnit === "F" ? "°F" : "°C",
          feelsLike,
          conditions: obs.textDescription || "Unknown",
          windSpeed,
          windDirection,
          windGust,
          humidity: obs.relativeHumidity?.value != null
            ? Math.round(obs.relativeHumidity.value)
            : null,
          dewpoint: obs.dewpoint?.value != null
            ? temperatureUnit === "F"
              ? Math.round(celsiusToFahrenheit(obs.dewpoint.value))
              : Math.round(obs.dewpoint.value)
            : null,
          pressure: obs.barometricPressure?.value != null
            ? Math.round(obs.barometricPressure.value / 100) // Convert Pa to hPa
            : null,
          icon: obs.icon ?? null,
          stationName: station.name,
          observationTime: obs.timestamp,
        };

        if (temperature !== null) {
          weatherCache.set(cacheKey, conditions, 120);
          return conditions;
        }
        partial ??= conditions;
      } catch {
        continue;
      }
    }
    if (partial) weatherCache.set(cacheKey, partial, 20);
    return partial;
  } catch {
    return null;
  }
}

const inflight = new Map<string, Promise<NWSObservation>>();
function observation(id: string): Promise<NWSObservation> {
  const key = "obs-" + id;
  const cached = weatherCache.get(key) as NWSObservation | null;
  if (cached) return Promise.resolve(cached);
  const running = inflight.get(id);
  if (running) return running;
  const request = fetchNWS(`${NWS_API_BASE}/stations/${id}/observations/latest`)
    .then(async (res) => {
      const obs: NWSObservation = (await res.json()).properties;
      if (!obs || !Number.isFinite(Date.parse(obs.timestamp))) {
        throw Error("Missing observation time");
      }
      weatherCache.set(
        key,
        obs,
        Number.isFinite(obs.temperature?.value) ? 60 : 20,
      );
      return obs;
    }).finally(() => inflight.delete(id));
  inflight.set(id, request);
  return request;
}
