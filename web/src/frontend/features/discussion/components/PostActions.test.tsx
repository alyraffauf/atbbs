// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import PostActions from "./PostActions";

it("closes post actions on Escape and restores focus to the trigger", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);

  try {
    await act(() =>
      root.render(
        <PostActions actions={[{ kind: "hide", onSelect: vi.fn() }]} />,
      ),
    );
    const trigger = container.querySelector<HTMLButtonElement>(
      '[aria-label="Post actions"]',
    )!;
    trigger.focus();
    await act(() => trigger.click());
    expect(trigger.getAttribute("aria-expanded")).toBe("true");

    const action = container.querySelectorAll("button")[1];
    action.focus();
    await act(() => {
      action.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });

    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(trigger);
    expect(action.isConnected).toBe(false);
  } finally {
    await act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("closes post actions when clicking outside the menu", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.body.appendChild(document.createElement("div"));
  const outside = document.body.appendChild(document.createElement("button"));
  const root = createRoot(container);

  try {
    await act(() =>
      root.render(
        <PostActions actions={[{ kind: "hide", onSelect: vi.fn() }]} />,
      ),
    );
    const trigger = container.querySelector<HTMLButtonElement>(
      '[aria-label="Post actions"]',
    )!;
    await act(() => trigger.click());
    expect(trigger.getAttribute("aria-expanded")).toBe("true");

    await act(() => {
      outside.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(container.querySelectorAll("button")).toHaveLength(1);
  } finally {
    await act(() => root.unmount());
    container.remove();
    outside.remove();
    vi.unstubAllGlobals();
  }
});
