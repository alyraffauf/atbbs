import { useLayoutEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { useLoginModal } from "../loginModal";
import { ATPROTO_APPS } from "@atbbs/core";
import LoginForm from "./LoginForm";
import AtprotoAppsCard from "./AtprotoAppsCard";

export default function LoginModal() {
  const { open, closeLogin } = useLoginModal();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [apps] = useState(() =>
    [...ATPROTO_APPS].sort(() => Math.random() - 0.5).slice(0, 3),
  );

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const opener = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    dialog.showModal();
    dialog.querySelector("input")?.focus();
    document.body.style.overflow = "hidden";

    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, [open]);

  if (!open) return null;

  return (
    <dialog
      ref={dialogRef}
      onCancel={(event) => {
        event.preventDefault();
        closeLogin();
      }}
      aria-label="Log in"
      onClick={closeLogin}
      className="fixed inset-0 m-0 h-full max-h-none w-full max-w-none open:flex items-start justify-center bg-black/80 px-4 pt-16 md:items-center md:pt-0"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-md bg-neutral-950 border border-neutral-800 rounded-lg p-6 shadow-xl"
      >
        <button
          type="button"
          onClick={closeLogin}
          aria-label="Close"
          className="absolute top-3 right-3 text-neutral-500 hover:text-neutral-300"
        >
          <X size={18} />
        </button>

        <h2 className="text-2xl text-neutral-200 mb-4">Log in</h2>
        <p className="text-sm text-neutral-400 mb-6 leading-relaxed">
          Use any{" "}
          <a
            href="https://atproto.com"
            className="hover:text-neutral-300 underline underline-offset-2"
          >
            AT Protocol
          </a>{" "}
          account.
        </p>

        <LoginForm />

        <div className="mt-6">
          <AtprotoAppsCard apps={apps} />
        </div>
      </div>
    </dialog>
  );
}
