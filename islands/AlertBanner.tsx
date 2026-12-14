import { alerts, useFeed } from "@/lib/feeds.ts";
import { FeedStatus } from "@/components/FeedStatus.tsx";

export default function AlertBanner() {
  useFeed(alerts);
  const items = alerts.data.value;
  return (
    <div class="alert-ticker">
      <FeedStatus feed={alerts} />
      {items?.length === 0 && !alerts.failed.value && (
        <div class="ticker-empty">No active Iredell County alerts</div>
      )}
      {!!items?.length && (
        <>
          <div class="ticker-label">
            {alerts.failed.value ? "Last known" : "Alerts"}
          </div>
          <div class="ticker-content">
            <div class="ticker-scroll">
              {[...items, ...items].map((a, i) => (
                <div key={a.id + i} class="ticker-item">
                  <span
                    class="alert-dot"
                    style={{ backgroundColor: a.color }}
                  />
                  {a.event} · {a.areaDesc}
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
