import { useSyncExternalStore, type InputHTMLAttributes } from "react";
import { HANDLE_PLACEHOLDERS as PLACEHOLDERS } from "@atbbs/core";
import { inputStyles } from "../../../ui/Form";

const PLACEHOLDER_INTERVAL_MS = 6000;
const placeholderListeners = new Set<() => void>();
let currentPlaceholderIndex = 0;
let placeholderTimer: ReturnType<typeof setInterval> | null = null;

function subscribePlaceholderTick(listener: () => void) {
  placeholderListeners.add(listener);
  if (placeholderTimer === null) {
    placeholderTimer = setInterval(() => {
      currentPlaceholderIndex =
        (currentPlaceholderIndex + 1) % PLACEHOLDERS.length;
      placeholderListeners.forEach((fn) => fn());
    }, PLACEHOLDER_INTERVAL_MS);
  }
  return () => {
    placeholderListeners.delete(listener);
    if (placeholderListeners.size === 0 && placeholderTimer !== null) {
      clearInterval(placeholderTimer);
      placeholderTimer = null;
    }
  };
}

function subscribeNoop() {
  return () => {};
}

function getPlaceholderIndex() {
  return currentPlaceholderIndex;
}

function getInitialPlaceholderIndex() {
  return 0;
}

interface HandleInputProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "onChange" | "value"
> {
  value: string;
  onChange: (value: string) => void;
}

export default function HandleInput({
  value,
  onChange,
  className = "",
  ...rest
}: HandleInputProps) {
  // Don't cycle placeholders while the user has something typed.
  const placeholderIndex = useSyncExternalStore(
    value ? subscribeNoop : subscribePlaceholderTick,
    getPlaceholderIndex,
    getInitialPlaceholderIndex,
  );

  return (
    <input
      type="text"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={PLACEHOLDERS[placeholderIndex]}
      spellCheck={false}
      autoCapitalize="none"
      autoCorrect="off"
      autoComplete="off"
      className={`${inputStyles} ${className}`}
      {...rest}
    />
  );
}
