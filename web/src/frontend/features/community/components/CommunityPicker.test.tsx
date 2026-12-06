// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router-dom";
import { expect, it, vi } from "vitest";
import CommunityPicker from "./CommunityPicker";
import { bbsUrl } from "../../../app/router/urls";

const { resolveCommunityPreview } = vi.hoisted(() => ({
  resolveCommunityPreview: vi.fn(),
}));
vi.mock("@atbbs/core/community", () => ({ resolveCommunityPreview }));

function CurrentPath() {
  return <output>{useLocation().pathname}</output>;
}

it("clears a stale result and highlight while leaving Enter available for form submission", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  resolveCommunityPreview
    .mockResolvedValueOnce({ handle: "alpha.test", name: "Alpha" })
    .mockReturnValueOnce(new Promise(() => {}));
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);

  try {
    await act(() =>
      root.render(
        <MemoryRouter>
          <CommunityPicker />
          <CurrentPath />
        </MemoryRouter>,
      ),
    );
    const input = container.querySelector("input")!;
    const type = (value: string) =>
      act(() => {
        Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        )!.set!.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    const press = (target: HTMLElement, key: string) => {
      const event = new KeyboardEvent("keydown", {
        key,
        bubbles: true,
        cancelable: true,
      });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    };

    await act(() => input.focus());
    await type("alpha.test");
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(container.querySelector('[role="option"]')?.textContent).toContain(
      "Alpha",
    );
    await act(() => {
      press(input, "ArrowDown");
    });
    expect(input.getAttribute("aria-activedescendant")).toBeTruthy();

    const submit = container.querySelector<HTMLButtonElement>(
      'button[type="submit"]',
    )!;
    await act(() => {
      expect(press(submit, "Enter")).toBe(false);
    });

    await type("beta.test");
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(container.querySelector('[role="option"]')).toBeNull();
    expect(input.getAttribute("aria-activedescendant")).toBeNull();
    await act(() => {
      expect(press(input, "Enter")).toBe(false);
      submit.form!.requestSubmit(submit);
    });
    expect(container.querySelector("output")?.textContent).toBe(
      bbsUrl("beta.test"),
    );
  } finally {
    await act(() => root.unmount());
    container.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
