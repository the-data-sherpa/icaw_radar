import { bulletin, countyAlerts } from "@/lib/alert-service.ts";

export async function handler(_req: Request): Promise<Response> {
  try {
    const { features, checked } = await bulletin("NC");
    const alerts = countyAlerts(features);
    return new Response(JSON.stringify(alerts), {
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        "X-Checked-At": String(checked),
      },
    });
  } catch (error) {
    console.error("Alerts API error:", error);
    return new Response(
      JSON.stringify({ error: "Internal server error" }),
      {
        status: 503,
        headers: {
          "Cache-Control": "no-store",
          "Content-Type": "application/json",
        },
      },
    );
  }
}
