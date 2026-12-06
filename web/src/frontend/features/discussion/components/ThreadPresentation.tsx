import {
  getPostModeration,
  type ModerationState,
} from "@atbbs/core/moderation";
import type { Reply, Thread } from "@atbbs/core/discussion";
import type { ReactNode, RefCallback } from "react";
import ReplyPagination from "./ReplyPagination";
import ThreadPostCard from "./ThreadPostCard";
import ThreadReplyList from "./ThreadReplyList";

interface ThreadPresentationProps {
  thread: Thread;
  replies: Reply[];
  hasReplyRefs: boolean;
  parentReplies: Record<string, Reply>;
  moderation: ModerationState;
  moderationIsStale: boolean;
  userDid?: string;
  sysopDid: string;
  page: number;
  totalPages: number;
  truncated: boolean;
  onPageChange: (page: number) => void;
  onReplyTo: (reply: Reply) => void;
  onParentClick: (uri: string) => void;
  replyRef: (uri: string) => RefCallback<HTMLElement> | undefined;
  onDeleteThread: () => void;
  onDeleteReply: (reply: Reply) => void;
  onBan: (did: string) => void;
  onUnban: (did: string) => void;
  onHide: (uri: string) => void;
  onUnhide: (uri: string) => void;
  children?: ReactNode;
}

export default function ThreadPresentation(props: ThreadPresentationProps) {
  const {
    thread,
    replies,
    hasReplyRefs,
    parentReplies,
    moderation,
    moderationIsStale,
    userDid,
    sysopDid,
    page,
    totalPages,
    truncated,
    onPageChange,
    onReplyTo,
    onParentClick,
    replyRef,
    onDeleteThread,
    onDeleteReply,
    onBan,
    onUnban,
    onHide,
    onUnhide,
    children,
  } = props;
  const threadModeration = getPostModeration(
    moderation,
    thread,
    userDid,
    sysopDid,
  );

  if (!threadModeration.isVisible) {
    return (
      <p className="text-neutral-400 py-16 text-center">
        This thread has been hidden by the sysop.
      </p>
    );
  }

  return (
    <>
      {moderationIsStale && (
        <p className="text-xs text-amber-500 mb-3">
          Moderation data could not be refreshed. Showing verified cached data.
        </p>
      )}
      <ThreadPostCard
        thread={thread}
        userDid={userDid}
        sysopDid={sysopDid}
        isBannedAuthor={!!threadModeration.banRkey}
        isHidden={!!threadModeration.hideRkey}
        onDelete={onDeleteThread}
        onBan={() => onBan(thread.did)}
        onUnban={() => onUnban(thread.did)}
        onHide={() => onHide(thread.uri)}
        onUnhide={() => onUnhide(thread.uri)}
      />

      {totalPages > 1 && (
        <ReplyPagination
          label="Reply pages above replies"
          current={page}
          total={totalPages}
          onGo={onPageChange}
        />
      )}
      {truncated && (
        <p className="text-xs text-neutral-500 mt-2">
          Some replies may not be shown.
        </p>
      )}
      <div className="space-y-2 mt-4">
        <ThreadReplyList
          replies={replies}
          hasReplyRefs={hasReplyRefs}
          parentReplies={parentReplies}
          moderation={moderation}
          userDid={userDid}
          sysopDid={sysopDid}
          onReplyTo={onReplyTo}
          onParentClick={onParentClick}
          replyRef={replyRef}
          onDelete={onDeleteReply}
          onBan={onBan}
          onUnban={onUnban}
          onHide={onHide}
          onUnhide={onUnhide}
        />
      </div>
      {totalPages > 1 && (
        <div className="mt-6">
          <ReplyPagination
            label="Reply pages below replies"
            current={page}
            total={totalPages}
            onGo={onPageChange}
          />
        </div>
      )}
      {children}
    </>
  );
}
