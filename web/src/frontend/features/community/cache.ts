import { queryClient } from "../../app/queryClient";

export async function invalidateCommunityReads({
  did,
  handle,
}: {
  did: string;
  handle: string;
}) {
  const communities = [...new Set([did, handle])].map((identifier) => ({
    queryKey: ["bbs", identifier],
  }));
  await Promise.all(
    communities.map((filter) => queryClient.cancelQueries(filter)),
  );
  await Promise.all([
    ...communities.map((filter) => queryClient.invalidateQueries(filter)),
    queryClient.invalidateQueries({ queryKey: ["home-sysop", did] }),
  ]);
}

export async function invalidateModerationReads(did: string) {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ["bbs-moderation", did] }),
    queryClient.invalidateQueries({ queryKey: ["sysop-moderation", did] }),
  ]);
}
