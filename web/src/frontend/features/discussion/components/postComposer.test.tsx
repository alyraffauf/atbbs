// @vitest-environment jsdom
import { act } from "react";
import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_ATTACHMENTS } from "@atbbs/core/schema";
import { newPostSubmission } from "./postSubmission";
import PostComposer, { type SubmittedPostDraft } from "./PostComposer";
import {
  checkAsyncProperty,
  checkProperty,
  CoverageTracker,
  createDeferred,
} from "../../../../testing/praxis";
import { mountReact, setControlValue } from "../../../../testing/dom";

const TID_RE = /^[234567abcdefghijklmnopqrstuvwxyz]{13}$/;

afterEach(() => {
  vi.restoreAllMocks();
});

describe("postSubmission TID properties", () => {
  it("produces strictly monotonically increasing valid base32-sortable TIDs under arbitrary clock jumps (forward, identical, backward)", () => {
    const coverage = new CoverageTracker();
    const clockStepsArb = fc.array(
      fc.oneof(
        { weight: 2, arbitrary: fc.constant(0) },
        { weight: 3, arbitrary: fc.integer({ min: -60_000, max: -1 }) },
        { weight: 3, arbitrary: fc.integer({ min: 1, max: 60_000 }) },
      ),
      { minLength: 2, maxLength: 60 },
    );

    checkProperty(
      fc.property(clockStepsArb, (deltas) => {
        let now = 1_750_000_000_000;
        vi.spyOn(Date, "now").mockImplementation(() => now);

        let previousRkey: string | null = null;
        for (const delta of deltas) {
          if (delta < 0) coverage.hit("clock-backward");
          else if (delta === 0) coverage.hit("clock-same");
          else coverage.hit("clock-forward");

          now = Math.max(1_000_000_000_000, now + delta);
          const sub = newPostSubmission();

          expect(sub.rkey).toMatch(TID_RE);
          expect(sub.createdAt).toBe(new Date(now).toISOString());

          if (previousRkey !== null) {
            expect(sub.rkey > previousRkey).toBe(true);
          }
          previousRkey = sub.rkey;
        }
      }),
      { numRuns: 100 },
    );

    coverage.assertCovered(
      ["clock-backward", "clock-same", "clock-forward"],
      10,
    );
  });
});

function createFileList(files: File[]): FileList {
  const list: Record<number, File> & {
    length: number;
    item: (index: number) => File | null;
    [Symbol.iterator]: () => IterableIterator<File>;
  } = {
    length: files.length,
    item: (index: number) => files[index] ?? null,
    *[Symbol.iterator]() {
      for (const file of files) yield file;
    },
  };
  files.forEach((file, idx) => {
    list[idx] = file;
  });
  return list as unknown as FileList;
}

describe("PostComposer stateful fault-injection model", () => {
  type ComposerOp =
    | { type: "editBody"; text: string }
    | { type: "attach"; names: string[] }
    | { type: "removeFile"; index: number }
    | { type: "setReplyTo"; parent: string | null }
    | { type: "submit"; shouldFail: boolean };

  const fileNameArb = fc.constantFrom(
    "a.png",
    "b.pdf",
    "c.txt",
    "d.jpg",
    "e.md",
    "f.bin",
  );
  const opArb: fc.Arbitrary<ComposerOp> = fc.oneof(
    {
      weight: 3,
      arbitrary: fc.record({
        type: fc.constant("editBody" as const),
        text: fc.constantFrom(
          "hello world",
          "second draft",
          "  padded text  ",
          "updated body",
        ),
      }),
    },
    {
      weight: 2,
      arbitrary: fc.record({
        type: fc.constant("attach" as const),
        names: fc.array(fileNameArb, { minLength: 1, maxLength: 3 }),
      }),
    },
    {
      weight: 1,
      arbitrary: fc.record({
        type: fc.constant("removeFile" as const),
        index: fc.integer({ min: 0, max: 4 }),
      }),
    },
    {
      weight: 2,
      arbitrary: fc.record({
        type: fc.constant("setReplyTo" as const),
        parent: fc.constantFrom(
          null,
          "at://did:plc:alice/app.bbs.post/1",
          "at://did:plc:bob/app.bbs.post/2",
        ),
      }),
    },
    {
      weight: 4,
      arbitrary: fc.record({
        type: fc.constant("submit" as const),
        shouldFail: fc.boolean(),
      }),
    },
  );

  it("matches the independent model for draft preservation, rkey reuse on retry, rkey rotation on edit/parent/success, duplicate rejection, and attachment cap", async () => {
    const coverage = new CoverageTracker();

    await checkAsyncProperty(
      fc.asyncProperty(
        fc.array(opArb, { minLength: 4, maxLength: 18 }),
        async (ops) => {
          const saved: SubmittedPostDraft[] = [];
          let nextFailure = false;

          const onSave = vi.fn(async (draft: SubmittedPostDraft) => {
            saved.push(draft);
            if (nextFailure) throw new Error("network failure");
          });

          let replyingTo: { uri: string; handle: string } | null = null;
          const render = () => (
            <PostComposer
              onSave={onSave}
              replyingTo={replyingTo}
              onClearReplyTo={() => {
                replyingTo = null;
              }}
            />
          );

          const tree = await mountReact(render());

          // Independent reference model.
          let modelBody = "";
          let modelFiles: string[] = [];
          let modelPendingRkey: string | null = null;
          let modelPendingParent: string | undefined;
          let modelDuplicates: string[] = [];

          try {
            const getTextarea = () =>
              tree.container.querySelector(
                "textarea[name='body']",
              ) as HTMLTextAreaElement;
            const getFileInput = () =>
              tree.container.querySelector(
                "input[name='attachments']",
              ) as HTMLInputElement;
            const getForm = () =>
              tree.container.querySelector("form") as HTMLFormElement;

            for (const op of ops) {
              if (op.type === "editBody") {
                await setControlValue(getTextarea(), op.text);
                if (op.text !== modelBody) {
                  modelBody = op.text;
                  modelPendingRkey = null;
                }
                coverage.hit("editBody");
              } else if (op.type === "attach") {
                const incoming = op.names.map(
                  (name) => new File(["data"], name, { type: "text/plain" }),
                );
                const existing = new Set(modelFiles);
                const dups = new Set<string>();
                const nextFiles = [...modelFiles];
                for (const name of op.names) {
                  if (existing.has(name)) {
                    dups.add(name);
                  } else if (nextFiles.length < MAX_ATTACHMENTS) {
                    existing.add(name);
                    nextFiles.push(name);
                  }
                }

                const input = getFileInput();
                if (!input.disabled) {
                  Object.defineProperty(input, "files", {
                    configurable: true,
                    value: createFileList(incoming),
                  });
                  await act(async () => {
                    input.dispatchEvent(new Event("change", { bubbles: true }));
                  });
                  modelDuplicates = [...dups];
                  if (nextFiles.length !== modelFiles.length) {
                    modelFiles = nextFiles;
                    modelPendingRkey = null;
                  }
                  if (dups.size > 0) coverage.hit("duplicate-attach");
                  if (modelFiles.length >= MAX_ATTACHMENTS)
                    coverage.hit("hit-max-attachments");
                }
                coverage.hit("attach");
              } else if (op.type === "removeFile") {
                if (modelFiles.length === 0) continue;
                const idx = op.index % modelFiles.length;
                const removeButtons = tree.container.querySelectorAll(
                  "button[aria-label^='Remove ']",
                );
                if (removeButtons[idx]) {
                  await act(async () => {
                    (removeButtons[idx] as HTMLButtonElement).click();
                  });
                  modelFiles = modelFiles.filter((_, i) => i !== idx);
                  modelPendingRkey = null;
                  coverage.hit("removeFile");
                }
              } else if (op.type === "setReplyTo") {
                replyingTo = op.parent
                  ? { uri: op.parent, handle: "user.test" }
                  : null;
                await tree.rerender(render());
                coverage.hit("setReplyTo");
              } else if (op.type === "submit") {
                if (modelBody.trim().length === 0) continue;
                nextFailure = op.shouldFail;
                const prevSavedCount = saved.length;

                await act(async () => {
                  getForm().dispatchEvent(
                    new Event("submit", { bubbles: true, cancelable: true }),
                  );
                });

                expect(saved.length).toBe(prevSavedCount + 1);
                const submission = saved[saved.length - 1]!;
                expect(submission.body).toBe(modelBody.trim());
                expect(submission.files.map((f) => f.name)).toEqual(modelFiles);

                const currentParent = replyingTo?.uri;
                if (
                  modelPendingRkey !== null &&
                  modelPendingParent === currentParent
                ) {
                  // Retry of unchanged draft & parent MUST reuse the exact same rkey.
                  expect(submission.submission.rkey).toBe(modelPendingRkey);
                  coverage.hit("retry-reused-rkey");
                } else {
                  // New attempt or changed draft/parent MUST mint a fresh rkey.
                  if (modelPendingRkey !== null) {
                    expect(submission.submission.rkey).not.toBe(
                      modelPendingRkey,
                    );
                    coverage.hit("rotated-rkey-on-change");
                  }
                }

                if (op.shouldFail) {
                  modelPendingRkey = submission.submission.rkey;
                  modelPendingParent = currentParent;
                  coverage.hit("submit-failed");
                } else {
                  modelBody = "";
                  modelFiles = [];
                  modelDuplicates = [];
                  modelPendingRkey = null;
                  modelPendingParent = undefined;
                  coverage.hit("submit-succeeded");
                }
              }

              // Verify DOM matches model after every step.
              expect(getTextarea().value).toBe(modelBody);
              expect(modelFiles.length).toBeLessThanOrEqual(MAX_ATTACHMENTS);
              expect(getFileInput().disabled).toBe(
                modelFiles.length >= MAX_ATTACHMENTS,
              );

              const status = tree.container.querySelector("[role='status']");
              if (modelDuplicates.length > 0) {
                expect(status?.textContent).toContain(
                  modelDuplicates.join(", "),
                );
              } else {
                expect(status).toBeNull();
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
        "editBody",
        "attach",
        "duplicate-attach",
        "removeFile",
        "setReplyTo",
        "submit-failed",
        "submit-succeeded",
        "retry-reused-rkey",
      ],
      1,
    );
  });

  it("ignores concurrent duplicate submit events while an onSave promise is in flight", async () => {
    const deferred = createDeferred<void>();
    const onSave = vi.fn(() => deferred.promise);

    const tree = await mountReact(<PostComposer onSave={onSave} />);
    try {
      const textarea = tree.container.querySelector(
        "textarea[name='body']",
      ) as HTMLTextAreaElement;
      const form = tree.container.querySelector("form") as HTMLFormElement;
      await setControlValue(textarea, "single submit only");

      await act(async () => {
        form.dispatchEvent(
          new Event("submit", { bubbles: true, cancelable: true }),
        );
        form.dispatchEvent(
          new Event("submit", { bubbles: true, cancelable: true }),
        );
        form.dispatchEvent(
          new Event("submit", { bubbles: true, cancelable: true }),
        );
      });

      expect(onSave).toHaveBeenCalledTimes(1);
      expect(textarea.readOnly).toBe(true);

      await act(async () => {
        deferred.resolve(undefined);
        await deferred.promise;
      });
      expect(textarea.value).toBe("");
      expect(textarea.readOnly).toBe(false);
    } finally {
      await tree.unmount();
    }
  });
});
