import { useId, useState, type SyntheticEvent } from "react";
import { ArrowRight, Dices } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import HandleInput from "../../identity/components/HandleInput";
import IdentityRow from "../../identity/components/IdentityRow";
import { Button } from "../../../ui/Form";
import { useDropdown } from "../../../ui/useDropdown";
import { useResolvedCommunity } from "../useResolvedCommunity";
import type { DiscoveredBBS } from "@atbbs/core/community";
import type { Suggestion } from "../data/suggestions";
import { bbsUrl } from "../../../app/router/urls";

interface CommunityPickerProps {
  discovered?: DiscoveredBBS[];
  suggestions?: Suggestion[];
}

function buildVisibleSuggestions(
  staticSuggestions: Suggestion[],
  filterQuery: string,
  resolved: Suggestion | null,
): Suggestion[] {
  const filtered = staticSuggestions.filter(
    (entry) =>
      !filterQuery ||
      entry.name.toLowerCase().includes(filterQuery) ||
      entry.handle.toLowerCase().includes(filterQuery),
  );

  if (!resolved) return filtered;

  const alreadyIncluded = filtered.some(
    (entry) => entry.handle === resolved.handle,
  );
  return alreadyIncluded ? filtered : [resolved, ...filtered];
}

export default function CommunityPicker({
  discovered,
  suggestions,
}: CommunityPickerProps) {
  const listboxId = useId();
  const navigate = useNavigate();
  const [inputValue, setInputValue] = useState("");
  const { resolved, search: searchCommunity } = useResolvedCommunity();

  const filterQuery = inputValue.trim().toLowerCase();
  const visibleSuggestions = buildVisibleSuggestions(
    suggestions ?? [],
    filterQuery,
    resolved,
  );

  const dropdown = useDropdown({
    query: inputValue,
    optionIds: visibleSuggestions.map((entry) => entry.to),
    onSelect: (index) => navigate(visibleSuggestions[index].to),
  });

  function onSubmit(event: SyntheticEvent) {
    event.preventDefault();
    const trimmed = inputValue.trim();
    if (trimmed) navigate(bbsUrl(trimmed));
  }

  function onRandom() {
    if (discovered?.length) {
      const pick = discovered[Math.floor(Math.random() * discovered.length)];
      navigate(bbsUrl(pick.handle));
    } else if (suggestions?.length) {
      const pick = suggestions[Math.floor(Math.random() * suggestions.length)];
      navigate(pick.to);
    }
  }

  return (
    <div>
      <form onSubmit={onSubmit} className="flex gap-2">
        <HandleInput
          name="handle"
          value={inputValue}
          onChange={(value) => {
            setInputValue(value);
            searchCommunity(value);
            dropdown.onFocus();
          }}
          onFocus={dropdown.onFocus}
          onBlur={dropdown.onBlur}
          onKeyDown={dropdown.onKeyDown}
          role="combobox"
          aria-controls={dropdown.open ? listboxId : undefined}
          required
          className="flex-1"
          aria-autocomplete="list"
          aria-expanded={dropdown.open}
          aria-activedescendant={
            dropdown.activeIndex >= 0
              ? `${listboxId}-option-${dropdown.activeIndex}`
              : undefined
          }
          aria-label="Find a community by handle"
        />
        <Button type="submit" aria-label="Open community">
          <ArrowRight size={16} />
        </Button>
        <Button
          type="button"
          onClick={onRandom}
          aria-label="Open a random community"
        >
          <Dices size={16} />
        </Button>
      </form>
      {dropdown.open && (
        <div className="relative">
          <div
            role="listbox"
            id={listboxId}
            aria-label="Community suggestions"
            onMouseDown={(event) => event.preventDefault()}
            className="absolute left-0 right-0 mt-1 bg-neutral-900 border border-neutral-800 rounded shadow-lg z-10"
          >
            {visibleSuggestions.map((entry, index) => (
              <Link
                key={entry.to}
                id={`${listboxId}-option-${index}`}
                to={entry.to}
                role="option"
                tabIndex={-1}
                aria-selected={index === dropdown.activeIndex}
                className={`block px-3 py-2 first:rounded-t last:rounded-b ${
                  index === dropdown.activeIndex
                    ? "bg-neutral-800"
                    : "hover:bg-neutral-800"
                }`}
              >
                <IdentityRow
                  avatar={entry.avatar}
                  primary={entry.name}
                  secondary={
                    entry.name !== entry.handle ? entry.handle : undefined
                  }
                />
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
