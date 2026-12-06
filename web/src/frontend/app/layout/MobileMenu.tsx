import { Link } from "react-router-dom";
import { useId, useRef, useState } from "react";
import type { useAuth } from "../../features/auth/auth";
import { useLoginModal } from "../../features/auth/loginModal";
import { profileUrl } from "../../app/router/urls";

interface MobileMenuProps {
  user: ReturnType<typeof useAuth>["user"];
  onLogout: () => void;
}

// Fullscreen on phone, dropdown on tablet
const panelStyle = [
  "z-50 fixed inset-0 top-12.25 bg-neutral-950/95",
  "flex flex-col items-center pt-12 gap-6 text-lg",
  "sm:absolute sm:inset-auto sm:right-0 sm:top-full sm:mt-2",
  "sm:bg-neutral-900 sm:border sm:border-neutral-800 sm:rounded",
  "sm:py-2 sm:px-4 sm:gap-2 sm:text-sm sm:pt-0 sm:min-w-40",
].join(" ");

export default function MobileMenu({ user, onLogout }: MobileMenuProps) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const menuButton = useRef<HTMLButtonElement>(null);
  const { openLogin } = useLoginModal();

  function close() {
    setOpen(false);
  }

  return (
    <div
      className="md:hidden relative"
      onBlur={(event) => {
        if (
          event.relatedTarget &&
          !event.currentTarget.contains(event.relatedTarget)
        )
          close();
      }}
      onKeyDown={(event) => {
        if (!open || event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        menuButton.current?.focus();
        close();
      }}
    >
      <button
        type="button"
        ref={menuButton}
        onClick={(event) => {
          event.currentTarget.focus();
          setOpen(!open);
        }}
        className="text-neutral-400 hover:text-neutral-300 text-lg px-1"
        aria-label="Menu"
        aria-expanded={open}
        aria-controls={panelId}
      >
        {open ? "✕" : "☰"}
      </button>
      <div id={panelId} hidden={!open}>
        <div className={panelStyle}>
          {user ? (
            <>
              <Link
                to={profileUrl(user.handle)}
                onClick={close}
                className="max-w-[calc(100vw-2rem)] break-all text-neutral-300 hover:text-neutral-200"
              >
                {user.handle}
              </Link>
              <button
                type="button"
                onClick={() => {
                  close();
                  onLogout();
                }}
                className="text-neutral-400 hover:text-neutral-300"
              >
                log out
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => {
                close();
                menuButton.current?.focus();
                openLogin();
              }}
              className="max-w-[calc(100vw-2rem)] break-all text-neutral-300 hover:text-neutral-200"
            >
              log in
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
