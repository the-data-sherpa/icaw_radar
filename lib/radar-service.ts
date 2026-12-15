import { CARTO_ATTRIBUTION, getCartoTiles } from "./basemap.ts";

export const radarPrefix =
  "https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0q-";

export function isPng(data: ArrayBuffer) {
  const bytes = new Uint8Array(data);
  return bytes.length >= 45 &&
    [137, 80, 78, 71, 13, 10, 26, 10].every((b, i) => bytes[i] === b) &&
    [73, 69, 78, 68].every((b, i) => bytes[bytes.length - 8 + i] === b);
}

// IEM NEXRAD tile URL suffixes for time offsets
// Each suffix represents a 5-minute interval going back in time
const RADAR_SUFFIXES = [
  "900913", // Current (0 min)
  "900913-m05m", // -5 min
  "900913-m10m", // -10 min
  "900913-m15m", // -15 min
  "900913-m20m", // -20 min
  "900913-m25m", // -25 min
  "900913-m30m", // -30 min
  "900913-m35m", // -35 min
  "900913-m40m", // -40 min
  "900913-m45m", // -45 min
  "900913-m50m", // -50 min
];

export interface RadarFrame {
  id: string;
  suffix: string;
  minutesAgo: number;
  tileUrl: string;
  timestamp: string;
}

export function getRadarFrames(): RadarFrame[] {
  const now = new Date();

  return RADAR_SUFFIXES.map((suffix, index) => {
    const minutesAgo = index * 5;
    const frameTime = new Date(now.getTime() - minutesAgo * 60 * 1000);

    // Round to nearest 5 minutes for display
    frameTime.setMinutes(Math.floor(frameTime.getMinutes() / 5) * 5);
    frameTime.setSeconds(0, 0);

    return {
      id: `frame-${index}`,
      suffix,
      minutesAgo,
      tileUrl: `${radarPrefix}${suffix}/{z}/{x}/{y}.png`,
      timestamp: frameTime.toISOString(),
    };
  });
}

export function getRadarTileUrl(
  suffix: string,
  z: number,
  x: number,
  y: number,
): string {
  return `${radarPrefix}${suffix}/${z}/${x}/${y}.png`;
}

// Get the base map style for MapLibre (CARTO Dark)
export function getBaseMapStyle(): object {
  return {
    version: 8,
    glyphs: "https://fonts.openmaptiles.org/{fontstack}/{range}.pbf",
    sources: {
      "carto-dark": {
        type: "raster",
        tiles: getCartoTiles("dark_nolabels"),
        tileSize: 256,
        attribution: CARTO_ATTRIBUTION,
      },
    },
    layers: [
      {
        id: "carto-dark-layer",
        type: "raster",
        source: "carto-dark",
        minzoom: 0,
        maxzoom: 19,
      },
    ],
  };
}
