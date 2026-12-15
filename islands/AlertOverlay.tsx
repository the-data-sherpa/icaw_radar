import { RadarReliability } from "@/components/RadarReliability.tsx";
import { useEffect, useRef } from "preact/hooks";
import { useSignal } from "@preact/signals";
import { audioAlerts } from "@/lib/audio-alerts.ts";
import { alerts, diagnostics, eastern, useFeed, zones } from "@/lib/feeds.ts";
import { FeedStatus } from "@/components/FeedStatus.tsx";

function Diagnostics() {
  return (
    <details class="feed-log">
      <summary>Data status · this tab</summary>
      <p>Times in ET. Counts cover this visit.</p>
      {Object.entries(diagnostics.value).map(([key, m]) => (
        <div key={key}>
          <strong>{key} · {m.result}</strong>
          <div>Attempt {eastern(m.attempt)} · {m.duration} ms</div>
          <div>Last success {m.success ? eastern(m.success, true) : "—"}</div>
          {m.source && <div>Source {m.source}</div>}
          {m.failedTiles > 0 && <div>Failed tiles {m.failedTiles}</div>}
          <div>Failures {m.failures} · Recoveries {m.recoveries}</div>
        </div>
      ))}
    </details>
  );
}

export default function AlertOverlay(
  { broadcast = false }: { broadcast?: boolean },
) {
  useFeed(alerts);
  const list = alerts.data.value ?? [];
  const dismissed = useRef(new Set<string>());
  const current = useSignal("");
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const active = list.find((a) => a.id === current.value);
  const next = list.find((a) => a.isEmergency && !dismissed.current.has(a.id));
  useEffect(() => {
    audioAlerts.loadPreference();
  }, []);
  useEffect(() => {
    for (const id of dismissed.current) {
      if (!list.some((a) => a.id === id)) dismissed.current.delete(id);
    }
    if (!active && next && !alerts.failed.value) {
      dialog.current?.close();
      current.value = next.id;
      if (audioAlerts.isEnabled() && !audioAlerts.hasPlayed(next.id)) {
        audioAlerts.playAlert(next.event, next.id);
      }
    }
  }, [alerts.data.value, alerts.failed.value, current.value]);
  useEffect(() => {
    if (!active) return;
    const id = active.id;
    const dismiss = () => {
      dismissed.current.add(id);
      current.value = "";
      trigger.current?.focus();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Tab") {
        e.preventDefault();
        close.current?.focus();
      }
      if (e.key === "Escape") {
        e.preventDefault();
        dismiss();
      }
    };
    close.current?.focus();
    const timer = setTimeout(dismiss, 15000);
    document.addEventListener("keydown", key);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("keydown", key);
    };
  }, [active?.id]);
  const failed = alerts.failed.value;
  const checked = alerts.checked.value;
  return (
    <>
      {!broadcast && (
        <>
          <button
            ref={trigger}
            type="button"
            class="county-alerts"
            data-state={failed ? "failed" : list.length ? "active" : "normal"}
            aria-haspopup="dialog"
            onClick={() => dialog.current?.showModal()}
          >
            <strong aria-live="polite">
              {failed
                ? "Alerts ⚠"
                : checked
                ? `Alerts (${list.length})`
                : "Checking…"}
            </strong>
            <small>
              {failed
                ? "Check failed"
                : checked
                ? eastern(checked) + " ET"
                : "Iredell"}
            </small>
          </button>
          <dialog
            class="alert-list"
            ref={dialog}
            aria-labelledby="county-title"
          >
            <header>
              <h2 id="county-title">Iredell County alerts</h2>
              <button
                type="button"
                onClick={() => dialog.current?.close()}
                aria-label="Close alerts"
              >
                ×
              </button>
            </header>
            <FeedStatus feed={alerts} />
            {!failed && !!checked && <p>Checked {eastern(checked, true)} ET</p>}
            {zones.failed.value && <FeedStatus feed={zones} />}
            {failed && list.length > 0 && (
              <strong>Last known alerts · status unconfirmed</strong>
            )}
            {!failed && !!checked && !list.length && (
              <p>No active alerts for Iredell County.</p>
            )}
            {list.map((a) => (
              <article key={a.id} style={{ borderLeftColor: a.color }}>
                <h3>{a.event}</h3>
                <p>{a.areaDesc}</p>
                <strong>Expires {eastern(a.expires, true)} ET</strong>
                <p>{a.headline}</p>
                {a.description && (
                  <details>
                    <summary>Full bulletin</summary>
                    <p>{a.description}</p>
                  </details>
                )}
              </article>
            ))}
            <RadarReliability />
            <Diagnostics />
          </dialog>
        </>
      )}
      {active && (
        <div class="alert-overlay" style={{ "--alert-color": active.color }}>
          <div class="alert-overlay-content" role="alert">
            <div class="alert-overlay-icon">!</div>
            <div class="alert-overlay-event">{active.event}</div>
            <div class="alert-overlay-headline">{active.headline}</div>
            <div class="alert-overlay-area">
              {active.areaDesc} · Expires {eastern(active.expires, true)} ET
            </div>
            {failed && (
              <p>Alert check failed · Showing last known information</p>
            )}
            <div class="alert-overlay-dismiss">
              Press Escape or close to return to radar
            </div>
          </div>
          <button
            type="button"
            class="alert-overlay-close"
            ref={close}
            aria-label="Dismiss alert"
            onClick={() => {
              dismissed.current.add(active.id);
              current.value = "";
              trigger.current?.focus();
            }}
          >
            ×
          </button>
        </div>
      )}
    </>
  );
}
