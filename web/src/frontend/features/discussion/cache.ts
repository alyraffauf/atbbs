import type { InfiniteData, QueryClient } from "@tanstack/react-query";
import type {
  ReplyRef,
  ReplyRefsResult,
  ThreadPageResult,
} from "@atbbs/core/discussion";
import { refToUri } from "./pagination";

export const pendingReplyRefsKey = (threadUri: string) =>
  ["pending-reply-refs", threadUri] as const;

const MAX_REPLY_REFS = 2_000;

function mergeReplyRefs(
  result: ReplyRefsResult,
  pending: ReplyRef[],
): ReplyRefsResult {
  const byUri = new Map(
    [...result.items, ...pending].map((ref) => [refToUri(ref), ref]),
  );
  const items = [...byUri.values()];
  return {
    ...result,
    items: items.slice(-MAX_REPLY_REFS),
    truncated: result.truncated || items.length > MAX_REPLY_REFS,
  };
}

export function mergeConfirmedReplyRefs(
  client: QueryClient,
  threadUri: string,
  result: ReplyRefsResult,
): ReplyRefsResult {
  const key = pendingReplyRefsKey(threadUri);
  const indexed = new Set(result.items.map(refToUri));
  const pending = client.getQueryData<ReplyRef[]>(key) ?? [];
  const outstanding = pending.filter((ref) => !indexed.has(refToUri(ref)));
  if (outstanding.length !== pending.length)
    client.setQueryData(key, outstanding);
  return mergeReplyRefs(result, outstanding);
}

export function appendConfirmedReplyRef(
  client: QueryClient,
  threadUri: string,
  ref: ReplyRef,
) {
  const key = pendingReplyRefsKey(threadUri);
  client.setQueryData<ReplyRef[]>(key, (current = []) =>
    [...current.filter((item) => refToUri(item) !== refToUri(ref)), ref].slice(
      -MAX_REPLY_REFS,
    ),
  );
  client.setQueriesData<ReplyRefsResult>(
    { queryKey: ["thread-refs", threadUri] },
    (current) => current && mergeReplyRefs(current, [ref]),
  );
}

export function removeConfirmedReply(
  client: QueryClient,
  threadUri: string,
  replyUri: string,
) {
  const keep = (ref: ReplyRef) => refToUri(ref) !== replyUri;
  client.setQueryData<ReplyRef[]>(pendingReplyRefsKey(threadUri), (current) =>
    current?.filter(keep),
  );
  client.setQueriesData<ReplyRefsResult>(
    { queryKey: ["thread-refs", threadUri] },
    (current) => current && { ...current, items: current.items.filter(keep) },
  );
  void client.invalidateQueries({ queryKey: ["thread-page", threadUri] });
}

export const pendingBoardThreadsKey = (
  bbsDid: string,
  slug: string,
  viewerDid?: string,
) => ["pending-board-threads", bbsDid, slug, viewerDid] as const;

export async function removeDeletedThread(
  client: QueryClient,
  thread: { uri: string; did: string; rkey: string },
  bbsDid: string,
) {
  const queries = [
    ["thread-root", bbsDid, thread.did, thread.rkey],
    ["thread-refs", thread.uri],
    ["thread-page", thread.uri],
    pendingReplyRefsKey(thread.uri),
  ];
  const boardQueries = { queryKey: ["board-threads", bbsDid] };
  await Promise.all([
    ...queries.map((queryKey) => client.cancelQueries({ queryKey })),
    client.cancelQueries(boardQueries),
  ]);
  for (const queryKey of queries) client.removeQueries({ queryKey });

  client.setQueriesData<InfiniteData<ThreadPageResult>>(
    boardQueries,
    (current) =>
      current && {
        ...current,
        pages: current.pages.map((page) => ({
          ...page,
          threads: page.threads.filter((item) => item.uri !== thread.uri),
        })),
      },
  );
  client.setQueriesData<ThreadPageResult["threads"]>(
    { queryKey: ["pending-board-threads", bbsDid] },
    (current) => current?.filter((item) => item.uri !== thread.uri),
  );
}
