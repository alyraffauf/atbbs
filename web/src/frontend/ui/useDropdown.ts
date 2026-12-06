/** Input focus and keyboard navigation for combobox popups. */

import { useState } from "react";

export function useDropdown({
  query,
  optionIds,
  onSelect,
}: {
  query: string;
  optionIds: string[];
  onSelect: (index: number) => void;
}) {
  const [focused, setFocused] = useState(false);
  const optionsKey = JSON.stringify([query, optionIds]);
  const [selection, setSelection] = useState({ optionsKey, index: -1 });

  if (selection.optionsKey !== optionsKey) {
    setSelection({ optionsKey, index: -1 });
  }

  const activeIndex =
    selection.optionsKey === optionsKey ? selection.index : -1;
  const optionCount = optionIds.length;
  const open = focused && optionCount > 0;

  function close() {
    setFocused(false);
    setSelection({ optionsKey, index: -1 });
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || !optionCount) return;

    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setFocused(true);
      const index =
        event.key === "ArrowDown"
          ? (activeIndex + 1) % optionCount
          : activeIndex > 0
            ? activeIndex - 1
            : optionCount - 1;
      setSelection({ optionsKey, index });
    } else if (
      open &&
      event.key === "Enter" &&
      activeIndex >= 0 &&
      activeIndex < optionCount
    ) {
      event.preventDefault();
      onSelect(activeIndex);
    } else if (open && event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  }

  return {
    open,
    activeIndex,
    onFocus: () => setFocused(true),
    onBlur: close,
    onKeyDown,
    close,
  };
}
