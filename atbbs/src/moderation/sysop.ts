/** Load a sysop's bans + hides, hydrated with identities and post previews. */

import { resolveIdentitiesBatch } from "../identity/service";
import { getRecordsByUri } from "../support/records";
import { parseAtUri, type RequestOptions } from "@atbbs/atproto";
import { fetchBBSModeration } from "./state";
import { isPostRecord } from "../schema/records";

import { isValidPostUri } from "./validation";

export interface HiddenInfo {
  uri: string;
  handle: string;
  title: string;
  body: string;
}

export interface SysopModeration {
  banRkeys: Record<string, string[]>;
  bannedHandles: Record<string, string>;
  hideRkeys: Record<string, string[]>;
  hidden: HiddenInfo[];
}

async function hydrateHiddenPosts(
  uris: string[],
  options: RequestOptions,
): Promise<HiddenInfo[]> {
  if (uris.length === 0) return [];

  const postUris = uris.filter(isValidPostUri);
  const dids = [...new Set(postUris.map((uri) => parseAtUri(uri).did))];

  const [identities, records] = await Promise.all([
    resolveIdentitiesBatch(dids, options),
    getRecordsByUri(postUris, { failureMode: "best-effort", ...options }),
  ]);

  const recordsByUri = new Map(records.map((record) => [record.uri, record]));
  return uris.map((uri) => {
    if (!isValidPostUri(uri)) return { uri, handle: "", title: "", body: uri };
    const did = parseAtUri(uri).did;
    const handle = identities[did]?.handle ?? did;
    const record = recordsByUri.get(uri);
    if (record && isPostRecord(record)) {
      const value = record.value;
      return {
        uri,
        handle,
        title: value.title ?? "",
        body: (value.body ?? "").substring(0, 100),
      };
    }
    return { uri, handle, title: "", body: uri };
  });
}

export async function fetchSysopModeration(
  pdsUrl: string,
  did: string,
  options: RequestOptions = {},
): Promise<SysopModeration> {
  const { banRkeys, hideRkeys } = await fetchBBSModeration(
    pdsUrl,
    did,
    options,
  );

  const bannedDids = Object.keys(banRkeys);
  let bannedHandles: Record<string, string> = {};
  if (bannedDids.length) {
    try {
      const authors = await resolveIdentitiesBatch(bannedDids, options);
      for (const did of bannedDids)
        bannedHandles[did] = authors[did]?.handle ?? did;
    } catch {
      for (const did of bannedDids) bannedHandles[did] = did;
    }
  }

  const hidden = await hydrateHiddenPosts(Object.keys(hideRkeys), options);

  return { banRkeys, bannedHandles, hideRkeys, hidden };
}
