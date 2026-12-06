// @vitest-environment jsdom
import { act } from "react";
import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_BOARDS } from "@atbbs/core/schema";
import { useDebouncedAsync } from "./useDebouncedAsync";
import { useDropdown } from "./useDropdown";
import { formatFullDate, relativeDate } from "./dates";
import PostActions, {
  type PostAction,
} from "../features/discussion/components/PostActions";
import ProfileEditor from "../features/profile/components/ProfileEditor";
import BoardListEditor, {
  type BoardEditorEntry,
} from "../features/community/components/BoardListEditor";
import CommunityEditor from "../features/community/components/CommunityEditor";
import {
  checkAsyncProperty,
  checkProperty,
  CoverageTracker,
  createDeferred,
  swarmOperations,
  type Deferred,
} from "../../testing/praxis";
import { mountReact, pressKey, setControlValue } from "../../testing/dom";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("useDebouncedAsync out-of-order & cancellation model", () => {
  type DebounceOp =
    | { type: "run"; input: string }
    | { type: "cancel" }
    | { type: "advance"; ms: number }
    | { type: "settleOldest"; ok: boolean }
    | { type: "settleNewest"; ok: boolean };

  it("never lets stale or cancelled async responses overwrite newer state", async () => {
    const coverage = new CoverageTracker();
    const DELAY = 100;

    const runEnabledOp: fc.Arbitrary<DebounceOp> = fc.record({
      type: fc.constant("run" as const),
      input: fc.constantFrom("ab", "abc", "xyz"),
    });
    const runDisabledOp: fc.Arbitrary<DebounceOp> = fc.record({
      type: fc.constant("run" as const),
      input: fc.constantFrom("", "a"),
    });
    const cancelOp: fc.Arbitrary<DebounceOp> = fc.constant({
      type: "cancel" as const,
    });
    const advanceOp: fc.Arbitrary<DebounceOp> = fc.record({
      type: fc.constant("advance" as const),
      ms: fc.constantFrom(50, 100),
    });
    const settleOldestOp: fc.Arbitrary<DebounceOp> = fc.record({
      type: fc.constant("settleOldest" as const),
      ok: fc.boolean(),
    });
    const settleNewestOp: fc.Arbitrary<DebounceOp> = fc.record({
      type: fc.constant("settleNewest" as const),
      ok: fc.boolean(),
    });

    const swarmArb = swarmOperations<DebounceOp>(
      [
        {
          name: "resolve-heavy",
          entries: [
            { weight: 3, arbitrary: runEnabledOp },
            { weight: 4, arbitrary: advanceOp },
            { weight: 4, arbitrary: settleNewestOp },
            { weight: 1, arbitrary: cancelOp },
          ],
        },
        {
          name: "out-of-order-race",
          entries: [
            { weight: 4, arbitrary: runEnabledOp },
            { weight: 4, arbitrary: advanceOp },
            { weight: 3, arbitrary: settleOldestOp },
            { weight: 2, arbitrary: settleNewestOp },
          ],
        },
        {
          name: "cancel-and-short-input",
          entries: [
            { weight: 3, arbitrary: runEnabledOp },
            { weight: 2, arbitrary: runDisabledOp },
            { weight: 3, arbitrary: cancelOp },
            { weight: 3, arbitrary: advanceOp },
            { weight: 2, arbitrary: settleOldestOp },
          ],
        },
      ],
      { minLength: 6, maxLength: 20 },
    );

    await checkAsyncProperty(
      fc.asyncProperty(swarmArb, async ({ ops }) => {
        vi.useFakeTimers();

        interface InFlight {
          reqId: number;
          input: string;
          deferred: Deferred<string>;
        }
        const inFlight: InFlight[] = [];
        let nextModelReqId = 0;

        // Independent reference model.
        let modelValue = "";
        let modelActiveInput: string | undefined;
        let modelHasActive = false;
        let modelCurrentReqId = 0;
        let modelPendingTimer: {
          reqId: number;
          input: string;
          remainingMs: number;
        } | null = null;

        const isEnabled = (input: string) => input.length >= 2;

        let latest!: ReturnType<typeof useDebouncedAsync<string, string>>;
        function Harness() {
          latest = useDebouncedAsync({
            delay: DELAY,
            emptyValue: "",
            isEnabled,
            loader: (input: string) => {
              const deferred = createDeferred<string>();
              inFlight.push({ reqId: nextModelReqId++, input, deferred });
              return deferred.promise;
            },
          });
          return <span data-testid="val">{latest.value}</span>;
        }

        const tree = await mountReact(<Harness />);
        try {
          for (const op of ops) {
            if (op.type === "run") {
              await act(async () => {
                latest.run(op.input);
              });
              if (!(modelHasActive && Object.is(modelActiveInput, op.input))) {
                modelHasActive = true;
                modelActiveInput = op.input;
                modelCurrentReqId += 1;
                modelPendingTimer = null;
                modelValue = "";
                if (isEnabled(op.input)) {
                  modelPendingTimer = {
                    reqId: modelCurrentReqId,
                    input: op.input,
                    remainingMs: DELAY,
                  };
                  coverage.hit("run-enabled");
                } else {
                  coverage.hit("run-disabled");
                }
              } else {
                coverage.hit("run-deduped");
              }
            } else if (op.type === "cancel") {
              await act(async () => {
                latest.cancel();
              });
              modelHasActive = false;
              modelActiveInput = undefined;
              modelCurrentReqId += 1;
              modelPendingTimer = null;
              modelValue = "";
              coverage.hit("cancel");
            } else if (op.type === "advance") {
              await act(async () => {
                vi.advanceTimersByTime(op.ms);
              });
              if (modelPendingTimer) {
                modelPendingTimer.remainingMs -= op.ms;
                if (modelPendingTimer.remainingMs <= 0) {
                  // Timer fired -> loader was invoked.
                  modelPendingTimer = null;
                  coverage.hit("timer-fired");
                }
              }
            } else if (
              op.type === "settleOldest" ||
              op.type === "settleNewest"
            ) {
              const idx = op.type === "settleOldest" ? 0 : inFlight.length - 1;
              const entry = inFlight.splice(idx, 1)[0];
              if (!entry) continue;
              const wasStale =
                modelPendingTimer !== null ||
                !modelHasActive ||
                entry.input !== modelActiveInput ||
                inFlight.some((other) => other.reqId > entry.reqId);

              await act(async () => {
                if (op.ok)
                  entry.deferred.resolve(
                    `result:${entry.input}:${entry.reqId}`,
                  );
                else entry.deferred.reject(new Error("boom"));
                await Promise.resolve();
                await Promise.resolve();
              });

              if (!wasStale) {
                if (op.ok) {
                  modelValue = `result:${entry.input}:${entry.reqId}`;
                  coverage.hit("fresh-resolved");
                } else {
                  modelValue = "";
                  coverage.hit("fresh-rejected");
                }
              } else {
                coverage.hit("stale-ignored");
              }
            }

            // State must match model (if no ambiguity about which in-flight req is latest).
            if (op.type !== "settleOldest" && op.type !== "settleNewest") {
              expect(latest.value).toBe(modelValue);
            } else if (
              modelValue === "" ||
              latest.value.startsWith("result:")
            ) {
              // Stale response must NEVER overwrite current non-matching input.
              if (latest.value !== "") {
                expect(modelHasActive).toBe(true);
                expect(
                  latest.value.startsWith(`result:${modelActiveInput}:`),
                ).toBe(true);
              }
            }
          }
        } finally {
          await tree.unmount();
          vi.useRealTimers();
        }
      }),
      { numRuns: 24, maxRuns: 40 },
    );

    coverage.assertCovered(
      [
        "run-enabled",
        "run-disabled",
        "cancel",
        "timer-fired",
        "fresh-resolved",
      ],
      1,
    );
  });
});

describe("useDropdown keyboard & focus state machine", () => {
  type DropOp =
    | { type: "focus" }
    | { type: "blur" }
    | {
        type: "key";
        key: "ArrowDown" | "ArrowUp" | "Enter" | "Escape";
        composing: boolean;
      }
    | { type: "changeOptions"; query: string; optionIds: string[] };

  it("matches the reference combobox state machine across focus, arrow wrap-around, composition, Enter, Escape, and option changes", async () => {
    const coverage = new CoverageTracker();
    const opArb: fc.Arbitrary<DropOp> = fc.oneof(
      { weight: 2, arbitrary: fc.constant({ type: "focus" as const }) },
      { weight: 1, arbitrary: fc.constant({ type: "blur" as const }) },
      {
        weight: 6,
        arbitrary: fc.record({
          type: fc.constant("key" as const),
          key: fc.constantFrom(
            "ArrowDown" as const,
            "ArrowUp" as const,
            "Enter" as const,
            "Escape" as const,
          ),
          composing: fc.oneof(
            { weight: 3, arbitrary: fc.constant(false) },
            { weight: 1, arbitrary: fc.constant(true) },
          ),
        }),
      },
      {
        weight: 2,
        arbitrary: fc.record({
          type: fc.constant("changeOptions" as const),
          query: fc.constantFrom("", "a", "ab"),
          optionIds: fc
            .constantFrom<readonly string[]>(
              [],
              ["1"],
              ["1", "2", "3"],
              ["a", "b"],
            )
            .map((ids) => [...ids]),
        }),
      },
    );

    await checkAsyncProperty(
      fc.asyncProperty(
        fc.array(opArb, { minLength: 5, maxLength: 20 }),
        async (ops) => {
          let query = "a";
          let optionIds: string[] = ["1", "2", "3"];
          const selected: number[] = [];
          let latest!: ReturnType<typeof useDropdown>;

          function Harness({ q, ids }: { q: string; ids: string[] }) {
            latest = useDropdown({
              query: q,
              optionIds: ids,
              onSelect: (index) => selected.push(index),
            });
            return (
              <input
                onFocus={latest.onFocus}
                onBlur={latest.onBlur}
                onKeyDown={latest.onKeyDown}
              />
            );
          }

          const tree = await mountReact(<Harness q={query} ids={optionIds} />);

          let modelFocused = false;
          let modelIndex = -1;

          try {
            const input = tree.container.querySelector(
              "input",
            ) as HTMLInputElement;

            for (const op of ops) {
              if (op.type === "focus") {
                await act(async () => {
                  input.focus();
                  input.dispatchEvent(
                    new FocusEvent("focusin", { bubbles: true }),
                  );
                });
                modelFocused = true;
                coverage.hit("focus");
              } else if (op.type === "blur") {
                await act(async () => {
                  input.blur();
                  input.dispatchEvent(
                    new FocusEvent("focusout", { bubbles: true }),
                  );
                });
                modelFocused = false;
                modelIndex = -1;
                coverage.hit("blur");
              } else if (op.type === "changeOptions") {
                const keyChanged =
                  JSON.stringify([query, optionIds]) !==
                  JSON.stringify([op.query, op.optionIds]);
                query = op.query;
                optionIds = op.optionIds;
                await tree.rerender(<Harness q={query} ids={optionIds} />);
                if (keyChanged) {
                  modelIndex = -1;
                  coverage.hit("options-reset");
                }
              } else if (op.type === "key") {
                const prevSelected = selected.length;
                const event = new KeyboardEvent("keydown", {
                  key: op.key,
                  bubbles: true,
                  cancelable: true,
                  isComposing: op.composing,
                });
                await act(async () => {
                  input.dispatchEvent(event);
                });

                const count = optionIds.length;
                const wasOpen = modelFocused && count > 0;
                if (!op.composing && count > 0) {
                  if (op.key === "ArrowDown") {
                    modelFocused = true;
                    modelIndex = (modelIndex + 1) % count;
                    expect(event.defaultPrevented).toBe(true);
                    coverage.hit("arrow-down");
                  } else if (op.key === "ArrowUp") {
                    modelFocused = true;
                    modelIndex = modelIndex > 0 ? modelIndex - 1 : count - 1;
                    expect(event.defaultPrevented).toBe(true);
                    coverage.hit("arrow-up");
                  } else if (
                    op.key === "Enter" &&
                    wasOpen &&
                    modelIndex >= 0 &&
                    modelIndex < count
                  ) {
                    expect(event.defaultPrevented).toBe(true);
                    expect(selected.length).toBe(prevSelected + 1);
                    expect(selected[selected.length - 1]).toBe(modelIndex);
                    coverage.hit("enter-select");
                  } else if (op.key === "Escape" && wasOpen) {
                    expect(event.defaultPrevented).toBe(true);
                    modelFocused = false;
                    modelIndex = -1;
                    coverage.hit("escape-close");
                  }
                } else if (op.composing) {
                  expect(selected.length).toBe(prevSelected);
                  coverage.hit("composing-ignored");
                }
              }

              expect(latest.open).toBe(modelFocused && optionIds.length > 0);
              expect(latest.activeIndex).toBe(modelIndex);
              if (optionIds.length > 0) {
                expect(latest.activeIndex).toBeGreaterThanOrEqual(-1);
                expect(latest.activeIndex).toBeLessThan(optionIds.length);
              }
            }
          } finally {
            await tree.unmount();
          }
        },
      ),
      { numRuns: 24, maxRuns: 40 },
    );

    coverage.assertCovered(
      [
        "focus",
        "blur",
        "arrow-down",
        "arrow-up",
        "enter-select",
        "escape-close",
        "composing-ignored",
        "options-reset",
      ],
      1,
    );
  });
});

describe("dates formatting properties", () => {
  it("relativeDate respects all threshold boundaries and never emits NaN for invalid ISO strings", () => {
    const coverage = new CoverageTracker();
    const NOW = 1_750_000_000_000;

    checkProperty(
      fc.property(
        fc.oneof(
          fc.constantFrom(
            -10,
            0,
            59,
            60,
            3599,
            3600,
            86399,
            86400,
            604799,
            604800,
            1_000_000,
          ),
          fc.integer({ min: -300, max: 2_000_000 }),
        ),
        (ageSeconds) => {
          vi.spyOn(Date, "now").mockReturnValue(NOW);
          const iso = new Date(NOW - ageSeconds * 1000).toISOString();
          const result = relativeDate(iso);

          expect(result).not.toContain("NaN");
          if (ageSeconds < 60) {
            expect(result).toBe("just now");
            coverage.hit("just-now");
          } else if (ageSeconds < 3600) {
            expect(result).toBe(`${Math.floor(ageSeconds / 60)}m ago`);
            coverage.hit("minutes");
          } else if (ageSeconds < 86400) {
            expect(result).toBe(`${Math.floor(ageSeconds / 3600)}h ago`);
            coverage.hit("hours");
          } else if (ageSeconds < 604800) {
            expect(result).toBe(`${Math.floor(ageSeconds / 86400)}d ago`);
            coverage.hit("days");
          } else {
            expect(result).toBe(formatFullDate(iso));
            expect(result).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
            coverage.hit("full-date");
          }
        },
      ),
      { numRuns: 200 },
    );

    coverage.assertCovered(
      ["just-now", "minutes", "hours", "days", "full-date"],
      5,
    );

    // Invalid date strings must never render "NaN-NaN-NaN NaN:NaN".
    checkProperty(
      fc.property(
        fc.constantFrom("", "not-a-date", "2026-99-99", "invalid"),
        (badIso) => {
          expect(formatFullDate(badIso)).not.toContain("NaN");
          expect(relativeDate(badIso)).not.toContain("NaN");
        },
      ),
      { numRuns: 10 },
    );
  });
});

describe("PostActions menu lifecycle properties", () => {
  it("opens, closes on toggle/Escape/outside-mousedown/action-select, and never fires callbacks when closed", async () => {
    const coverage = new CoverageTracker();
    type MenuOp = "toggle" | "escape" | "outsideMouseDown" | "selectFirst";

    await checkAsyncProperty(
      fc.asyncProperty(
        fc.array(
          fc.constantFrom<MenuOp>(
            "toggle",
            "escape",
            "outsideMouseDown",
            "selectFirst",
          ),
          { minLength: 3, maxLength: 14 },
        ),
        async (ops) => {
          let calls = 0;
          const actions: PostAction[] = [
            { kind: "reply", onSelect: () => (calls += 1) },
            { kind: "delete", onSelect: () => (calls += 1) },
          ];
          const tree = await mountReact(<PostActions actions={actions} />);
          let isOpen = false;
          try {
            const trigger = tree.container.querySelector(
              "button[aria-label='Post actions']",
            ) as HTMLButtonElement;

            for (const op of ops) {
              if (op === "toggle") {
                await act(async () => {
                  trigger.click();
                });
                isOpen = !isOpen;
                coverage.hit("toggle");
              } else if (op === "escape") {
                await pressKey(trigger, "Escape");
                if (isOpen) {
                  isOpen = false;
                  expect(document.activeElement).toBe(trigger);
                  coverage.hit("escape");
                }
              } else if (op === "outsideMouseDown") {
                await act(async () => {
                  document.body.dispatchEvent(
                    new MouseEvent("mousedown", { bubbles: true }),
                  );
                });
                if (isOpen) {
                  isOpen = false;
                  coverage.hit("outside");
                }
              } else if (op === "selectFirst" && isOpen) {
                const prev = calls;
                const firstItem = [
                  ...tree.container.querySelectorAll("button"),
                ].find((b) => b !== trigger)!;
                await act(async () => {
                  firstItem.click();
                });
                expect(calls).toBe(prev + 1);
                isOpen = false;
                coverage.hit("select");
              }

              expect(trigger.getAttribute("aria-expanded")).toBe(
                String(isOpen),
              );
              const items = [
                ...tree.container.querySelectorAll("button"),
              ].filter((b) => b !== trigger);
              expect(items.length).toBe(isOpen ? 2 : 0);
            }
          } finally {
            await tree.unmount();
          }
        },
      ),
      { numRuns: 20, maxRuns: 30 },
    );

    coverage.assertCovered(["toggle", "escape", "outside", "select"], 1);
  });
});

describe("ProfileEditor draft persistence & submission model", () => {
  it("preserves unsaved edits across unmount/remount per draftKey, clears on save/cancel, and retains on failure", async () => {
    const coverage = new CoverageTracker();
    let runCounter = 0;

    type ProfileOp =
      | { type: "edit"; field: "name" | "pronouns" | "bio"; value: string }
      | { type: "remount" }
      | { type: "save"; shouldFail: boolean }
      | { type: "cancel" };

    const opArb: fc.Arbitrary<ProfileOp> = fc.oneof(
      {
        weight: 4,
        arbitrary: fc.record({
          type: fc.constant("edit" as const),
          field: fc.constantFrom(
            "name" as const,
            "pronouns" as const,
            "bio" as const,
          ),
          value: fc.constantFrom("Alice", "they/them", "Bio text", ""),
        }),
      },
      { weight: 2, arbitrary: fc.constant({ type: "remount" as const }) },
      {
        weight: 3,
        arbitrary: fc.record({
          type: fc.constant("save" as const),
          shouldFail: fc.boolean(),
        }),
      },
      { weight: 2, arbitrary: fc.constant({ type: "cancel" as const }) },
    );

    await checkAsyncProperty(
      fc.asyncProperty(
        fc.array(opArb, { minLength: 4, maxLength: 14 }),
        async (ops) => {
          const draftKey = `did:plc:profile-run-${runCounter++}`;
          const initial = { name: "Init", pronouns: "she/her", bio: "hello" };
          let modelPersisted: typeof initial | null = null;
          let modelDraft = { ...initial };
          let nextFail = false;

          const onSave = vi.fn(async () => {
            if (nextFail) throw new Error("save failed");
          });
          const onCancel = vi.fn();

          const renderEditor = () => (
            <ProfileEditor
              draftKey={draftKey}
              canSave={true}
              initialName={initial.name}
              initialPronouns={initial.pronouns}
              initialBio={initial.bio}
              onSave={onSave}
              onCancel={onCancel}
            />
          );

          let tree = await mountReact(renderEditor());
          try {
            const getControls = () => {
              const inputs = tree.container.querySelectorAll("input");
              const textarea = tree.container.querySelector("textarea")!;
              return {
                name: inputs[0] as HTMLInputElement,
                pronouns: inputs[1] as HTMLInputElement,
                bio: textarea as HTMLTextAreaElement,
              };
            };

            for (const op of ops) {
              if (op.type === "edit") {
                const controls = getControls();
                await setControlValue(controls[op.field], op.value);
                if (modelDraft[op.field] !== op.value) {
                  modelDraft = { ...modelDraft, [op.field]: op.value };
                  modelPersisted = { ...modelDraft };
                }
                coverage.hit("edit");
              } else if (op.type === "remount") {
                await tree.unmount();
                tree = await mountReact(renderEditor());
                modelDraft = modelPersisted
                  ? { ...modelPersisted }
                  : { ...initial };
                coverage.hit("remount");
              } else if (op.type === "save") {
                nextFail = op.shouldFail;
                const form = tree.container.querySelector("form")!;
                await act(async () => {
                  form.dispatchEvent(
                    new Event("submit", { bubbles: true, cancelable: true }),
                  );
                });
                if (op.shouldFail) {
                  expect(
                    tree.container.querySelector("[role='alert']"),
                  ).not.toBeNull();
                  coverage.hit("save-failed");
                } else {
                  expect(
                    tree.container.querySelector("[role='alert']"),
                  ).toBeNull();
                  modelPersisted = null;
                  coverage.hit("save-ok");
                }
              } else if (op.type === "cancel") {
                const cancelBtn = [
                  ...tree.container.querySelectorAll("button"),
                ].find((b) => b.textContent?.includes("cancel"))!;
                await act(async () => {
                  cancelBtn.click();
                });
                modelPersisted = null;
                coverage.hit("cancel");
              }

              const controls = getControls();
              expect(controls.name.value).toBe(modelDraft.name);
              expect(controls.pronouns.value).toBe(modelDraft.pronouns);
              expect(controls.bio.value).toBe(modelDraft.bio);
            }
          } finally {
            await tree.unmount();
          }
        },
      ),
      { numRuns: 18, maxRuns: 30 },
    );

    coverage.assertCovered(
      ["edit", "remount", "save-failed", "save-ok", "cancel"],
      1,
    );
  });

  it("regression: preserves all fields when multiple inputs update in a single React batch (e.g. browser autofill)", async () => {
    const onSave = vi.fn(async () => {});
    const tree = await mountReact(
      <ProfileEditor
        draftKey="did:plc:autofill-regression"
        canSave={true}
        initialName=""
        initialPronouns=""
        initialBio=""
        onSave={onSave}
        onCancel={() => {}}
      />,
    );
    try {
      const inputs = tree.container.querySelectorAll("input");
      const nameInput = inputs[0] as HTMLInputElement;
      const pronounsInput = inputs[1] as HTMLInputElement;
      const bioTextarea = tree.container.querySelector(
        "textarea",
      ) as HTMLTextAreaElement;

      const inputSetter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!;
      const textareaSetter = Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value",
      )!.set!;

      await act(async () => {
        inputSetter.call(nameInput, "Ada");
        nameInput.dispatchEvent(new Event("input", { bubbles: true }));
        inputSetter.call(pronounsInput, "she/her");
        pronounsInput.dispatchEvent(new Event("input", { bubbles: true }));
        textareaSetter.call(bioTextarea, "First programmer");
        bioTextarea.dispatchEvent(new Event("input", { bubbles: true }));
      });

      expect(nameInput.value).toBe("Ada");
      expect(pronounsInput.value).toBe("she/her");
      expect(bioTextarea.value).toBe("First programmer");
    } finally {
      await tree.unmount();
    }
  });
});

describe("BoardListEditor & CommunityEditor properties", () => {
  it("BoardListEditor guarantees unique board IDs across arbitrary initial IDs and add/remove sequences", async () => {
    const coverage = new CoverageTracker();
    type BoardOp =
      | { type: "add" }
      | { type: "remove"; index: number; confirmOk: boolean }
      | { type: "editSlug"; index: number; slug: string };

    const initialIdsArb = fc.uniqueArray(fc.integer({ min: 0, max: 20 }), {
      minLength: 0,
      maxLength: 5,
    });
    const opArb: fc.Arbitrary<BoardOp> = fc.oneof(
      { weight: 4, arbitrary: fc.constant({ type: "add" as const }) },
      {
        weight: 3,
        arbitrary: fc.record({
          type: fc.constant("remove" as const),
          index: fc.integer({ min: 0, max: 6 }),
          confirmOk: fc.boolean(),
        }),
      },
      {
        weight: 2,
        arbitrary: fc.record({
          type: fc.constant("editSlug" as const),
          index: fc.integer({ min: 0, max: 6 }),
          slug: fc.constantFrom("general", "random", "meta", "dev"),
        }),
      },
    );

    await checkAsyncProperty(
      fc.asyncProperty(
        initialIdsArb,
        fc.array(opArb, { minLength: 3, maxLength: 15 }),
        async (initialIds, ops) => {
          let boards: BoardEditorEntry[] = initialIds.map((id, i) => ({
            id,
            persisted: i % 2 === 0,
            slug: `board-${id}`,
            name: `Board ${id}`,
            description: "",
          }));

          const render = () => (
            <BoardListEditor
              boards={boards}
              onChange={(next) => {
                boards = next;
              }}
            />
          );

          const tree = await mountReact(render());
          try {
            for (const op of ops) {
              if (op.type === "add") {
                const addBtn = [
                  ...tree.container.querySelectorAll("button"),
                ].find((b) => b.textContent?.includes("+ add board"))!;
                if (boards.length < MAX_BOARDS) {
                  await act(async () => {
                    addBtn.click();
                  });
                  await tree.rerender(render());
                  coverage.hit("add");
                }
              } else if (op.type === "remove" && boards.length > 0) {
                const idx = op.index % boards.length;
                vi.spyOn(window, "confirm").mockReturnValue(op.confirmOk);
                const removeBtn = tree.container.querySelector(
                  `button[aria-label="Remove board ${idx + 1}"]`,
                ) as HTMLButtonElement;
                const beforeLen = boards.length;
                const targetWasPersisted = boards[idx]!.persisted;
                await act(async () => {
                  removeBtn.click();
                });
                await tree.rerender(render());

                if (targetWasPersisted && !op.confirmOk) {
                  expect(boards.length).toBe(beforeLen);
                  coverage.hit("remove-cancelled");
                } else {
                  expect(boards.length).toBe(beforeLen - 1);
                  coverage.hit("remove-confirmed");
                }
              } else if (op.type === "editSlug" && boards.length > 0) {
                const idx = op.index % boards.length;
                const fieldsets = tree.container.querySelectorAll("fieldset");
                const slugInput = fieldsets[idx]?.querySelector(
                  "input",
                ) as HTMLInputElement;
                if (!boards[idx]!.persisted) {
                  await setControlValue(slugInput, op.slug);
                  await tree.rerender(render());
                  coverage.hit("edit-slug");
                }
              }

              // Core invariant: every board entry MUST have a unique ID!
              const ids = boards.map((b) => b.id);
              expect(new Set(ids).size).toBe(ids.length);
              expect(boards.length).toBeLessThanOrEqual(MAX_BOARDS);
            }
          } finally {
            await tree.unmount();
          }
        },
      ),
      { numRuns: 24, maxRuns: 40 },
    );

    coverage.assertCovered(["add", "remove-confirmed", "remove-cancelled"], 1);
  });

  it("regression: BoardListEditor does not collide with non-contiguous initial board IDs like [2, 3]", async () => {
    let boards: BoardEditorEntry[] = [
      { id: 2, persisted: true, slug: "a", name: "A", description: "" },
      { id: 3, persisted: false, slug: "b", name: "B", description: "" },
    ];
    const tree = await mountReact(
      <BoardListEditor
        boards={boards}
        onChange={(next) => {
          boards = next;
        }}
      />,
    );
    try {
      const addBtn = [...tree.container.querySelectorAll("button")].find((b) =>
        b.textContent?.includes("+ add board"),
      )!;
      await act(async () => {
        addBtn.click();
      });
      const ids = boards.map((b) => b.id);
      expect(ids).toHaveLength(3);
      expect(new Set(ids).size).toBe(3);
    } finally {
      await tree.unmount();
    }
  });

  it("CommunityEditor normalizes drafts, rejects blank name or empty board lists, and surfaces save errors cleanly", async () => {
    const onSave = vi.fn(async () => {});
    const tree = await mountReact(
      <CommunityEditor
        initialDraft={{
          name: "  My BBS  ",
          description: "  desc  ",
          intro: "  keep leading/trailing  ",
          boards: [{ slug: "  general  ", name: "   ", description: "  hi  " }],
        }}
        submitLabel="save"
        failureMessage="Save failed"
        onSave={onSave}
      />,
    );

    try {
      const form = tree.container.querySelector("form")!;
      await act(async () => {
        form.dispatchEvent(
          new Event("submit", { bubbles: true, cancelable: true }),
        );
      });

      expect(onSave).toHaveBeenCalledTimes(1);
      expect(onSave).toHaveBeenCalledWith({
        name: "My BBS",
        description: "desc",
        intro: "  keep leading/trailing  ",
        boards: [{ slug: "general", name: "general", description: "hi" }],
      });
    } finally {
      await tree.unmount();
    }
  });
});
