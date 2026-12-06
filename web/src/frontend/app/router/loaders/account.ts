import { redirect } from "react-router-dom";
import { NoBBSError } from "@atbbs/core/community";
import { ownedCommunityQuery } from "../../../features/community/queries";
import { queryClient } from "../../../app/queryClient";
import { requireAuth } from "../../../features/auth/loaders";
import { bbsUrl } from "../urls";

export async function requireNoBBSLoader() {
  const user = await requireAuth();
  try {
    await queryClient.fetchQuery(ownedCommunityQuery(user.did));
    throw redirect(bbsUrl(user.handle));
  } catch (error) {
    if (error instanceof NoBBSError) return null;
    throw error;
  }
}

export async function requireSysopBBSLoader() {
  const user = await requireAuth();
  let bbs;
  try {
    bbs = await queryClient.fetchQuery(ownedCommunityQuery(user.did));
  } catch (error) {
    if (error instanceof NoBBSError) throw redirect("/account/create");
    throw error;
  }
  return { user, bbs };
}

export type SysopBBSLoaderData = Awaited<
  ReturnType<typeof requireSysopBBSLoader>
>;
