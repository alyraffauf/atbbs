import type { Community } from "@atbbs/core/community";
import {
  getPostModeration,
  type ModerationState,
} from "@atbbs/core/moderation";
import { useDiscussionReadContext } from "../useDiscussionReadContext";

export default function DiscussionBreadcrumb({
  bbs,
  post,
  initialModeration,
  fallback,
}: {
  bbs: Community;
  post: { title: string; uri: string; did: string };
  initialModeration: ModerationState;
  fallback: string;
}) {
  const { readContext } = useDiscussionReadContext(bbs, initialModeration);
  const visible =
    readContext &&
    getPostModeration(
      readContext.moderation,
      post,
      readContext.viewerDid,
      bbs.identity.did,
    ).isVisible;
  return visible ? post.title : fallback;
}
