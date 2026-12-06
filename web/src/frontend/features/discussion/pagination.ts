import { REPLIES_PER_PAGE, type ReplyRef } from "@atbbs/core/discussion";

export function parsePageParam(value: string | null): number {
  if (!value || !/^\d+$/.test(value)) return 1;
  const page = Number(value);
  return Number.isSafeInteger(page) && page > 0 ? page : 1;
}

export function refToUri(ref: ReplyRef): string {
  return `at://${ref.did}/${ref.collection}/${ref.rkey}`;
}

export function pageForReply(
  refs: ReplyRef[],
  replyUri: string | null,
): number | null {
  if (!replyUri) return null;
  const index = refs.findIndex((ref) => refToUri(ref) === replyUri);
  return index >= 0 ? Math.floor(index / REPLIES_PER_PAGE) + 1 : null;
}

export function rkeyFromHash(hash: string): string | null {
  if (!hash.startsWith("#reply-")) return null;
  const rkey = hash.slice(7);
  return rkey.length > 0 ? rkey : null;
}

export function replyElementId(uri: string): string {
  return `reply-${encodeURIComponent(uri)}`;
}

export function clampPage(page: number, totalRefs: number): number {
  const safeTotal =
    Number.isFinite(totalRefs) && totalRefs > 0 ? Math.floor(totalRefs) : 0;
  const totalPages = Math.max(1, Math.ceil(safeTotal / REPLIES_PER_PAGE));
  if (!Number.isFinite(page)) {
    return page === Infinity ? totalPages : 1;
  }
  return Math.max(1, Math.min(Math.trunc(page), totalPages));
}
