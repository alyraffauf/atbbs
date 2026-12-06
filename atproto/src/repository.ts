import { ClientResponseError, ok, type Client } from "@atcute/client";
import type {} from "@atcute/atproto";

import type { Cid } from "@atcute/lexicons/syntax";
import type { ATRecord } from "./records";
import { malformed } from "./transport";
export interface AuthenticatedRepo {
  client: Client;
  did: `did:${string}:${string}`;
}

type Did = `did:${string}:${string}`;
type Nsid = `${string}.${string}.${string}`;

export async function createRecord<V extends object>(
  repo: AuthenticatedRepo,
  collection: string,
  value: V,
  rkey?: string,
) {
  return ok(
    await repo.client.post("com.atproto.repo.createRecord", {
      input: {
        repo: repo.did as Did,
        collection: collection as Nsid,
        ...(rkey ? { rkey } : {}),
        record: { $type: collection, ...value },
      },
    }),
  );
}

export async function putRecord<V extends object>(
  repo: AuthenticatedRepo,
  collection: string,
  rkey: string,
  value: V,
) {
  return ok(
    await repo.client.post("com.atproto.repo.putRecord", {
      input: {
        repo: repo.did as Did,
        collection: collection as Nsid,
        rkey,
        record: { $type: collection, ...value },
      },
    }),
  );
}

export async function deleteRecord(
  repo: AuthenticatedRepo,
  collection: string,
  rkey: string,
) {
  return ok(
    await repo.client.post("com.atproto.repo.deleteRecord", {
      input: {
        repo: repo.did as Did,
        collection: collection as Nsid,
        rkey,
      },
    }),
  );
}

export async function uploadBlob(
  client: Client,
  bytes: Uint8Array,
  mediaType: string,
) {
  const result = ok(
    await client.post("com.atproto.repo.uploadBlob", {
      input: bytes,
      headers: {
        "content-type": mediaType || "application/octet-stream",
      },
    }),
  );
  return result.blob;
}

export type RepoWrite = {
  collection: Nsid;
  rkey: string;
} & ({ action: "create" | "update"; value: object } | { action: "delete" });

export class RepoConflictError extends Error {}

export async function getRepoCommit(repo: AuthenticatedRepo): Promise<Cid> {
  const result = ok(
    await repo.client.get("com.atproto.sync.getLatestCommit", {
      params: { did: repo.did },
    }),
  );
  return result.cid;
}

export async function readRepoRecord(
  repo: AuthenticatedRepo,
  collection: Nsid,
  rkey: string,
): Promise<ATRecord | undefined> {
  const response = await repo.client.get("com.atproto.repo.getRecord", {
    params: { repo: repo.did, collection, rkey },
  });
  if (!response.ok && response.data.error === "RecordNotFound") return;
  const { uri, cid, value } = ok(response);
  if (
    uri !== `at://${repo.did}/${collection}/${rkey}` ||
    typeof cid !== "string" ||
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    malformed("PDS record");
  }
  return { uri, cid, value: value as Record<string, unknown> };
}

export async function applyRepoWrites(
  repo: AuthenticatedRepo,
  writes: RepoWrite[],
  swapCommit?: Cid,
) {
  try {
    return ok(
      await repo.client.post("com.atproto.repo.applyWrites", {
        input: {
          repo: repo.did,
          swapCommit,
          writes: writes.map((write) => {
            const { collection, rkey } = write;
            if (write.action === "delete") {
              return {
                $type: "com.atproto.repo.applyWrites#delete",
                collection,
                rkey,
              };
            }
            return {
              $type: `com.atproto.repo.applyWrites#${write.action}`,
              collection,
              rkey,
              value: { $type: collection, ...write.value },
            };
          }),
        },
      }),
    );
  } catch (error) {
    if (error instanceof ClientResponseError && error.error === "InvalidSwap") {
      throw new RepoConflictError(
        "The repository changed during the operation.",
        { cause: error },
      );
    }
    throw error;
  }
}
