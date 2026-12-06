import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { vi } from "vitest";

export interface MountedTree {
  container: HTMLDivElement;
  rerender: (next: ReactNode) => Promise<void>;
  unmount: () => Promise<void>;
}

export async function mountReact(element: ReactNode): Promise<MountedTree> {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);

  await act(async () => {
    root.render(element);
  });

  let unmounted = false;
  return {
    container,
    rerender: async (next: ReactNode) => {
      await act(async () => {
        root.render(next);
      });
    },
    unmount: async () => {
      if (unmounted) return;
      unmounted = true;
      await act(async () => {
        root.unmount();
      });
      container.remove();
    },
  };
}

export async function setControlValue(
  control: HTMLInputElement | HTMLTextAreaElement,
  value: string,
): Promise<void> {
  const proto =
    control instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")!.set!;
  await act(async () => {
    setter.call(control, value);
    control.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

export async function pressKey(
  target: HTMLElement,
  key: string,
  init: KeyboardEventInit = {},
): Promise<{ defaultPrevented: boolean }> {
  const event = new KeyboardEvent("keydown", {
    key,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  await act(async () => {
    target.dispatchEvent(event);
  });
  return { defaultPrevented: event.defaultPrevented };
}
