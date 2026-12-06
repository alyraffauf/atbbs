import type { RefCallback } from "react";
import {
  getPostModeration,
  type ModerationState,
} from "@atbbs/core/moderation";
import type { Reply } from "@atbbs/core/discussion";
import ReplyPostCard from "./ReplyPostCard";

interface ThreadReplyListProps {
  replies: Reply[];
  hasReplyRefs: boolean;
  parentReplies: Record<string, Reply>;
  moderation: ModerationState;
  userDid?: string;
  sysopDid: string;
  onReplyTo: (reply: Reply) => void;
  onParentClick: (uri: string) => void;
  replyRef: (uri: string) => RefCallback<HTMLElement> | undefined;
  onDelete: (reply: Reply) => void;
  onBan: (did: string) => void;
  onUnban: (did: string) => void;
  onHide: (uri: string) => void;
  onUnhide: (uri: string) => void;
}

export default function ThreadReplyList({
  replies,
  hasReplyRefs,
  parentReplies,
  moderation,
  userDid,
  sysopDid,
  onReplyTo,
  onParentClick,
  replyRef,
  onDelete,
  onBan,
  onUnban,
  onHide,
  onUnhide,
}: ThreadReplyListProps) {
  const visibleReplies = replies.filter(
    (reply) =>
      getPostModeration(moderation, reply, userDid, sysopDid).isVisible,
  );

  if (!visibleReplies.length) {
    return (
      <p className="text-neutral-400">
        {hasReplyRefs ? "No visible replies on this page." : "No replies yet."}
      </p>
    );
  }

  return visibleReplies.map((reply) => {
    const parentUri = reply.parent;
    const parentReply = parentUri ? parentReplies[parentUri] : null;
    const replyModeration = getPostModeration(
      moderation,
      reply,
      userDid,
      sysopDid,
    );
    const parentHidden =
      !!parentReply &&
      !getPostModeration(moderation, parentReply, userDid, sysopDid).isVisible;
    return (
      <ReplyPostCard
        key={reply.uri}
        cardRef={replyRef(reply.uri)}
        reply={reply}
        userDid={userDid ?? ""}
        sysopDid={sysopDid}
        parentPost={parentHidden ? undefined : (parentReply ?? undefined)}
        isBannedAuthor={!!replyModeration.banRkey}
        isHidden={!!replyModeration.hideRkey}
        onReplyTo={() => onReplyTo(reply)}
        onParentClick={parentUri ? () => onParentClick(parentUri) : undefined}
        onDelete={() => onDelete(reply)}
        onBan={() => onBan(reply.did)}
        onUnban={() => onUnban(reply.did)}
        onHide={() => onHide(reply.uri)}
        onUnhide={() => onUnhide(reply.uri)}
      />
    );
  });
}
