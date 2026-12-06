// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import LoginForm from "./LoginForm";

const { login } = vi.hoisted(() => ({ login: vi.fn() }));
vi.mock("../auth", () => ({ useAuth: () => ({ login }) }));
vi.mock("../../identity/useHandleSearch", () => ({
  useHandleSearch: () => {
    const [query, setQuery] = useState("");
    return {
      suggestions: query
        ? [{ handle: "alice.test", displayName: "Alice" }]
        : [],
      search: setQuery,
      clear: () => setQuery(""),
    };
  },
}));

it("uses the first Escape to dismiss suggestions and submits the typed handle", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const bubbledKey = vi.fn();
  document.addEventListener("keydown", bubbledKey);

  try {
    await act(() => root.render(<LoginForm />));
    const input =
      container.querySelector<HTMLInputElement>('[role="combobox"]')!;
    await act(() => {
      input.focus();
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!.call(input, "al");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const listbox = container.querySelector('[role="listbox"]')!;
    expect(input.getAttribute("aria-controls")).toBe(listbox.id);
    const pressEscape = () => {
      const event = new KeyboardEvent("keydown", {
        key: "Escape",
        cancelable: true,
        bubbles: true,
      });
      input.dispatchEvent(event);
      return event.defaultPrevented;
    };
    await act(() => {
      expect(pressEscape()).toBe(true);
    });
    expect(bubbledKey).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(input);
    expect(container.querySelector('[role="listbox"]')).toBeNull();
    await act(() => {
      expect(pressEscape()).toBe(false);
    });
    expect(bubbledKey).toHaveBeenCalledOnce();

    const submit = container.querySelector<HTMLButtonElement>(
      'button[type="submit"][aria-label="Log in"]',
    )!;
    await act(() => submit.form!.requestSubmit(submit));
    expect(login).toHaveBeenCalledWith("al");
  } finally {
    await act(() => root.unmount());
    container.remove();
    document.removeEventListener("keydown", bubbledKey);
    vi.unstubAllGlobals();
  }
});
