import IdentityRow from "./IdentityRow";
import type { HandleMatch } from "@atbbs/core/identity";

interface HandleSuggestionsProps {
  suggestions: HandleMatch[];
  activeIndex: number;
  onSelect: (handle: string) => void;
  listboxId: string;
}

export default function HandleSuggestions({
  suggestions,
  activeIndex,
  onSelect,
  listboxId,
}: HandleSuggestionsProps) {
  return (
    <div className="relative">
      <div
        role="listbox"
        id={listboxId}
        aria-label="Handle suggestions"
        onMouseDown={(event) => event.preventDefault()}
        className="absolute left-0 right-0 mt-1 bg-neutral-900 border border-neutral-800 rounded shadow-lg z-10"
      >
        {suggestions.map((suggestion, index) => {
          const isActive = index === activeIndex;
          return (
            <button
              key={suggestion.handle}
              id={`${listboxId}-option-${index}`}
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={isActive}
              onClick={() => onSelect(suggestion.handle)}
              className={`w-full px-3 py-2 text-left first:rounded-t last:rounded-b ${
                isActive ? "bg-neutral-800" : "hover:bg-neutral-800"
              }`}
            >
              <IdentityRow
                avatar={suggestion.avatar}
                primary={suggestion.displayName}
                secondary={suggestion.handle}
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}
