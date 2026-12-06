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

export function invalidateAllCommunityCaches() {
  void queryClient.invalidateQueries({ queryKey: ["bbs"] });
  void queryClient.invalidateQueries({ queryKey: ["bbs-moderation"] });
  void queryClient.invalidateQueries({ queryKey: ["sysop-moderation"] });
  void queryClient.invalidateQueries({ queryKey: ["board-threads"] });
  void queryClient.invalidateQueries({ queryKey: ["thread-root"] });
  void queryClient.invalidateQueries({ queryKey: ["thread-page"] });
  void queryClient.invalidateQueries({ queryKey: ["thread-refs"] });
}
