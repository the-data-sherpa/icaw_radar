import { alerts, reports, useFeed } from "@/lib/feeds.ts";
import { FeedStatus } from "@/components/FeedStatus.tsx";
export default function RadarTextSummary() {
  useFeed(alerts);
  useFeed(reports);
  const list = alerts.data.value ?? [];
  const rows = reports.data.value ?? [];
  return (
    <section class="radar-text-alt" aria-label="Radar summary, text version">
      <h2 class="radar-text-alt-title">Radar summary</h2>

      <div class="radar-text-alt-group">
        <h3 class="radar-text-alt-title">
          Iredell alerts {alerts.failed.value
            ? "· last known"
            : alerts.checked.value
            ? `(${list.length})`
            : ""}
        </h3>
        <FeedStatus feed={alerts} />
        {!list.length && (!alerts.checked.value || alerts.failed.value)
          ? null
          : list.length === 0
          ? (
            <p class="radar-text-alt-empty">
              No active alerts for Iredell County.
            </p>
          )
          : (
            <ul class="radar-text-alt-list">
              {list.map((a) => (
                <li key={a.id}>
                  <strong>{a.event}</strong>
                  {a.areaDesc ? ` — ${a.areaDesc}` : ""}
                  {a.headline ? `. ${a.headline}` : ""}
                </li>
              ))}
            </ul>
          )}
      </div>

      <div class="radar-text-alt-group">
        <h3 class="radar-text-alt-title">
          Recent storm reports {reports.failed.value
            ? "· last known"
            : reports.checked.value
            ? `(${rows.length})`
            : ""}
        </h3>
        <FeedStatus feed={reports} />
        {!rows.length && (!reports.checked.value || reports.failed.value)
          ? null
          : rows.length === 0
          ? <p class="radar-text-alt-empty">No recent storm reports.</p>
          : (
            <ul class="radar-text-alt-list">
              {rows.map((r, i: number) => (
                <li key={i}>
                  {r.type}
                  {r.magnitude ? ` ${r.magnitude}` : ""}
                  {r.city ? ` near ${r.city}` : ""}
                  {r.county ? `, ${r.county} County` : ""}
                  {r.time ? ` at ${new Date(r.time).toLocaleTimeString()}` : ""}
                  {r.remarks ? `. ${r.remarks}` : ""}
                </li>
              ))}
            </ul>
          )}
      </div>
    </section>
  );
}
