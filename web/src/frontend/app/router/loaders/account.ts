import { redirect, type LoaderFunctionArgs } from "react-router-dom";
import { NoBBSError } from "@atbbs/core/community";
import { ownedCommunityQuery } from "../../../features/community/queries";
import { queryClient } from "../../../app/queryClient";
import { requireAuth } from "../../../features/auth/loaders";
import { bbsUrl } from "../urls";

type AccountLoaderArgs = LoaderFunctionArgs & { getHash?: () => string };

export async function requireNoBBSLoader({
  request,
  getHash,
}: AccountLoaderArgs) {
  const user = await requireAuth(request, getHash);
  try {
    await queryClient.fetchQuery(ownedCommunityQuery(user.did));
    throw redirect(bbsUrl(user.handle));
  } catch (error) {
    if (error instanceof NoBBSError) return { user };
    throw error;
  }
}

export async function requireSysopBBSLoader({
  request,
  getHash,
}: AccountLoaderArgs) {
  const user = await requireAuth(request, getHash);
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
