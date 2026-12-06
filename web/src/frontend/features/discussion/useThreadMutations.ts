import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import type { SubmittedPostDraft } from "./components/PostComposer";
import { alertOnError } from "../../app/browser/alerts";
import { useAuth } from "../auth/auth";
import type { Community } from "@atbbs/core/community";
import { POST } from "@atbbs/core";
import { myThreadsQuery } from "../../features/dashboard/queries";
import { queryClient } from "../../app/queryClient";
import {
  REPLIES_PER_PAGE,
  type Reply,
  type ReplyRef,
  type Thread,
} from "@atbbs/core/discussion";
import { bbsUrl } from "../../app/router/urls";
import {
  appendRefAndReply,
  cancelRefsRefetch,
  getRefs,
  removeRefAndReply,
  setRefs,
} from "../../features/discussion/cache";
import { pendingAttachmentsFromFiles } from "../../features/discussion/browser/pendingAttachment";
import type { DiscussionReadContext } from "./queries";

interface ThreadMutationOptions {
  bbs: Community;
  thread: Thread;
  handle: string;
  page: number;
  setPage: (page: number) => void;
  onReplyCreated: () => void;
  readContext: DiscussionReadContext;
}

export function useThreadMutations(options: ThreadMutationOptions) {
  const { bbs, thread, handle, page, setPage, onReplyCreated, readContext } =
    options;
  const { user, writer } = useAuth();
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
      return { record, input };
    },
    onSuccess: ({ record, input }) => {
      if (!user) return;
      const { did, rkey } = record;
      const ref: ReplyRef = { did, collection: POST, rkey };
      const reply: Reply = {
        uri: record.uri,
        did,
        rkey,
        handle: user.handle,
        pds: user.pdsUrl,
        body: input.body,
        createdAt: record.createdAt,
        parent: input.parent,
        parentRkey: input.parentRkey,
        attachments: record.attachments,
      };
      const refs = appendRefAndReply(threadUri, ref, reply, readContext);
      onReplyCreated();
      const lastPage = Math.max(1, Math.ceil(refs.length / REPLIES_PER_PAGE));
      if (page !== lastPage) setPage(lastPage);
    },
    onError: alertOnError("post reply"),
  });

  const deleteReply = useMutation({
    mutationFn: async (reply: Reply) => {
      if (!writer) throw new Error("Not signed in");
      await writer.deletePost(reply.rkey);
      return reply;
    },
    onMutate: async (reply) => {
      await cancelRefsRefetch(threadUri, readContext);
      const previousRefs = getRefs(threadUri, readContext);
      removeRefAndReply(threadUri, reply.uri, readContext);
      return { previousRefs };
    },
    onError: (error, _reply, context) => {
      if (context) setRefs(threadUri, context.previousRefs, readContext);
      alertOnError("delete")(error);
    },
  });

  const deleteThread = useMutation({
    mutationFn: async () => {
      if (!writer) throw new Error("Not signed in");
      await writer.deletePost(thread.rkey);
    },
    onSuccess: () => {
      if (user) {
        void queryClient.invalidateQueries(
          myThreadsQuery(user.pdsUrl, user.did),
        );
      }
      navigate(bbsUrl(handle));
    },
    onError: alertOnError("delete"),
  });

  return { createReply, deleteReply, deleteThread };
}
