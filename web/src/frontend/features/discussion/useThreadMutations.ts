import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import type { SubmittedPostDraft } from "./components/PostComposer";
import { alertOnError } from "../../app/browser/alerts";
import { useAuth } from "../auth/auth";
import type { Community } from "@atbbs/core/community";
import { POST } from "@atbbs/core";
import { myThreadsQuery } from "../../features/dashboard/queries";
import type {
  Reply,
  ReplyRef,
  ReplyRefsResult,
  Thread,
} from "@atbbs/core/discussion";
import { bbsUrl } from "../../app/router/urls";
import {
  appendConfirmedReplyRef,
  removeConfirmedReply,
  removeDeletedThread,
} from "./cache";
import { pendingAttachmentsFromFiles } from "../../features/discussion/browser/pendingAttachment";
import { threadRefsQuery, type DiscussionReadContext } from "./queries";

interface ThreadMutationOptions {
  bbs: Community;
  thread: Thread;
  handle: string;
  scrollToReply: (uri: string, refs: ReplyRef[]) => void;
  onReplyCreated: () => void;
  readContext: DiscussionReadContext;
}

export function useThreadMutations(options: ThreadMutationOptions) {
  const { bbs, thread, handle, scrollToReply, onReplyCreated, readContext } =
    options;
  const { user, writer } = useAuth();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const threadUri = thread.uri;

  const createReply = useMutation({
    mutationFn: async (
      input: SubmittedPostDraft & {
        parent: string | null;
        parentRkey: string | null;
      },
    ) => {
      if (!writer || !user) throw new Error("Not signed in");
      const record = await writer.createReply({
        communityDid: bbs.identity.did,
        boardSlug: thread.boardSlug,
        threadUri,
        parent: input.parent ?? undefined,
        body: input.body,
        attachments: pendingAttachmentsFromFiles(input.files),
        submission: input.submission,
      });
      return record;
    },
    onSuccess: async (record) => {
      await queryClient.cancelQueries({ queryKey: ["thread-refs", threadUri] });
      appendConfirmedReplyRef(queryClient, threadUri, {
        did: record.did,
        collection: POST,
        rkey: record.rkey,
      });
      const { queryKey } = threadRefsQuery(threadUri, readContext.audience);
      const refs =
        queryClient.getQueryData<ReplyRefsResult>(queryKey)?.items ?? [];
      onReplyCreated();
      scrollToReply(record.uri, refs);
    },
    onError: alertOnError("post reply"),
  });

  const deleteReply = useMutation({
    mutationFn: async (reply: Reply) => {
      if (!writer) throw new Error("Not signed in");
      await writer.deletePost(reply.rkey);
      return reply;
    },
    onSuccess: async (reply) => {
      await queryClient.cancelQueries({ queryKey: ["thread-refs", threadUri] });
      removeConfirmedReply(queryClient, threadUri, reply.uri);
    },
    onError: alertOnError("delete"),
  });

  const deleteThread = useMutation({
    mutationFn: async () => {
      if (!writer) throw new Error("Not signed in");
      await writer.deletePost(thread.rkey);
    },
    onSuccess: async () => {
      await navigate(bbsUrl(handle), { replace: true });
      await removeDeletedThread(queryClient, thread, bbs.identity.did);
      if (user) {
        void queryClient.invalidateQueries(
          myThreadsQuery(user.pdsUrl, user.did),
        );
      }
    },
    onError: alertOnError("delete"),
  });

  return { createReply, deleteReply, deleteThread };
}
