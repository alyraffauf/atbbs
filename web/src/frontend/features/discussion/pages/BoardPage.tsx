import { PenLine } from "lucide-react";
import { useLoaderData } from "react-router-dom";
import { useEffect, useRef } from "react";
import {
  skipToken,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useAuth } from "../../auth/auth";
import { usePageTitle } from "../../../app/browser/usePageTitle";
import { relativeDate } from "../../../ui/dates";
import * as limits from "@atbbs/core/schema";
import { getPostModeration } from "@atbbs/core/moderation";
import { useDiscussionReadContext } from "../useDiscussionReadContext";
import { boardThreadsInfiniteQuery } from "../../../features/discussion/queries";
import { threadUrl } from "../../../app/router/urls";
import ThreadListItem, { ThreadListHeader } from "../components/ThreadListItem";
import PostComposer from "../components/PostComposer";
import ListSkeleton from "../../../app/layout/ListSkeleton";
import type { BoardLoaderData } from "../../../app/router/loaders/content";
import { pendingBoardThreadsKey } from "../cache";
import type { ThreadSummary } from "@atbbs/core/discussion";
import { useBoardPosting } from "../useBoardPosting";

export default function BoardPage() {
  const {
    handle,
    bbs,
    board,
    readContext: initialContext,
  } = useLoaderData() as BoardLoaderData;
  const { user } = useAuth();
  const { readContext = initialContext, policy } = useDiscussionReadContext(
    bbs,
    initialContext.moderation,
  );
  const { moderation, viewerDid } = readContext;
  const previousModeration = useRef(moderation);

  const client = useQueryClient();
  const boardQuery = boardThreadsInfiniteQuery(
    bbs.identity.did,
    board.slug,
    readContext,
  );
  const {
    data: threadPages,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
    isError,
    refetch,
  } = useInfiniteQuery(boardQuery);
  const { did } = bbs.identity;
  const { slug } = board;
  const { audience } = readContext;

  useEffect(() => {
    if (previousModeration.current === moderation) return;
    previousModeration.current = moderation;
    void client
      .cancelQueries({
        queryKey: ["board-threads", did, slug, audience, viewerDid],
        exact: true,
      })
      .then(() => refetch());
  }, [moderation, client, did, slug, audience, viewerDid, refetch]);

  const pendingKey = pendingBoardThreadsKey(did, slug, viewerDid);
  const { data: pendingThreads = [] } = useQuery<ThreadSummary[]>({
    queryKey: pendingKey,
    queryFn: skipToken,
  });
  const indexedThreads =
    threadPages?.pages.flatMap((page) => page.threads) ?? [];
  useEffect(() => {
    if (!threadPages) return;
    const indexedUris = new Set(
      threadPages.pages.flatMap((page) =>
        page.threads.map((thread) => thread.uri),
      ),
    );
    client.setQueryData<ThreadSummary[]>(
      pendingBoardThreadsKey(did, slug, viewerDid),
      (current) => current?.filter((thread) => !indexedUris.has(thread.uri)),
    );
  }, [client, did, slug, viewerDid, threadPages]);

  const indexedUris = new Set(indexedThreads.map((thread) => thread.uri));
  const seen = new Set<string>();
  const threads = [
    ...pendingThreads.filter((thread) => !indexedUris.has(thread.uri)),
    ...indexedThreads,
  ].filter((thread) => {
    if (seen.has(thread.uri)) return false;
    seen.add(thread.uri);
    return getPostModeration(moderation, thread, viewerDid, did).isVisible;
  });

  usePageTitle(`${board.name} — ${bbs.site.name}`);

  const createThread = useBoardPosting(bbs, board, handle, readContext);

  return (
    <>
      <div className="mb-6">
        <h1 className="text-lg text-neutral-200 mb-1">{board.name}</h1>
        <p className="text-neutral-400">{board.description}</p>
      </div>

      {user && (
        <details className="mb-6 border border-neutral-800 rounded p-4">
          <summary className="text-neutral-300 cursor-pointer inline-flex items-center gap-1.5">
            <PenLine size={14} /> new thread
          </summary>
          <PostComposer
            key={`${user.did}/${bbs.identity.did}/${board.slug}`}
            className="mt-4"
            onSave={(draft) => createThread.mutateAsync(draft)}
            title={{
              placeholder: "Thread title",
              maxLength: limits.POST_TITLE,
            }}
            bodyMaxLength={limits.POST_BODY}
          />
        </details>
      )}

      <div>
        {policy.isError && (
          <p className="text-xs text-amber-500 mb-3">
            Moderation data could not be refreshed. Showing verified cached
            data.
          </p>
        )}
        {!threadPages && !threads.length && isError ? (
          <p role="alert">
            Could not load threads.{" "}
            <button onClick={() => void refetch()}>Retry</button>
          </p>
        ) : !threadPages && !threads.length ? (
          <ListSkeleton />
        ) : threads.length ? (
          <>
            <ThreadListHeader />
            {threads.map((t) => (
              <ThreadListItem
                key={t.uri}
                to={threadUrl(handle, t.did, t.rkey)}
                title={t.title}
                preview={t.body.substring(0, 120)}
                authorHandle={t.handle}
                participants={t.participants}
                replyCount={t.replyCount}
                activity={relativeDate(t.lastActivityAt)}
              />
            ))}
          </>
        ) : (
          <p className="text-neutral-400">No threads yet.</p>
        )}
      </div>

      {hasNextPage && (
        <div className="mt-6 text-center">
          {isFetchNextPageError && (
            <p role="alert">Could not load the next page.</p>
          )}
          <button
            onClick={() => fetchNextPage()}
            disabled={isFetchingNextPage}
            className="text-neutral-400 hover:text-neutral-300"
          >
            {isFetchingNextPage
              ? "loading..."
              : isFetchNextPageError
                ? "retry next page"
                : "next page →"}
          </button>
        </div>
      )}
    </>
  );
}
