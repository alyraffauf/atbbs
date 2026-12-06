import { useEffect, useState } from "react";

interface UseDebouncedAsyncOptions<Input, Result> {
  input: Input;
  enabled: boolean;
  delay: number;
  loader: (input: Input) => Promise<Result>;
  emptyValue: Result;
}

export function useDebouncedAsync<Input, Result>({
  input,
  enabled,
  delay,
  loader,
  emptyValue,
}: UseDebouncedAsyncOptions<Input, Result>): Result {
  const [result, setResult] = useState<{ input: Input; value: Result } | null>(
    null,
  );

  useEffect(() => {
    setResult(null);
    if (!enabled) return;

    let cancelled = false;
    const timeout = setTimeout(async () => {
      try {
        const loaded = await loader(input);
        if (!cancelled) setResult({ input, value: loaded });
      } catch {
        if (!cancelled) setResult(null);
      }
    }, delay);

    return () => {
      cancelled = true;
      clearTimeout(timeout);
    };
  }, [delay, emptyValue, enabled, input, loader]);

  return enabled && result && Object.is(result.input, input)
    ? result.value
    : emptyValue;
}
