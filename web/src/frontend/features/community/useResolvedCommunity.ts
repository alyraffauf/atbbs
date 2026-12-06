/** Debounced BBS resolution — resolves a handle to a BBS name if one exists. */

import { resolveCommunityPreview } from "@atbbs/core/community";
import { bbsUrl } from "../../app/router/urls";
import type { Suggestion } from "./data/suggestions";
import { useDebouncedAsync } from "../../ui/useDebouncedAsync";

const DEBOUNCE_MS = 300;

function isResolvableHandle(input: string): boolean {
  return !!input && input.includes(".");
}

export function useResolvedCommunity(): {
  resolved: Suggestion | null;
  search: (query: string) => void;
} {
  const { value: resolved, run } = useDebouncedAsync({
    delay: DEBOUNCE_MS,
    loader: resolveBBSPreview,
    emptyValue: null,
    isEnabled: isResolvableHandle,
  });

  return {
    resolved,
    search: (query: string) => run(query.trim()),
  };
}

async function resolveBBSPreview(handle: string): Promise<Suggestion> {
  const preview = await resolveCommunityPreview(handle);
  return {
    to: bbsUrl(preview.handle),
    ...preview,
  };
}
