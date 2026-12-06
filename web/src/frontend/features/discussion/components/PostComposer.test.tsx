// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import PostComposer, { type SubmittedPostDraft } from "./PostComposer";

it("locks a pending draft, retains a rejected draft, and rotates successful or edited submissions", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  let rejectSave!: (error: Error) => void;
  const pending = new Promise<void>((_, reject) => {
    rejectSave = reject;
  });
  const save = vi
    .fn<(draft: SubmittedPostDraft) => Promise<void>>()
    .mockReturnValueOnce(pending)
    .mockRejectedValueOnce(new Error("retry again"))
    .mockResolvedValue(undefined);
  const file = new File(["content"], "notes.txt");
  await act(() =>
    root.render(
      <PostComposer
        initialDraft={{ body: "first", files: [file] }}
        onSave={save}
      />,
    ),
  );
  const form = container.querySelector("form")!;
  const textarea = container.querySelector("textarea")!;
  const embed = container.querySelector<HTMLButtonElement>(
    'button[aria-label="Embed notes.txt"]',
  )!;
  const submit = () =>
    act(() => {
      form.requestSubmit();
    });
  try {
    await submit();
    expect(textarea.readOnly).toBe(true);
    expect(embed.disabled).toBe(true);
    await act(() => rejectSave(new Error("lost response")));
    expect(textarea.value).toBe("first");
    expect(textarea.readOnly).toBe(false);
    await submit();
    const first = save.mock.calls[0][0].submission;
    expect(save.mock.calls[1][0].submission).toEqual(first);
    await act(() => embed.click());
    await submit();
    expect(save.mock.calls[2][0].submission.rkey).not.toBe(first.rkey);
    expect(textarea.value).toBe("");
  } finally {
    await act(() => root.unmount());
    container.remove();
  }
});
