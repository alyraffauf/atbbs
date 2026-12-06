import type { QueryClient } from "@tanstack/react-query";
import type { NewsPost } from "@atbbs/core/discussion";

// Only the sysop merges locally confirmed posts with the public index.
export const pendingNewsKey = (did: string) => ["pending-news", did] as const;

export function mergeIndexedNews(
  client: QueryClient,
  did: string,
  indexed: NewsPost[],
) {
  const key = pendingNewsKey(did);
  const pending = client.getQueryData<NewsPost[]>(key);
  if (!pending?.length) return indexed;
  const known = new Set(indexed.map((post) => post.rkey));
  const outstanding = pending.filter((post) => !known.has(post.rkey));
  if (outstanding.length !== pending.length)
    client.setQueryData(key, outstanding);
  return [...outstanding, ...indexed].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );
}
