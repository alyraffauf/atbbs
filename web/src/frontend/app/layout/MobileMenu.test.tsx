// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import MobileMenu from "./MobileMenu";

vi.mock("../../features/auth/loginModal", () => ({
  useLoginModal: () => ({ openLogin: vi.fn() }),
}));

it("closes on Escape and when focus moves past the menu", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);

  try {
    await act(() =>
      root.render(
        <>
          <MobileMenu user={null} onLogout={() => {}} />
          <button>Page action</button>
        </>,
      ),
    );
    const trigger = container.querySelector<HTMLButtonElement>(
      '[aria-label="Menu"]',
    )!;
    const panel = document.getElementById(
      trigger.getAttribute("aria-controls")!,
    )!;
    const item = panel.querySelector("button")!;
    const page = container.querySelector<HTMLButtonElement>(":scope > button")!;

    await act(() => trigger.click());
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    await act(() => {
      item.focus();
      item.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });
    expect(document.activeElement).toBe(trigger);
    expect(panel.hidden).toBe(true);

    await act(() => trigger.click());
    await act(() => item.focus());
    await act(() => page.focus());
    expect(panel.hidden).toBe(true);
    expect(document.activeElement).toBe(page);
  } finally {
    await act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
