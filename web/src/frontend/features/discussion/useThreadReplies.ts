import { useCallback, useDeferredValue, useRef } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { useSuspenseQuery } from "@tanstack/react-query";
import {
  threadPageQuery,
  threadRefsQuery,
  type DiscussionReadContext,
} from "./queries";
import {
  clampPage,
  parsePageParam,
  pageForReply,
  refToUri,
  rkeyFromHash,
} from "./pagination";
import { REPLIES_PER_PAGE } from "@atbbs/core/discussion";

export function useThreadReplies(
  threadUri: string,
  readContext: DiscussionReadContext,
) {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const scrolledLocation = useRef<string | null>(null);

  const { data: refsResult } = useSuspenseQuery(
    threadRefsQuery(threadUri, readContext.audience),
  );
  const refs = useDeferredValue(refsResult.items);
  const totalPages = Math.max(1, Math.ceil(refs.length / REPLIES_PER_PAGE));
  const replyParam = params.get("reply");
  const legacyRkey = rkeyFromHash(location.hash);
  const legacyRef = refs.find((ref) => ref.rkey === legacyRkey);
  const target = replyParam ?? (legacyRef ? refToUri(legacyRef) : null);
  const page = clampPage(
    pageForReply(refs, target) ?? parsePageParam(params.get("page")),
    refs.length,
  );

  const pageStart = (page - 1) * REPLIES_PER_PAGE;
  const pageRefs = refs.slice(pageStart, pageStart + REPLIES_PER_PAGE);
  const { data: pageData } = useSuspenseQuery(
    threadPageQuery(threadUri, page, pageRefs, readContext),
  );

  const scrollTargetRef = useCallback(
    (node: HTMLElement | null) => {
      if (!node || !target) return;
      const scrollKey = `${location.key}:${target}`;
      if (scrolledLocation.current === scrollKey) return;
      scrolledLocation.current = scrollKey;
      node.scrollIntoView({ behavior: "smooth" });
      if (!replyParam) return;
      const timer = setTimeout(() => {
        setParams((previous) => writePageParam(previous, page), {
          replace: true,
        });
      }, 0);
      return () => clearTimeout(timer);
    },
    [target, location.key, replyParam, page, setParams],
  );

  function replyRef(uri: string) {
    return uri === target ? scrollTargetRef : undefined;
  }

  function setPage(next: number) {
    setParams((previous) =>
      writePageParam(previous, clampPage(next, refs.length)),
    );
  }

  function scrollToReply(uri: string, currentRefs = refs) {
    const targetPage = pageForReply(currentRefs, uri);
    if (targetPage === null) return;
    setParams((previous) => {
      const next = writePageParam(previous, targetPage);
      next.set("reply", uri);
      return next;
    });
  }

  return {
    page,
    setPage,
    totalPages,
    hasReplyRefs: refs.length > 0,
    ...pageData,
    truncated: refsResult.truncated,
    scrollToReply,
    replyRef,
  };
}

function writePageParam(previous: URLSearchParams, page: number) {
  const next = new URLSearchParams(previous);
  if (page === 1) next.delete("page");
  else next.set("page", String(page));
  next.delete("reply");
  return next;
}
