import settings from "../config/settings.json" with { type: "json" };
export interface LocationConfig {
  latitude: number;
  longitude: number;
  name: string;
  state: string;
}

export interface BrandingConfig {
  stationId: string;
  stationName: string;
  logoPath: string;
}

export interface DisplayConfig {
  temperatureUnit: "F" | "C";
  timeFormat: "12h" | "24h";
}

export interface AppConfig {
  location: LocationConfig;
  branding: BrandingConfig;
  display: DisplayConfig;
}

// Bundle settings so the production server does not look under _fresh/server/config.
export function loadConfig(): Promise<AppConfig> {
  return Promise.resolve(settings as AppConfig);
}
