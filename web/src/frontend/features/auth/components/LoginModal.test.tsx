// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import LoginModal from "./LoginModal";

const modalState = vi.hoisted(() => ({
  open: false,
  closeLogin: vi.fn(),
}));

vi.mock("../loginModal", () => ({
  useLoginModal: () => modalState,
}));
vi.mock("../auth", () => ({
  useAuth: () => ({ login: vi.fn() }),
}));

it("opens the dialog, locks scroll, focuses the input, and restores state on close", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  });
  const close = vi.fn(function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  });
  const origShowModal = HTMLDialogElement.prototype.showModal;
  const origClose = HTMLDialogElement.prototype.close;
  HTMLDialogElement.prototype.showModal = showModal;
  HTMLDialogElement.prototype.close = close;

  const opener = document.body.appendChild(document.createElement("button"));
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  document.body.style.overflow = "auto";
  opener.focus();

  try {
    modalState.open = false;
    await act(() => root.render(<LoginModal />));
    expect(container.querySelector("dialog")).toBeNull();
    expect(showModal).not.toHaveBeenCalled();

    modalState.open = true;
    await act(() => root.render(<LoginModal />));
    expect(showModal).toHaveBeenCalledOnce();
    expect(document.body.style.overflow).toBe("hidden");
    expect(document.activeElement).toBe(container.querySelector("input"));

    modalState.open = false;
    await act(() => root.render(<LoginModal />));
    expect(close).toHaveBeenCalledOnce();
    expect(document.body.style.overflow).toBe("auto");
    expect(document.activeElement).toBe(opener);
  } finally {
    await act(() => root.unmount());
    HTMLDialogElement.prototype.showModal = origShowModal;
    HTMLDialogElement.prototype.close = origClose;
    document.body.style.overflow = "";
    container.remove();
    opener.remove();
    vi.unstubAllGlobals();
  }
});
