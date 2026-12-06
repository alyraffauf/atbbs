import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import type { SubmittedPostDraft } from "./components/PostComposer";
import { alertOnError } from "../../app/browser/alerts";
import { useAuth } from "../auth/auth";
import type { NewsPost } from "@atbbs/core/discussion";
import {
  newsQuery,
  newsPostQuery,
  type DiscussionReadContext,
} from "./queries";
import type { Community } from "@atbbs/core/community";
import { queryClient } from "../../app/queryClient";
import { pendingNewsKey } from "./newsCache";
import { bbsUrl } from "../../app/router/urls";
import { pendingAttachmentsFromFiles } from "../../features/discussion/browser/pendingAttachment";

export function usePostNews(bbs: Community, context?: DiscussionReadContext) {
  const { writer } = useAuth();
  return useMutation({
    mutationFn: async (input: SubmittedPostDraft) => {
      if (!writer) throw new Error("Not signed in");
      return writer.createNews({
        communityDid: bbs.identity.did,
        title: input.title ?? "",
        body: input.body,
        attachments: pendingAttachmentsFromFiles(input.files),
        submission: input.submission,
      });
    },
    onSuccess: async (record, draft) => {
      const did = bbs.identity.did;
      const lists = { queryKey: ["news", did] };
      await queryClient.cancelQueries(lists);
      await queryClient.invalidateQueries({ ...lists, refetchType: "none" });
      const item: NewsPost = {
        uri: record.uri,
        rkey: record.rkey,
        createdAt: record.createdAt,
        title: draft.title ?? "",
        body: draft.body,
        attachments: record.attachments,
      };
      queryClient.setQueryData<NewsPost[]>(
        pendingNewsKey(did),
        (previous = []) => [
          item,
          ...previous.filter((post) => post.rkey !== item.rkey),
        ],
      );
      if (context?.viewerDid !== did) return;
      queryClient.setQueryData<NewsPost[]>(
        newsQuery(did, context).queryKey,
        (previous) => [
          item,
          ...(previous ?? []).filter((post) => post.rkey !== record.rkey),
        ],
      );
      queryClient.setQueryData(
        newsPostQuery(did, record.rkey, context).queryKey,
        item,
      );
    },
    onError: alertOnError("post"),
  });
}

export function useDeleteNews(bbsDid: string, handle: string, rkey: string) {
  const { writer } = useAuth();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: async () => {
      if (!writer) throw new Error("Not signed in");
      await writer.deletePost(rkey);
    },
    onSuccess: async () => {
      await queryClient.cancelQueries({
        queryKey: ["news-post", bbsDid, rkey],
      });
      queryClient.setQueriesData(
        { queryKey: ["news-post", bbsDid, rkey] },
        null,
      );
      const lists = { queryKey: ["news", bbsDid] };
      await queryClient.cancelQueries(lists);
      queryClient.setQueryData<NewsPost[]>(pendingNewsKey(bbsDid), (items) =>
        items?.filter((item) => item.rkey !== rkey),
      );
      queryClient.setQueriesData<NewsPost[]>(lists, (items) =>
        items?.filter((item) => item.rkey !== rkey),
      );
      navigate(bbsUrl(handle));
    },
    onError: alertOnError("delete"),
  });
}
