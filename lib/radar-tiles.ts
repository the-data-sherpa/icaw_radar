import { isPng, radarPrefix } from "./radar-service.ts";
import { signal } from "@preact/signals";
import { beginVisit, logIssue } from "./radar-history.ts";
import type { Engine } from "./map-loader.ts";

export const retrying = signal<Record<number, number>>({});
const protocol = "icaw-radar";
export function radarProtocolUrl(url: string) {
  return url.replace(radarPrefix, protocol + "://");
}

export function registerRadarProtocol(lib: {
  addProtocol: (name: string, handler: typeof load) => void;
}) {
  function load({ url }: { url: string }, controller: AbortController) {
    return fetchRadarTile(
      url.replace(protocol + "://", radarPrefix),
      controller.signal,
      "MapLibre",
    );
  }
  lib.addProtocol(protocol, load);
}

function delay(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const cancel = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", cancel);
      resolve();
    }, ms);
    signal.addEventListener("abort", cancel, { once: true });
  });
}

// Both maps use the same retry budget. A pan or layer removal cancels the
// request and any backoff, and is never recorded as a provider error.
export async function fetchRadarTile(
  url: string,
  signal: AbortSignal,
  engine: Engine,
) {
  beginVisit();
  const minutes = Number(url.match(/-m(\d+)m\//)?.[1] ?? 0);
  const at = Date.now();
  let first = "";
  const change = (n: number) => {
    const counts = retrying.peek();
    retrying.value = { ...counts, [minutes]: (counts[minutes] ?? 0) + n };
  };
  try {
    for (let attempt = 0;; attempt++) {
      signal.throwIfAborted();
      const controller = new AbortController();
      const cancel = () => controller.abort();
      const timer = setTimeout(cancel, 18000);
      signal.addEventListener("abort", cancel, { once: true });
      let reason = "Network or access error", retry = true;
      try {
        const response = await fetch(url, {
          signal: controller.signal,
          cache: attempt ? "reload" : "default",
        });
        if (!response.ok) {
          reason = "HTTP " + response.status;
          retry = response.status === 408 || response.status >= 500;
          await response.body?.cancel();
        } else {
          const data = await response.arrayBuffer();
          signal.throwIfAborted();
          if (isPng(data)) {
            if (first) {
              logIssue({
                at,
                minutes,
                engine,
                reason: first,
                elapsed: Date.now() - at,
                outcome: "Retry succeeded",
              });
            }
            return {
              data,
              cacheControl: response.headers.get("cache-control"),
              expires: response.headers.get("expires"),
            };
          }
          reason = "Invalid radar image";
        }
      } catch {
        signal.throwIfAborted();
        if (controller.signal.aborted) reason = "Request timed out";
      } finally {
        clearTimeout(timer);
        signal.removeEventListener("abort", cancel);
      }
      signal.throwIfAborted();
      if (attempt || !retry) {
        logIssue({
          at,
          minutes,
          engine,
          reason: first && first !== reason ? first + " → " + reason : reason,
          elapsed: Date.now() - at,
          outcome: attempt ? "Retry failed" : "Failed",
        });
        throw new Error(reason);
      }
      first = reason;
      change(1);
      await delay(500 + Math.random() * 250, signal);
    }
  } finally {
    if (first) change(-1);
  }
}
