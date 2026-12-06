/** Debounced handle typeahead using Bluesky's public API. */

import { searchHandles, type HandleMatch } from "@atbbs/core/identity";
import { useDebouncedAsync } from "../../ui/useDebouncedAsync";

const DEBOUNCE_MS = 300;
const EMPTY_MATCHES: HandleMatch[] = [];

function isSearchableHandle(input: string): boolean {
  return input.length >= 2;
}

export function useHandleSearch(): {
  suggestions: HandleMatch[];
  search: (query: string) => void;
  clear: () => void;
} {
  const {
    value: suggestions,
    run,
    cancel,
  } = useDebouncedAsync({
    delay: DEBOUNCE_MS,
    loader: searchHandles,
    emptyValue: EMPTY_MATCHES,
    isEnabled: isSearchableHandle,
  });

  return {
    suggestions,
    search: (query: string) => run(query.trim()),
    clear: cancel,
  };
}
