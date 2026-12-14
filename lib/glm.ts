import { File as HDF5File } from "jsfive";
import { type Flash, type LightningData, WINDOW_MS } from "./lightning.ts";

// Public NOAA GOES-East Level 2 lightning data. Each file covers 20 seconds.
// https://registry.opendata.aws/noaa-goes/
const bucket = "https://noaa-goes19.s3.amazonaws.com/";
const step = 20_000;
const hour = 3_600_000;
type Granule = { start: number; key: string };
type Snapshot = {
  checked: number;
  through: number;
  partial: boolean;
  files: Flash[][];
};

function prefix(time: number) {
  const date = new Date(time);
  const year = date.getUTCFullYear();
  const day = Math.floor((time - Date.UTC(year, 0, 1)) / 86_400_000) + 1;
  return `GLM-L2-LCFA/${year}/${String(day).padStart(3, "0")}/${
    String(date.getUTCHours()).padStart(2, "0")
  }/`;
}

async function list(start: number, signal: AbortSignal): Promise<Granule[]> {
  const path = prefix(start);
  const res = await fetch(bucket + "?list-type=2&prefix=" + path, { signal });
  if (!res.ok) throw Error("NOAA GLM catalog unavailable");
  const xml = await res.text();
  if (
    !xml.includes("</ListBucketResult>") || xml.includes("<IsTruncated>true")
  ) throw Error("Incomplete GLM listing");
  const files: Granule[] = [];
  // An hour has at most 180 nominal intervals. Only accept this satellite and product.
  for (
    const match of xml.matchAll(
      /<Key>(GLM-L2-LCFA\/\d{4}\/\d{3}\/\d{2}\/OR_GLM-L2-LCFA_G19_s(\d{9})(\d{2})(\d{2})0_e\d{14}_c\d{14}\.nc)<\/Key>/g,
    )
  ) {
    const [, key, date, minute, second] = match;
    if (
      !key.startsWith(path) || date !== path.split("/").slice(1, 4).join("") ||
      Number(minute) > 59 || !["00", "20", "40"].includes(second)
    ) continue;
    files.push({
      start: start + (Number(minute) * 60 + Number(second)) * 1000,
      key,
    });
  }
  return files;
}

export function decodeFlashes(bytes: ArrayBuffer, start: number): Flash[] {
  const file = new HDF5File(bytes);
  function column(name: string, dtype: string): number[] {
    const dataset = file.get(name);
    if (dataset.dtype !== dtype || dataset.shape.length !== 1) {
      throw Error("Unexpected GLM format");
    }
    const values = dataset.value;
    if (values.length !== dataset.shape[0]) throw Error("Truncated GLM field");
    return values;
  }
  const lat = column("flash_lat", "<f4");
  const lon = column("flash_lon", "<f4");
  const packed = column("flash_time_offset_of_first_event", "<i2");
  const quality = column("flash_quality_flag", "<i2");
  if ([lon, packed, quality].some((a) => a.length !== lat.length)) {
    throw Error("Inconsistent GLM fields");
  }
  const flashes: Flash[] = [];
  for (let i = 0; i < lat.length; i++) {
    if (quality[i] !== 0) continue;
    if (
      !Number.isFinite(lat[i]) || !Number.isFinite(lon[i]) ||
      Math.abs(lat[i]) > 90 || Math.abs(lon[i]) > 180 ||
      !Number.isInteger(packed[i])
    ) throw Error("Invalid GLM flash");
    // LCFA stores unsigned 16-bit offsets in a signed column. Scale 25/65535
    // seconds and offset -5 seconds allow a flash to begin before the file.
    const time = start - 5000 +
      Math.round((packed[i] & 0xffff) * 25000 / 65535);
    flashes.push({ lat: lat[i], lon: lon[i], time });
  }
  return flashes;
}

async function download(file: Granule, signal: AbortSignal) {
  const res = await fetch(bucket + file.key, { signal });
  if (!res.ok) throw Error("GLM file unavailable");
  return decodeFlashes(await res.arrayBuffer(), file.start);
}

// Share reads across viewers regardless of their requested search radius.
// Only decoded flash points are retained. Discard each raw file after decoding.
export function createLightningSource(read = download, clock = Date.now) {
  const cache = new Map<string, Flash[]>();
  let last: Snapshot | undefined;
  let pending: Promise<Snapshot> | undefined;
  async function refresh(now: number): Promise<Snapshot> {
    const signal = AbortSignal.timeout(9000);
    const first = Math.floor((now - WINDOW_MS) / step) * step;
    const hours = [Math.floor(first / hour) * hour];
    if (hours[0] + hour <= now) hours.push(hours[0] + hour);
    const listings = await Promise.allSettled(
      hours.map((t) => list(t, signal)),
    );
    const byStart = new Map<number, Granule>();
    for (const listing of listings) {
      if (listing.status === "rejected") continue;
      for (const file of listing.value) {
        if (file.start >= first && file.start + step <= now) {
          byStart.set(file.start, file);
        }
      }
    }
    const files = [...byStart.values()].sort((a, b) => b.start - a.start);
    const keep = new Set(files.map((f) => f.key));
    if (!files.length || now - files[0].start - step > 180000) {
      throw Error("No recent GLM data");
    }
    for (const key of cache.keys()) if (!keep.has(key)) cache.delete(key);
    const queue = files.filter((f) => !cache.has(f.key));
    async function worker() {
      while (queue.length && !signal.aborted) {
        const file = queue.shift()!;
        try {
          cache.set(file.key, await read(file, signal));
        } catch {
          // Leave a gap and retry this interval on the next poll.
        }
      }
    }
    await Promise.all(
      Array.from({ length: Math.min(queue.length, 6) }, worker),
    );
    const available = files.filter((f) => cache.has(f.key));
    if (!available.length) throw Error("GLM files unavailable");
    const through = available[0].start + step;
    const checked = clock();
    if (checked - through > 180000) throw Error("Stale GLM data");
    const partial = listings.some((l) => l.status === "rejected") ||
      available.length !== (files[0].start + step - first) / step ||
      checked - through > 90000;
    return {
      checked,
      through,
      partial,
      files: available.map((f) => cache.get(f.key)!),
    };
  }
  return () => {
    const now = clock();
    if (last && !last.partial && now - last.checked < 15000) {
      return Promise.resolve(last);
    }
    return pending ??= refresh(now).then((data) => last = data).finally(() => {
      pending = undefined;
    });
  };
}

export const readLightning = createLightningSource();

export function localLightning(
  snapshot: Snapshot,
  lat: number,
  lon: number,
  radius: number,
  now = Date.now(),
): LightningData {
  const rad = Math.PI / 180;
  const max = Math.sin(radius / (2 * 3958.8)) ** 2;
  const cos = Math.cos(lat * rad);
  const flashes: Flash[] = [];
  for (const points of snapshot.files) {
    for (const f of points) {
      if (f.time <= now - WINDOW_MS || f.time > now) continue;
      const a = Math.sin((f.lat - lat) * rad / 2) ** 2 +
        cos * Math.cos(f.lat * rad) * Math.sin((f.lon - lon) * rad / 2) ** 2;
      if (a <= max) flashes.push(f);
    }
  }
  flashes.sort((a, b) => a.time - b.time);
  return { flashes, through: snapshot.through, partial: snapshot.partial };
}
