import { useState, useSyncExternalStore } from "react";

interface UseDebouncedAsyncOptions<Input, Result> {
  delay: number;
  loader: (input: Input) => Promise<Result>;
  emptyValue: Result;
  isEnabled?: (input: Input) => boolean;
}

interface DebouncedAsyncController<Input, Result> {
  value: Result;
  run: (input: Input) => void;
  cancel: () => void;
}

function createDebouncedAsyncStore<Input, Result>({
  delay,
  loader,
  emptyValue,
  isEnabled,
}: UseDebouncedAsyncOptions<Input, Result>) {
  const listeners = new Set<() => void>();
  let value = emptyValue;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let requestId = 0;
  let hasActiveInput = false;
  let activeInput: Input | undefined;

  function notify() {
    listeners.forEach((listener) => listener());
  }

  function clearPending() {
    requestId += 1;
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function setValue(next: Result) {
    if (Object.is(value, next)) return;
    value = next;
    notify();
  }

  function cancel() {
    hasActiveInput = false;
    activeInput = undefined;
    clearPending();
    setValue(emptyValue);
  }

  function run(input: Input) {
    if (hasActiveInput && Object.is(activeInput, input)) return;
    hasActiveInput = true;
    activeInput = input;
    clearPending();
    setValue(emptyValue);
    if (isEnabled && !isEnabled(input)) return;

    const currentRequest = requestId;
    timer = setTimeout(async () => {
      timer = null;
      try {
        const loaded = await loader(input);
        if (currentRequest === requestId) setValue(loaded);
      } catch {
        if (currentRequest === requestId) setValue(emptyValue);
      }
    }, delay);
  }

  function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) {
        hasActiveInput = false;
        activeInput = undefined;
        clearPending();
      }
    };
  }

  function getSnapshot() {
    return value;
  }

  function getServerSnapshot() {
    return emptyValue;
  }

  return { subscribe, getSnapshot, getServerSnapshot, run, cancel };
}

export function useDebouncedAsync<Input, Result>(
  options: UseDebouncedAsyncOptions<Input, Result>,
): DebouncedAsyncController<Input, Result> {
  const [store] = useState(() => createDebouncedAsyncStore(options));
  const value = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getServerSnapshot,
  );
  return { value, run: store.run, cancel: store.cancel };
}
