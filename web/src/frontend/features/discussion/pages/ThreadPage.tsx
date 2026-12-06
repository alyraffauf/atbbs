import { useDeferredValue, useState } from "react";
import { useLoaderData } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import PostComposer from "../components/PostComposer";
import ThreadPresentation from "../components/ThreadPresentation";
import { useAuth } from "../../auth/auth";
import * as limits from "@atbbs/core/schema";
import { getPostModeration } from "@atbbs/core/moderation";
import { useDiscussionReadContext } from "../useDiscussionReadContext";
import { threadRootQuery } from "../queries";
import type { Reply } from "@atbbs/core/discussion";
import { useModerationMutations } from "../../moderation/useModerationMutations";
import { useThreadMutations } from "../useThreadMutations";
import { useThreadReplies } from "../useThreadReplies";
import type { ThreadLoaderData } from "../../../app/router/loaders/content";

export default function ThreadPage() {
  const {
    handle,
    bbs,
    thread: initialThread,
    readContext: initialContext,
  } = useLoaderData() as ThreadLoaderData;
  const { readContext = initialContext, policy } = useDiscussionReadContext(
    bbs,
    initialContext.moderation,
  );
  const { moderation, viewerDid } = readContext;
  const root = useQuery(
    threadRootQuery(
      bbs.identity.did,
      initialThread.did,
      initialThread.rkey,
      readContext,
    ),
  );
  const thread = root.data ?? initialThread;
  const isVisible = getPostModeration(
    moderation,
    thread,
    viewerDid,
    bbs.identity.did,
  ).isVisible;
  const title = `${isVisible ? thread.title : "Thread unavailable"} — ${bbs.site.name}`;

  if (!isVisible) {
    return (
      <>
        <title>{title}</title>
        <p>This thread is unavailable.</p>
      </>
    );
  }
  return (
    <>
      <title>{title}</title>
      <ThreadContent
        {...{ handle, bbs, thread, readContext }}
        moderationIsStale={policy.isError}
      />
    </>
  );
}

function ThreadContent({
  handle,
  bbs,
  thread,
  readContext,
  moderationIsStale,
}: ThreadLoaderData & { moderationIsStale: boolean }) {
  const { user } = useAuth();
  const { moderation } = readContext;
  // Keep the composer mounted while replies load under a changed policy.
  const replyModeration = useDeferredValue(moderation);
  const {
    page,
    setPage,
    totalPages,
    hasReplyRefs,
    replies,
    parentReplies,
    truncated,
    scrollToReply,
    replyRef,
  } = useThreadReplies(thread.uri, {
    ...readContext,
    moderation: replyModeration,
  });
  const [replyingTo, setReplyingTo] = useState<{
    uri: string;
    handle: string;
    replyRkey: string;
  } | null>(null);

  const { createReply, deleteReply, deleteThread } = useThreadMutations({
    bbs,
    thread,
    handle,
    scrollToReply,
    readContext,
    onReplyCreated: () => setReplyingTo(null),
  });
  const { ban, unban, hide, unhide } = useModerationMutations();

  function onDeleteThread() {
    if (confirm("Delete this thread?")) deleteThread.mutate();
  }

  function onDeleteReply(reply: Reply) {
    if (confirm("Delete this reply?")) deleteReply.mutate(reply);
  }

  function onBan(did: string) {
    if (confirm("Ban this user from your community?")) ban.mutate(did);
  }

  function onUnban(did: string) {
    if (!confirm("Unban this user?")) return;
    const rkeys = moderation.banRkeys[did];
    if (rkeys && !unban.isPending) unban.mutate(rkeys);
  }

  function onHide(uri: string) {
    if (confirm("Hide this post?")) hide.mutate(uri);
  }

  function onUnhide(uri: string) {
    if (!confirm("Unhide this post?")) return;
    const rkeys = moderation.hideRkeys[uri];
    if (rkeys && !unhide.isPending) unhide.mutate(rkeys);
  }

  return (
    <>
      <ThreadPresentation
        thread={thread}
        replies={replies}
        hasReplyRefs={hasReplyRefs}
        parentReplies={parentReplies}
        moderation={moderation}
        moderationIsStale={moderationIsStale}
        userDid={user?.did}
        sysopDid={bbs.identity.did}
        page={page}
        totalPages={totalPages}
        truncated={truncated}
        onPageChange={setPage}
        onReplyTo={(reply) =>
          setReplyingTo({
            uri: reply.uri,
            handle: reply.handle,
            replyRkey: reply.rkey,
          })
        }
        onParentClick={scrollToReply}
        replyRef={replyRef}
        onDeleteThread={onDeleteThread}
        onDeleteReply={onDeleteReply}
        onBan={onBan}
        onUnban={onUnban}
        onHide={onHide}
        onUnhide={onUnhide}
      >
        {user && (
          <PostComposer
            key={`${user.did}/${thread.uri}`}
            className="mt-6 border border-neutral-800 rounded p-4"
            onSave={(draft) =>
              createReply.mutateAsync({
                ...draft,
                parent: replyingTo?.uri ?? null,
                parentRkey: replyingTo?.replyRkey ?? null,
              })
            }
            bodyPlaceholder="Write a reply..."
            bodyRows={3}
            bodyMaxLength={limits.POST_BODY}
            replyingTo={replyingTo}
            onClearReplyTo={() => setReplyingTo(null)}
            submitLabel="reply"
          />
        )}
      </ThreadPresentation>
    </>
  );
}
