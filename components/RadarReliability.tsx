import { useSignal } from "@preact/signals";
import { eastern } from "@/lib/feeds.ts";
import {
  clearHistory,
  refreshHistory,
  temporary,
  visits,
} from "@/lib/radar-history.ts";

export function RadarReliability() {
  const checking = useSignal(false);
  const result = useSignal("");
  const confirm = useSignal(false);
  const rows = visits.value;
  const retries = rows.reduce((sum, row) => sum + row.retries, 0);
  const recovered = rows.reduce((sum, row) => sum + row.recovered, 0);
  const events = rows.flatMap((v) => v.issues).sort((a, b) => b.at - a.at)
    .slice(0, 10);
  async function checkProvider() {
    checking.value = true;
    try {
      const response = await fetch("/api/radar/provider", {
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw Error();
      const data = await response.json();
      result.value = data.result + " · " + data.elapsed + " ms · " +
        eastern(data.checked, true) + " ET";
    } catch {
      result.value = "Couldn’t reach the radar check. Provider status unknown.";
    } finally {
      checking.value = false;
    }
  }
  return (
    <details
      class="radar-history"
      onToggle={(e) => {
        if (e.currentTarget.open) refreshHistory();
        confirm.value = false;
      }}
    >
      <summary>Radar reliability</summary>
      <p>
        {temporary.value
          ? "Storage unavailable. Showing this page only."
          : "Last 30 radar visits in this browser. Reloading starts a new visit."}
      </p>
      {rows.length
        ? (
          <dl>
            <div>
              <dt>Visits with tile errors</dt>
              <dd>{rows.filter((v) => v.tileError).length} of {rows.length}</dd>
            </div>
            <div>
              <dt>Visits with missing or delayed coverage</dt>
              <dd>
                {rows.filter((v) => v.incomplete).length} of {rows.length}
              </dd>
            </div>
            <div>
              <dt>Automatic tile retries that worked</dt>
              <dd>
                {retries
                  ? recovered + " of " + retries + " (" +
                    Math.round(100 * recovered / retries) + "%)"
                  : "No retries"}
              </dd>
            </div>
          </dl>
        )
        : <p>No radar visits recorded yet.</p>}
      <h3>Radar provider</h3>
      <p>
        Test one current Statesville image from our server to Iowa State. Other
        images and connections may differ. Checks may reuse a result for up to a
        minute.
      </p>
      <button type="button" onClick={checkProvider} disabled={checking.value}>
        Check provider
      </button>
      <p role="status">{checking.value ? "Checking…" : result.value}</p>
      {events.length > 0 && (
        <>
          <h3>Recent issues and recoveries</h3>
          <p>Times in ET. Includes images loaded ahead for playback.</p>
          <ol>
            {events.map((event) => (
              <li>
                <strong>{event.outcome}</strong> · {event.reason}
                <div>
                  {eastern(event.at, true)} · {event.engine} ·{" "}
                  {event.minutes ? "−" + event.minutes + " min" : "Latest"} ·
                  {" "}
                  {event.elapsed} ms
                </div>
              </li>
            ))}
          </ol>
        </>
      )}
      {rows.length > 0 && (confirm.value
        ? (
          <>
            <button
              type="button"
              onClick={() => {
                clearHistory();
                confirm.value = false;
              }}
            >
              Confirm clear
            </button>{" "}
            <button type="button" onClick={() => confirm.value = false}>
              Cancel
            </button>
          </>
        )
        : (
          <button type="button" onClick={() => confirm.value = true}>
            Clear radar history
          </button>
        ))}
    </details>
  );
}
