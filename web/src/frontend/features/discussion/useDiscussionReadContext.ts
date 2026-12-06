import { useQuery } from "@tanstack/react-query";
import type { Community } from "@atbbs/core/community";
import { useAuth } from "../auth/auth";
import { bbsModerationQuery } from "../moderation/queries";
import type { ModerationState } from "@atbbs/core/moderation";
import type { DiscussionReadContext } from "./queries";

export function useDiscussionReadContext(
  bbs: Community,
  initialModeration?: ModerationState,
) {
  const { user } = useAuth();
  const policy = useQuery({
    ...bbsModerationQuery(bbs.identity.pds ?? "", bbs.identity.did),
    initialData: initialModeration,
    initialDataUpdatedAt: 0,
  });
  const viewerDid = user?.did;
  const moderation = policy.data ?? initialModeration;
  const readContext: DiscussionReadContext | undefined = moderation && {
    moderation,
    audience: viewerDid === bbs.identity.did ? "sysop" : "public",
    viewerDid,
  };
  return { readContext, policy };
}
