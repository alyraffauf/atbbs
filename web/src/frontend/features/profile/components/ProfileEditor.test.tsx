// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import ProfileEditor from "./ProfileEditor";

it("keeps a failed draft when leaving and reopening the editor", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  let rejectSave!: (reason: Error) => void;
  const request = new Promise<void>((_, reject) => {
    rejectSave = reject;
  });
  const save = vi.fn(() => request);
  const editor = (draftKey: string) => (
    <ProfileEditor
      key={draftKey}
      draftKey={draftKey}
      canSave
      initialName="Original"
      initialPronouns=""
      initialBio=""
      onSave={save}
      onCancel={() => {}}
    />
  );

  try {
    await act(() => root.render(editor("alice")));
    const name = container.querySelector<HTMLLabelElement>("label")!
      .control as HTMLInputElement;
    await act(() => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!.call(name, "Draft");
      name.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const submit = container.querySelector<HTMLButtonElement>(
      'button[type="submit"]',
    )!;
    await act(() => submit.click());
    expect(save).toHaveBeenCalledWith("Draft", undefined, undefined);
    expect(submit.disabled).toBe(true);

    await act(() => rejectSave(new Error("offline")));
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    expect(submit.disabled).toBe(false);
    expect(name.value).toBe("Draft");

    await act(() => root.render(editor("bob")));
    expect(container.querySelector("input")!.value).toBe("Original");
    await act(() => root.render(editor("alice")));
    expect(container.querySelector("input")!.value).toBe("Draft");
  } finally {
    await act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
