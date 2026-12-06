/** Fetch a random list of BBSes from the Lightrail API, with avatars. */

import { getAvatars, resolveIdentity } from "../identity/service";
import { SERVICES, SITE } from "../config";
import { isSiteRecord } from "../schema/records";
import {
  fetchJson,
  getRecordByUri,
  isNotFound,
  makeAtUri,
  malformed,
} from "@atbbs/atproto";
import { allSettledBounded, reportPartialFailures } from "../support/batch";
import type { Did } from "@atcute/lexicons/syntax";

export interface DiscoveredBBS {
  did: string;
  handle: string;
  name: string;
  description: string;
  avatar?: string;
}

interface LightrailRepo {
  did: string;
}

export async function fetchDiscovery(): Promise<DiscoveredBBS[]> {
  return (await fetchDiscoveryResult()).items;
}

export async function fetchDiscoveryResult() {
  const data = await fetchJson<{ repos: LightrailRepo[] }>(
    `${SERVICES.lightrail}/com.atproto.sync.listReposByCollection?collection=${SITE}&limit=50`,
  );
  if (
    !data ||
    !Array.isArray(data.repos) ||
    data.repos.some(
      (repo) =>
        !repo || typeof repo.did !== "string" || !repo.did.startsWith("did:"),
    )
  ) {
    malformed("Discovery service");
  }
  const dids = [...new Set(data.repos.map((repo) => repo.did))];
  const results = await allSettledBounded(
    dids,
    async (did): Promise<DiscoveredBBS> => {
      const siteRecord = await getRecordByUri(
        makeAtUri(did as Did, SITE, "self"),
      );
      if (!isSiteRecord(siteRecord)) malformed("Discovered site record");
      const identity = await resolveIdentity(did);
      return {
        did,
        handle: identity.handle,
        name: siteRecord.value.name || identity.handle,
        description: siteRecord.value.description,
      };
    },
  );
  reportPartialFailures("Discovery lookup", results);
  const isPartial = results.some(
    (result) => result.status === "rejected" && !isNotFound(result.reason),
  );
  const items = results.flatMap((result) =>
    result.status === "fulfilled" ? [result.value] : [],
  );

  if (isPartial && !items.length)
    throw new Error("Could not load community records.");
  const avatars = await getAvatars(items.map((item) => item.did));
  for (const item of items) {
    item.avatar = avatars[item.did];
  }

  return { items, isPartial };
}
