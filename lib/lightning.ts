export const WINDOW_MS = 15 * 60_000;

export interface Flash {
  lat: number;
  lon: number;
  time: number;
}

export interface LightningData {
  flashes: Flash[];
  through: number;
  partial: boolean;
}

export const flashAges = [
  { minutes: 2, color: "#fff45e", label: "0–2m" },
  { minutes: 5, color: "#ff9951", label: "2–5m" },
  { minutes: 15, color: "#bca2ff", label: "5–15m" },
];

export function flashStyle(time: number, now: number) {
  const age = Math.max(0, now - time);
  const band = flashAges.find((b) => age < b.minutes * 60000) ?? flashAges[2];
  return { color: band.color, opacity: Math.max(0, 1 - age / WINDOW_MS) };
}
