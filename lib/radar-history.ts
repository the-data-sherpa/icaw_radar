import { signal } from "@preact/signals";
import type { Engine } from "./map-loader.ts";

const key = "icaw.radar.history.v1";
const limit = 30;
export type Issue = {
  at: number;
  engine: Engine;
  minutes: number;
  elapsed: number;
  reason: string;
  outcome:
    | "Retry succeeded"
    | "Retry failed"
    | "Failed"
    | "Still loading"
    | "Coverage restored"
    | "Incomplete";
};
type Visit = {
  start: number;
  issues: Issue[];
  retries: number;
  recovered: number;
  incomplete: boolean;
  tileError: boolean;
};
export const visits = signal<Visit[]>([]);
export const temporary = signal(false);
let current: Visit | undefined;

function read(): Visit[] {
  try {
    const rows = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (Array.isArray(rows)) {
      return rows.filter((v) =>
        Number.isFinite(v?.start) &&
        Number.isSafeInteger(v.retries) && Number.isSafeInteger(v.recovered) &&
        Array.isArray(v.issues) && v.issues.every((i: Issue) =>
          Number.isFinite(i?.at) && typeof i.reason === "string" &&
          typeof i.outcome === "string" && typeof i.engine === "string" &&
          Number.isFinite(i.elapsed) && Number.isFinite(i.minutes)
        )
      ).slice(0, limit);
    }
  } catch (error) {
    if (!(error instanceof SyntaxError)) temporary.value = true;
  }
  return [];
}

export function refreshHistory() {
  const rows = temporary.peek() ? [] : read();
  const active = current;
  visits.value = active
    ? [active, ...rows.filter((v) => v.start !== active.start)].slice(
      0,
      limit,
    )
    : rows;
}

function save() {
  refreshHistory();
  if (temporary.peek()) return;
  try {
    localStorage.setItem(key, JSON.stringify(visits.peek()));
  } catch {
    temporary.value = true;
    visits.value = current ? [current] : [];
  }
}

export function beginVisit() {
  if (current || typeof window === "undefined") return;
  current = {
    start: performance.timeOrigin,
    issues: [],
    retries: 0,
    recovered: 0,
    incomplete: false,
    tileError: false,
  };
  save();
}

// Persist bounded summaries only. No tile URLs, coordinates, raw errors or user IDs.
export function logIssue(issue: Issue) {
  beginVisit();
  if (!current) return;
  if (issue.outcome === "Retry succeeded") current.recovered++;
  if (issue.outcome.startsWith("Retry ")) current.retries++;
  if (issue.outcome === "Failed" || current.retries) current.tileError = true;
  if (issue.outcome === "Incomplete" || issue.outcome === "Still loading") {
    current.incomplete = true;
  }
  current.issues = [issue, ...current.issues].slice(0, 10);
  save();
}

export function clearHistory() {
  current = undefined;
  visits.value = [];
  try {
    localStorage.removeItem(key);
  } catch {
    temporary.value = true;
  }
}
