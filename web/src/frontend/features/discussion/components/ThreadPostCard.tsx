import type { Thread } from "@atbbs/core/discussion";
import ModerationBadge from "./ModerationBadge";
import PostActions from "./PostActions";
import { buildPostActions, type PostActionControls } from "./postActionRules";
import PostContent from "./PostContent";
import PostMeta from "./PostMeta";

interface ThreadPostCardProps extends PostActionControls {
  thread: Thread;
  userDid?: string;
  sysopDid: string;
}

export default function ThreadPostCard({
  thread,
  userDid,
  sysopDid,
  ...controls
}: ThreadPostCardProps) {
  const { isBannedAuthor, isHidden } = controls;
  const isModerated = isBannedAuthor || isHidden;
  const actions = buildPostActions({
    ...controls,
    isAuthor: !!userDid && userDid === thread.did,
    isSysop: !!userDid && userDid === sysopDid,
  });

  return (
    <article
      className={`reply-card bg-neutral-900 border rounded p-4 mb-4 ${
        isModerated ? "border-neutral-800 opacity-60" : "border-neutral-800"
      }`}
    >
      <div className="flex items-baseline justify-between mb-3">
        <PostMeta handle={thread.authorHandle} createdAt={thread.createdAt} />
        <PostActions actions={actions} />
      </div>
      <ModerationBadge isHidden={isHidden} isBannedAuthor={isBannedAuthor} />
      <h1 className="text-lg text-neutral-200 font-bold mb-3">
        {thread.title}
      </h1>
      <PostContent
        body={thread.body}
        attachments={thread.attachments}
        attachmentListClassName="mt-3 space-y-1"
      />
    </article>
  );
}
