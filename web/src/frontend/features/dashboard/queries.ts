import { queryOptions } from "@tanstack/react-query";
import { fetchActivityResult, fetchMyThreads } from "@atbbs/core/dashboard";

export const myThreadsQuery = (pdsUrl: string, did: string) =>
  queryOptions({
    queryKey: ["my-threads", did] as const,
    queryFn: () => fetchMyThreads(pdsUrl, did),
  });

export const activityQuery = (pdsUrl: string, did: string) =>
  queryOptions({
    queryKey: ["activity", did] as const,
    queryFn: () => fetchActivityResult(did, pdsUrl),
  });
