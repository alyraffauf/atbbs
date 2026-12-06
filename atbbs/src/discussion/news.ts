/** Fetch the list of news posts a sysop has published to their site. */

import {
  getBacklinks,
  getRecord,
  isNotFound,
  makeAtUri,
  parseAtUri,
  resolveIdentity,
  type AuthenticatedRepo,
} from "@atbbs/atproto";
import { getRecordsBatch } from "../support/records";
import { POST, SITE } from "../config";
import type { Did } from "@atcute/lexicons/syntax";
import { isPostRecord } from "../schema/records";
import { prepareAttachmentViews, type AttachmentView } from "./attachments";
import type { PendingAttachment } from "./attachments";
import { createPost, type PostSubmission } from "./posts";
import {
  getPostModeration,
  type PublicReadOptions,
} from "../moderation/policy";

export interface CreateNewsInput {
  communityDid: string;
  title: string;
  body: string;
  attachments: PendingAttachment[];
  submission?: PostSubmission;
}

export function createNews(
  repo: AuthenticatedRepo,
  pdsUrl: string,
  input: CreateNewsInput,
) {
  return createPost(repo, pdsUrl, {
    scope: makeAtUri(input.communityDid as Did, SITE, "self"),
    title: input.title,
    body: input.body,
    attachments: input.attachments,
    submission: input.submission,
  });
}

export interface NewsPost {
  uri: string;
  rkey: string;
  title: string;
  body: string;
  createdAt: string;
  attachments?: AttachmentView[];
}

export async function fetchNews(
  bbsDid: string,
  options: PublicReadOptions = {},
): Promise<NewsPost[]> {
  const { moderation, viewerDid, ...requestOptions } = options;
  const identity = await resolveIdentity(bbsDid, requestOptions);
  const siteUri = makeAtUri(bbsDid as Did, SITE, "self");
  const backlinks = await getBacklinks(siteUri, `${POST}:scope`, {
    limit: 50,
    did: bbsDid,
    ...requestOptions,
  });

  const records = await getRecordsBatch(backlinks.records, requestOptions);

  const news = records.flatMap((record) => {
    const item = toNewsPost(record, bbsDid, identity.pds ?? "", {
      moderation,
      viewerDid,
    });
    return item ? [item] : [];
  });
  return news.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function fetchNewsPost(
  bbsDid: string,
  rkey: string,
  options: PublicReadOptions = {},
): Promise<NewsPost | null> {
  const { moderation, viewerDid, ...requestOptions } = options;
  const uri = makeAtUri(bbsDid as Did, POST, rkey);
  if (
    moderation &&
    !getPostModeration(moderation, { uri, did: bbsDid }, viewerDid, bbsDid)
      .isVisible
  ) {
    return null;
  }

  try {
    const record = await getRecord(bbsDid, POST, rkey, requestOptions);
    if (record.uri !== uri) return null;
    const identity = await resolveIdentity(bbsDid, requestOptions);
    return toNewsPost(record, bbsDid, identity.pds ?? "", options);
  } catch (error) {
    if (isNotFound(error)) return null;
    throw error;
  }
}

function toNewsPost(
  record: Awaited<ReturnType<typeof getRecord>>,
  bbsDid: string,
  pds: string,
  { moderation, viewerDid }: PublicReadOptions,
): NewsPost | null {
  if (
    !isPostRecord(record) ||
    !record.value.title ||
    record.value.root ||
    record.value.scope !== makeAtUri(bbsDid as Did, SITE, "self")
  )
    return null;

  const { did, rkey, collection } = parseAtUri(record.uri);
  if (did !== bbsDid || collection !== POST) return null;
  if (
    moderation &&
    !getPostModeration(moderation, { uri: record.uri, did }, viewerDid, bbsDid)
      .isVisible
  )
    return null;

  return {
    uri: record.uri,
    rkey,
    title: record.value.title,
    body: record.value.body,
    createdAt: record.value.createdAt,
    attachments: prepareAttachmentViews(record.value.attachments, bbsDid, pds),
  };
}
