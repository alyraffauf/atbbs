import { ok } from "@atcute/client";
import type { XyzAtbbsPost } from "../lexicons";
import {
  createRecord,
  deleteRecord,
  parseAtUri,
  makeAtUri,
  type AuthenticatedRepo,
} from "@atbbs/atproto";
import { POST } from "../config";
import { nowIso } from "../support/time";
import {
  prepareAttachmentViews,
  uploadAttachments,
  type AttachmentView,
  type PendingAttachment,
} from "./attachments";

type PostValue = Omit<XyzAtbbsPost.Main, "$type">;

export interface PostSubmission {
  rkey: string;
  createdAt: string;
}

function canonicalRecord(value: unknown): string {
  return JSON.stringify(value, (_, field: unknown) => {
    if (!field || typeof field !== "object" || Array.isArray(field)) {
      return field;
    }
    return Object.fromEntries(
      Object.entries(field).sort(([left], [right]) =>
        left < right ? -1 : left > right ? 1 : 0,
      ),
    );
  });
}

async function writePost(
  repo: AuthenticatedRepo,
  value: PostValue,
  submission?: PostSubmission,
) {
  try {
    return await createRecord(repo, POST, value, submission?.rkey);
  } catch (error) {
    if (!submission) throw error;

    // A failed response can follow a committed write. Read from the author's PDS.
    const existing = await repo.client
      .get("com.atproto.repo.getRecord", {
        params: { repo: repo.did, collection: POST, rkey: submission.rkey },
      })
      .then((response) => ok(response))
      .catch(() => undefined);
    if (
      existing?.uri === makeAtUri(repo.did, POST, submission.rkey) &&
      canonicalRecord(existing.value) ===
        canonicalRecord({ $type: POST, ...value })
    ) {
      return existing;
    }
    throw error;
  }
}

export interface CreatedPost {
  uri: string;
  did: string;
  rkey: string;
  createdAt: string;
  attachments: AttachmentView[];
}

export async function createPost(
  repo: AuthenticatedRepo,
  pdsUrl: string,
  input: {
    scope: string;
    title?: string;
    body: string;
    root?: string;
    parent?: string;
    attachments: PendingAttachment[];
    submission?: PostSubmission;
  },
): Promise<CreatedPost> {
  const createdAt = input.submission?.createdAt ?? nowIso();
  const attachments = await uploadAttachments(repo, input.attachments);
  const value: PostValue = {
    scope: input.scope as PostValue["scope"],
    body: input.body,
    createdAt,
    ...(input.title ? { title: input.title } : {}),
    ...(input.root ? { root: input.root as PostValue["root"] } : {}),
    ...(input.parent ? { parent: input.parent as PostValue["parent"] } : {}),
    ...(attachments.length ? { attachments } : {}),
  };
  const record = await writePost(repo, value, input.submission);
  const { did, rkey } = parseAtUri(record.uri);
  return {
    uri: record.uri,
    did,
    rkey,
    createdAt,
    attachments: prepareAttachmentViews(attachments, did, pdsUrl),
  };
}

export async function deletePost(
  repo: AuthenticatedRepo,
  rkey: string,
): Promise<void> {
  await deleteRecord(repo, POST, rkey);
}
