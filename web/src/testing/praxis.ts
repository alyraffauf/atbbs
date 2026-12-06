import fc from "fast-check";
import { expect } from "vitest";

export interface PraxisRunOptions {
  /** Default number of generated cases when PROPTEST_CASES is unset. */
  numRuns?: number;
  /** Cap case count for DOM/async suites even under deep fuzzing. */
  maxRuns?: number;
  /** Default seed for deterministic local/CI runs when PROPTEST_SEED is unset. */
  seed?: number;
}

function parseOptionalInt(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function readEnv(name: string): string | undefined {
  const proc = (
    globalThis as { process?: { env?: Record<string, string | undefined> } }
  ).process;
  return proc?.env?.[name];
}

/**
 * Resolves fast-check parameters from environment overrides:
 * - PROPTEST_CASES: override run count (e.g. `PROPTEST_CASES=500 npm test`)
 * - PROPTEST_SEED: replay a specific seed
 * - PROPTEST_PATH: replay a specific shrinking path
 */
export function praxisParams<Ts>(
  options: PraxisRunOptions = {},
): fc.Parameters<Ts> {
  const envRuns = parseOptionalInt(readEnv("PROPTEST_CASES"));
  const envSeed = parseOptionalInt(readEnv("PROPTEST_SEED"));
  const envPath = readEnv("PROPTEST_PATH")?.trim() || undefined;

  let numRuns = envRuns ?? options.numRuns ?? 120;
  if (options.maxRuns !== undefined && numRuns > options.maxRuns) {
    numRuns = options.maxRuns;
  }

  return {
    numRuns,
    seed: envSeed ?? options.seed,
    path: envPath,
    endOnFailure: false,
    verbose: readEnv("PROPTEST_VERBOSE")
      ? fc.VerbosityLevel.Verbose
      : undefined,
  };
}

export function checkProperty<Ts>(
  property: fc.IProperty<Ts>,
  options?: PraxisRunOptions,
): void {
  fc.assert(property, praxisParams<Ts>(options));
}

export async function checkAsyncProperty<Ts>(
  property: fc.IAsyncProperty<Ts>,
  options?: PraxisRunOptions,
): Promise<void> {
  await fc.assert(property, praxisParams<Ts>(options));
}

export interface SwarmProfile<Op> {
  name: string;
  entries: ReadonlyArray<{ weight: number; arbitrary: fc.Arbitrary<Op> }>;
}

/**
 * Swarm testing combinator: picks an operation-mix profile per test case so
 * histories cover growth-heavy, mutation-heavy, read-heavy, and failure-heavy
 * regimes instead of averaging out into mostly empty/no-op traces.
 */
export function swarmOperations<Op>(
  profiles: ReadonlyArray<SwarmProfile<Op>>,
  constraints: { minLength?: number; maxLength?: number } = {},
): fc.Arbitrary<{ profile: string; ops: Op[] }> {
  const { minLength = 1, maxLength = 40 } = constraints;
  return fc
    .constantFrom(...profiles)
    .chain((profile) =>
      fc
        .array(fc.oneof(...profile.entries), { minLength, maxLength })
        .map((ops) => ({ profile: profile.name, ops })),
    );
}

/**
 * Tracks behavioral coverage events across generated property runs so quiet
 * suites cannot silently pass on mostly empty or degenerate traces.
 */
export class CoverageTracker {
  private readonly counts = new Map<string, number>();

  hit(event: string): void {
    this.counts.set(event, (this.counts.get(event) ?? 0) + 1);
  }

  count(event: string): number {
    return this.counts.get(event) ?? 0;
  }

  assertCovered(requiredEvents: ReadonlyArray<string>, minCount = 1): void {
    const missing = requiredEvents.filter(
      (event) => this.count(event) < minCount,
    );
    expect(
      missing,
      `Generator failed behavioral coverage (minCount=${minCount}) for: ${missing.join(", ")}. Observed: ${JSON.stringify(Object.fromEntries(this.counts))}`,
    ).toEqual([]);
  }
}

export interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
  isSettled: () => boolean;
}

export function createDeferred<T>(): Deferred<T> {
  let settled = false;
  let resolveFn!: (value: T) => void;
  let rejectFn!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolve, reject) => {
    resolveFn = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    rejectFn = (reason) => {
      if (settled) return;
      settled = true;
      reject(reason);
    };
  });
  return {
    promise,
    resolve: resolveFn,
    reject: rejectFn,
    isSettled: () => settled,
  };
}
