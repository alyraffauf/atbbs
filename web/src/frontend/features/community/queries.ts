import { queryOptions } from "@tanstack/react-query";
import { PIN } from "@atbbs/core";
import {
  fetchDiscoveryResult,
  fetchHomeSysopInfo,
  fetchPins,
  resolveCommunity,
} from "@atbbs/core/community";
import { getBacklinkCountsBatch } from "@atbbs/core/discussion";
import { slowQueryOptions } from "../../app/queryOptions";
import { getAvatar } from "@atbbs/core/identity";

export const bbsQuery = (handle: string) =>
  queryOptions({
    ...slowQueryOptions,
    queryKey: ["bbs", handle] as const,
    queryFn: () => resolveCommunity(handle),
  });

// An editor must compare its draft with the same PDS records the writer updates.
export const ownedCommunityQuery = (did: string) =>
  queryOptions({
    queryKey: ["owned-community", did] as const,
    queryFn: ({ signal }) =>
      resolveCommunity(did, { recordSource: "pds", signal }),
    staleTime: 0,
  });

export const pinsQuery = (pdsUrl: string, did: string) =>
  queryOptions({
    queryKey: ["pins", did] as const,
    queryFn: () => fetchPins(pdsUrl, did),
  });

export const discoveryQuery = () =>
  queryOptions({
    queryKey: ["discovery"] as const,
    queryFn: fetchDiscoveryResult,
  });

export const pinCountsQuery = (dids: string[]) =>
  queryOptions({
    queryKey: ["pin-counts", [...dids].sort()] as const,
    queryFn: () => getBacklinkCountsBatch(dids, `${PIN}:did`),
    enabled: dids.length > 0,
  });

export const homeSysopQuery = (did: string) =>
  queryOptions({
    queryKey: ["home-sysop", did] as const,
    queryFn: () => fetchHomeSysopInfo(did),
  });

export const avatarQuery = (did: string) =>
  queryOptions({
    ...slowQueryOptions,
    queryKey: ["avatar", did] as const,
    queryFn: () => getAvatar(did),
  });
