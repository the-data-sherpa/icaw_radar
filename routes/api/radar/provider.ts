import { getRadarTileUrl, isPng } from "@/lib/radar-service.ts";

// A fixed Statesville tile tests the server's path to IEM independently of
// the visitor's network. Never accept a remote URL or coordinates here.
async function probe() {
  const checked = Date.now();
  let result = "Connection failed";
  const timeout = AbortSignal.timeout(6000);
  try {
    const response = await fetch(getRadarTileUrl("900913", 11, 563, 805), {
      signal: timeout,
      cache: "no-store",
    });
    if (response.ok) {
      result = isPng(await response.arrayBuffer())
        ? "Image received"
        : "Invalid radar image";
    } else {
      result = "HTTP " + response.status;
      await response.body?.cancel();
    }
  } catch {
    if (timeout.aborted) result = "Timed out";
  }
  return { checked, result, elapsed: Date.now() - checked };
}

let check: ReturnType<typeof probe> | undefined;
let expires = 0;
export async function handler() {
  if (!check || Date.now() >= expires) {
    expires = Date.now() + 60000;
    check = probe();
  }
  return Response.json(await check, {
    headers: { "Cache-Control": "no-store" },
  });
}
