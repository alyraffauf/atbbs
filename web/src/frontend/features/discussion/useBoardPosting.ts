import {
  useMutation,
  useQueryClient,
  type QueryClient,
  type InfiniteData,
  type QueryKey,
} from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth/auth";
import type { Board, Community } from "@atbbs/core/community";
import type { ThreadSummary, ThreadPageResult } from "@atbbs/core/discussion";
import { myThreadsQuery } from "../../features/dashboard/queries";
import { boardThreadsInfiniteQuery } from "../../features/discussion/queries";
import { pendingBoardThreadsKey } from "./cache";
import { threadUrl } from "../../app/router/urls";
import { pendingAttachmentsFromFiles } from "../../features/discussion/browser/pendingAttachment";
import { alertOnError } from "../../app/browser/alerts";
import type { SubmittedPostDraft } from "./components/PostComposer";
import type { DiscussionReadContext } from "./queries";

async function waitForThreadIndexing(
  queryClient: QueryClient,
  keys: { board: QueryKey; pending: QueryKey },
  threadUri: string,
) {
  const delays = [500, 800, 1300, 2100, 3400];
  for (const delay of delays) {
    await new Promise((resolve) => setTimeout(resolve, delay));
    try {
      await queryClient.refetchQueries({ queryKey: keys.board });
    } catch {
      continue;
    }
    const data = queryClient.getQueryData<InfiniteData<ThreadPageResult>>(
      keys.board,
    );
    if (
      data?.pages.some((page) =>
        page.threads.some((thread) => thread.uri === threadUri),
      )
    ) {
      queryClient.setQueryData<ThreadSummary[]>(keys.pending, (current) =>
        current?.filter((thread) => thread.uri !== threadUri),
      );
      return;
    }
  }
}

export function useBoardPosting(
  bbs: Community,
  board: Board,
  handle: string,
  readContext: DiscussionReadContext,
) {
  const { user, writer } = useAuth();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  return useMutation({
    mutationFn: async (input: SubmittedPostDraft) => {
      if (!writer) throw new Error("Not signed in");
      return writer.createThread({
        communityDid: bbs.identity.did,
        boardSlug: board.slug,
        title: input.title ?? "",
        body: input.body,
        attachments: pendingAttachmentsFromFiles(input.files),
        submission: input.submission,
      });
    },
    onSuccess: (record, input) => {
      if (!user) return;
      const { did, rkey, createdAt } = record;
      const newThread: ThreadSummary = {
        uri: record.uri,
        did,
        rkey,
        handle: user.handle,
        title: input.title ?? "",
        body: input.body,
        createdAt,
        lastActivityAt: createdAt,
        replyCount: 0,
        participants: [{ did, handle: user.handle }],
      };
      const boardKey = boardThreadsInfiniteQuery(
        bbs.identity.did,
        board.slug,
        readContext,
      ).queryKey;
      const pendingKey = pendingBoardThreadsKey(
        bbs.identity.did,
        board.slug,
        user.did,
      );
      queryClient.setQueryData<ThreadSummary[]>(pendingKey, (current = []) => [
        newThread,
        ...current.filter((thread) => thread.uri !== newThread.uri),
      ]);
      void waitForThreadIndexing(
        queryClient,
        { board: boardKey, pending: pendingKey },
        record.uri,
      );
      void queryClient.invalidateQueries(myThreadsQuery(user.pdsUrl, user.did));
      navigate(threadUrl(handle, did, rkey));
    },
    onError: alertOnError("post"),
  });
}
