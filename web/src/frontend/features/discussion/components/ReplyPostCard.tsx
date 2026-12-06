import type { RefCallback } from "react";
import { truncate } from "@atbbs/core/support";
import ModerationBadge from "./ModerationBadge";
import PostActions from "./PostActions";
import { replyElementId } from "../pagination";
import { buildPostActions, type PostActionControls } from "./postActionRules";
import PostContent from "./PostContent";
import PostMeta from "./PostMeta";
import type { Reply } from "@atbbs/core/discussion";

interface ReplyPostCardProps extends PostActionControls {
  reply: Reply;
  userDid: string;
  sysopDid: string;
  parentPost?: Reply;
  onReplyTo: () => void;
  onParentClick?: () => void;
  cardRef?: RefCallback<HTMLElement>;
}

export default function ReplyPostCard({
  reply,
  userDid,
  sysopDid,
  parentPost,
  onReplyTo,
  onParentClick,
  cardRef,
  ...controls
}: ReplyPostCardProps) {
  const { isBannedAuthor, isHidden } = controls;
  const isModerated = isBannedAuthor || isHidden;
  const actions = buildPostActions({
    ...controls,
    isAuthor: !!userDid && userDid === reply.did,
    isSysop: !!userDid && userDid === sysopDid,
  });
  if (userDid) actions.unshift({ kind: "reply", onSelect: onReplyTo });

  return (
    <div
      ref={cardRef}
      id={replyElementId(reply.uri)}
      className={`reply-card border rounded p-4 ${
        isModerated
          ? "border-neutral-800 bg-neutral-900/30 opacity-60"
          : "border-neutral-800/50"
      }`}
    >
      <div className="flex items-baseline justify-between mb-2">
        <PostMeta handle={reply.handle} createdAt={reply.createdAt} />
        <PostActions actions={actions} />
      </div>

      <ModerationBadge isHidden={isHidden} isBannedAuthor={isBannedAuthor} />

      {parentPost && onParentClick && (
        <button
          type="button"
          onClick={onParentClick}
          className="block w-full text-left border-l-2 border-neutral-700 pl-3 mb-3 py-1 text-sm text-neutral-400 hover:border-neutral-500 cursor-pointer"
        >
          <span className="text-neutral-400">{parentPost.handle}:</span>{" "}
          <span className="wrap-break-word">
            {truncate(parentPost.body, 200)}
          </span>
        </button>
      )}

      <PostContent body={reply.body} attachments={reply.attachments} />
    </div>
  );
}
