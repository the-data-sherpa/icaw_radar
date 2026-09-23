type CartoStyle = "dark_nolabels" | "dark_only_labels";
type CartoHost = "a" | "b" | "c" | "{s}";

export const CARTO_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>';

export function isCartoConfigured(
  apiKey: string = import.meta.env?.VITE_CARTO_API_KEY ?? "",
): boolean {
  return apiKey.trim().length > 0;
}

/** The Vite key is public browser configuration; restrict it by website in CARTO. */
export function getCartoTileUrl(
  style: CartoStyle,
  host: CartoHost = "a",
  apiKey: string = import.meta.env?.VITE_CARTO_API_KEY ?? "",
): string {
  const key = apiKey.trim();
  if (!key) throw new Error("CARTO basemap API key is not configured");
  return `https://${host}.basemaps.cartocdn.com/${style}/{z}/{x}/{y}.png?key=${
    encodeURIComponent(key)
  }`;
}

export function getCartoTiles(style: CartoStyle): string[] {
  return (["a", "b", "c"] as const).map((host) => getCartoTileUrl(style, host));
}

/** CARTO sends 180-day cache headers, exceeding its 30-day browser-cache limit. */
export function transformMapRequest(
  url: string,
): { url: string; cache?: RequestCache } {
  return /^https:\/\/[abc]\.basemaps\.cartocdn\.com\//.test(url)
    ? { url, cache: "no-store" }
    : { url };
}
