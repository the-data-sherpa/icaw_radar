import { eastern, type Feed } from "@/lib/feeds.ts";
export function FeedStatus<T>(
  { feed, label = feed.name }: { feed: Feed<T>; label?: string },
) {
  if (feed.failed.value) {
    return (
      <span class="feed-failure" role="status">
        {label} {feed.checked.value ? "update failed" : "unavailable"}
        {feed.checked.value
          ? ` · Last checked ${eastern(feed.checked.value, true)} ET`
          : ""}{" "}
        <button
          type="button"
          disabled={feed.loading.value}
          onClick={feed.refresh}
        >
          {feed.loading.value ? "Retrying…" : "Retry"}
        </button>
      </span>
    );
  }
  if (!feed.checked.value) {
    return <span role="status">Checking {label.toLowerCase()}…</span>;
  }
  return null;
}
