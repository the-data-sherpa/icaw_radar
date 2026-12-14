import { loadConfig } from "@/lib/config-loader.ts";
import { localLightning, readLightning } from "@/lib/glm.ts";

export async function handler(req: Request): Promise<Response> {
  const { location } = await loadConfig();
  const params = new URL(req.url).searchParams;
  const lat = Number(params.get("lat") ?? location.latitude);
  const lon = Number(params.get("lon") ?? location.longitude);
  const radius = Number(params.get("radius") ?? 100);
  if (
    ![lat, lon, radius].every(Number.isFinite) || Math.abs(lat) > 90 ||
    Math.abs(lon) > 180 || radius <= 0 || radius > 100
  ) {
    return Response.json({
      error: "Invalid location or radius (maximum 100 miles)",
    }, { status: 400 });
  }
  try {
    const snapshot = await readLightning();
    const data = localLightning(snapshot, lat, lon, radius);
    return Response.json({
      ...data,
      count: data.flashes.length,
      source: "NOAA GOES-19 GLM",
    }, {
      headers: {
        "Cache-Control": "no-store",
        "X-Checked-At": String(snapshot.checked),
        "Access-Control-Allow-Origin": "*",
      },
    });
  } catch (error) {
    console.error(
      "Lightning unavailable",
      error instanceof Error ? error.message : "GLM read failed",
    );
    return Response.json({ error: "Satellite lightning unavailable" }, {
      status: 503,
      headers: { "Cache-Control": "no-store" },
    });
  }
}
