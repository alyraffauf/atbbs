import {
  infiniteQueryOptions,
  queryOptions,
  skipToken,
} from "@tanstack/react-query";
import {
  fetchNews,
  fetchNewsPost,
  fetchThreadRefs,
  fetchThreadRoot,
  hydrateReplyPage,
  hydrateThreadPage,
  type ReplyRef,
  type ThreadSummary,
} from "@atbbs/core/discussion";
import type { ModerationState } from "@atbbs/core/moderation";

import { mergeIndexedNews } from "./newsCache";
import { mergeConfirmedReplyRefs, pendingBoardThreadsKey } from "./cache";
import { refToUri } from "./pagination";

export interface DiscussionReadContext {
  moderation: ModerationState;
  audience: "public" | "sysop";
  viewerDid?: string;
}

export const boardThreadsInfiniteQuery = (
  bbsDid: string,
  slug: string,
  readContext: DiscussionReadContext,
) =>
  infiniteQueryOptions({
    queryKey: [
      "board-threads",
      bbsDid,
      slug,
      readContext.audience,
      readContext.viewerDid,
      readContext.moderation,
    ] as const,
    queryFn: async ({ pageParam, signal, client }) => {
      const page = await hydrateThreadPage(bbsDid, slug, {
        cursor: pageParam,
        moderation: readContext.moderation,
        viewerDid: readContext.viewerDid,
        signal,
      });
      if (!signal.aborted && page.threads.length) {
        const indexedUris = new Set(page.threads.map((thread) => thread.uri));
        client.setQueryData<ThreadSummary[]>(
          pendingBoardThreadsKey(bbsDid, slug, readContext.viewerDid),
          (current) =>
            current?.filter((thread) => !indexedUris.has(thread.uri)),
        );
      }
      return page;
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.cursor ?? undefined,
    refetchOnMount: "always",
  });

export const newsQuery = (
  bbsDid: string,
  readContext?: DiscussionReadContext,
) =>
  queryOptions({
    queryKey: [
      "news",
      bbsDid,
      readContext?.audience,
      readContext?.viewerDid,
      readContext?.moderation,
    ] as const,
    queryFn: readContext
      ? async ({ signal, client }) => {
          const posts = await fetchNews(bbsDid, { ...readContext, signal });
          return !signal.aborted && readContext.viewerDid === bbsDid
            ? mergeIndexedNews(client, bbsDid, posts)
            : posts;
        }
      : skipToken,
  });

export const newsPostQuery = (
  bbsDid: string,
  rkey: string,
  readContext: DiscussionReadContext,
) =>
  queryOptions({
    queryKey: [
      "news-post",
      bbsDid,
      rkey,
      readContext.audience,
      readContext.viewerDid,
      readContext.moderation,
    ] as const,
    queryFn: ({ signal }) =>
      fetchNewsPost(bbsDid, rkey, { ...readContext, signal }),
  });

export const threadRefsQuery = (
  threadUri: string,
  audience: DiscussionReadContext["audience"],
) =>
  queryOptions({
    queryKey: ["thread-refs", threadUri, audience] as const,
    queryFn: async ({ signal, client }) => {
      const result = await fetchThreadRefs(threadUri, { signal });
      return signal.aborted
        ? result
        : mergeConfirmedReplyRefs(client, threadUri, result);
    },
  });

export const threadRootQuery = (
  bbsDid: string,
  did: string,
  tid: string,
  readContext: DiscussionReadContext,
) =>
  queryOptions({
    queryKey: [
      "thread-root",
      bbsDid,
      did,
      tid,
      readContext.audience,
      readContext.viewerDid,
      readContext.moderation,
    ] as const,
    queryFn: ({ signal }) =>
      fetchThreadRoot(bbsDid, did, tid, {
        moderation: readContext.moderation,
        viewerDid: readContext.viewerDid,
        signal,
      }),
  });

export const threadPageQuery = (
  threadUri: string,
  page: number,
  pageRefs: ReplyRef[],
  readContext: DiscussionReadContext,
) =>
  queryOptions({
    queryKey: [
      "thread-page",
      threadUri,
      page,
      [...new Set(pageRefs.map(refToUri))],
      readContext.audience,
      readContext.viewerDid,
      readContext.moderation,
    ] as const,
    queryFn: ({ signal }) =>
      hydrateReplyPage(threadUri, pageRefs, {
        moderation: readContext.moderation,
        viewerDid: readContext.viewerDid,
        signal,
      }),
  });
