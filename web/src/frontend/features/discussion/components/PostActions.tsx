import { useCallback, useRef, useState } from "react";
import { Reply, MoreHorizontal, Trash2, Ban, EyeOff, Eye } from "lucide-react";

export type PostAction =
  | { kind: "reply"; onSelect: () => void }
  | { kind: "delete"; onSelect: () => void }
  | { kind: "ban"; onSelect: () => void }
  | { kind: "unban"; onSelect: () => void }
  | { kind: "hide"; onSelect: () => void }
  | { kind: "unhide"; onSelect: () => void };

interface PostActionsProps {
  actions: PostAction[];
}

const actionDetails = {
  reply: { label: "reply", icon: Reply, destructive: false },
  delete: { label: "delete", icon: Trash2, destructive: true },
  ban: { label: "ban", icon: Ban, destructive: true },
  unban: { label: "unban", icon: Ban, destructive: false },
  hide: { label: "hide", icon: EyeOff, destructive: true },
  unhide: { label: "unhide", icon: Eye, destructive: false },
} as const;

export default function PostActions({ actions }: PostActionsProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const attachOutsideDismiss = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    function onClickOutside(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, []);

  if (!actions.length) return null;

  function select(action: () => void) {
    setOpen(false);
    action();
  }

  const menuItem =
    "flex items-center gap-1.5 w-full px-3 py-1.5 text-xs text-neutral-400 hover:bg-neutral-800";
  const dangerItem = menuItem + " hover:text-red-400";

  return (
    <div
      className="relative post-actions"
      ref={menuRef}
      onKeyDown={(event) => {
        if (!open || event.key !== "Escape") return;
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }}
      onBlur={(event) => {
        if (
          event.relatedTarget &&
          !event.currentTarget.contains(event.relatedTarget)
        )
          setOpen(false);
      }}
    >
      <button
        ref={triggerRef}
        aria-label="Post actions"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="text-neutral-400 hover:text-neutral-300 focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        <MoreHorizontal size={16} />
      </button>

      {open && (
        <div
          ref={attachOutsideDismiss}
          className="absolute right-0 mt-1 bg-neutral-900 border border-neutral-800 rounded shadow-lg z-10 py-1 min-w-28"
        >
          {actions.map((action, index) => {
            const details = actionDetails[action.kind];
            const Icon = details.icon;
            const followsReply = index === 1 && actions[0]?.kind === "reply";
            return (
              <div key={action.kind}>
                {followsReply && (
                  <div className="border-t border-neutral-800 my-1" />
                )}
                <button
                  onClick={() => select(action.onSelect)}
                  className={details.destructive ? dangerItem : menuItem}
                >
                  <Icon size={12} /> {details.label}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
