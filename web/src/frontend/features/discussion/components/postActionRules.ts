import type { PostAction } from "./PostActions";

export interface PostActionControls {
  isBannedAuthor: boolean;
  isHidden: boolean;
  onDelete: () => void;
  onBan: () => void;
  onUnban: () => void;
  onHide: () => void;
  onUnhide: () => void;
}

export function buildPostActions({
  isAuthor,
  isSysop,
  isBannedAuthor,
  isHidden,
  onDelete,
  onBan,
  onUnban,
  onHide,
  onUnhide,
}: PostActionControls & { isAuthor: boolean; isSysop: boolean }): PostAction[] {
  const actions: PostAction[] = [];
  if (isAuthor) actions.push({ kind: "delete", onSelect: onDelete });
  if (!isSysop) return actions;

  if (isBannedAuthor) actions.push({ kind: "unban", onSelect: onUnban });
  else if (!isAuthor) actions.push({ kind: "ban", onSelect: onBan });

  actions.push(
    isHidden
      ? { kind: "unhide", onSelect: onUnhide }
      : { kind: "hide", onSelect: onHide },
  );
  return actions;
}
