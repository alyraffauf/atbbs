import { useState } from "react";
import { isValidPostUri } from "@atbbs/core/moderation";
import { useSuspenseQuery } from "@tanstack/react-query";
import { useLoaderData } from "react-router-dom";
import { sysopModerationQuery } from "../../../features/moderation/queries";
import HandleInput from "../../identity/components/HandleInput";
import { Button } from "../../../ui/Form";
import { usePageTitle } from "../../../app/browser/usePageTitle";
import { useModerationMutations } from "../useModerationMutations";
import type { SysopBBSLoaderData } from "../../../app/router/loaders/account";

interface ModerationListItemProps {
  label: string;
  href: string;
  title: string;
  actionLabel: string;
  onAction: () => void;
  pending: boolean;
}

function ModerationListItem({
  label,
  href,
  title,
  actionLabel,
  onAction,
  pending,
}: ModerationListItemProps) {
  return (
    <div
      title={title}
      className="flex items-center justify-between gap-3 px-3 py-2 -mx-3 rounded hover:bg-neutral-800"
    >
      <a
        href={href}
        target="_blank"
        rel="noreferrer"
        aria-label={`${label} (opens in new tab)`}
        className="truncate text-neutral-300 hover:text-neutral-200"
      >
        {label}
      </a>
      <button
        onClick={onAction}
        disabled={pending}
        className="text-xs text-neutral-400 hover:text-red-400 shrink-0"
      >
        {actionLabel}
      </button>
    </div>
  );
}

export default function ModerationPage() {
  const { user, bbs } = useLoaderData() as SysopBBSLoaderData;
  const [identifier, setIdentifier] = useState("");
  const [hideUri, setHideUri] = useState("");
  usePageTitle("Moderate community — atbbs");

  const { data: moderation } = useSuspenseQuery(
    sysopModerationQuery(user.pdsUrl, user.did),
  );
  const { banRkeys, bannedHandles, hideRkeys, hidden } = moderation;

  const { ban, unban, hide, unhide } = useModerationMutations();

  function onBan() {
    const id = identifier.trim();
    if (!id || ban.isPending) return;
    ban.mutate(id, { onSuccess: () => setIdentifier("") });
  }

  function onUnban(did: string) {
    if (!confirm("Unban this user?")) return;
    unban.mutate(banRkeys[did]);
  }

  function onHide() {
    if (hide.isPending) return;
    const uri = hideUri.trim();
    if (!isValidPostUri(uri)) {
      alert("Enter the AT-URI of an atbbs post.");
      return;
    }
    hide.mutate(uri, { onSuccess: () => setHideUri("") });
  }

  function onUnhide(uri: string) {
    if (!confirm("Unhide this post?")) return;
    unhide.mutate(hideRkeys[uri]);
  }

  return (
    <>
      <h1 className="text-lg text-neutral-200 mb-1">Moderate community</h1>
      <p className="text-neutral-400 mb-6">
        Manage banned users and hidden posts for {bbs.site.name}.
      </p>

      <div className="space-y-8">
        <div>
          <h2 className="text-neutral-400 mb-3">Banned users</h2>
          <div className="space-y-1 mb-3">
            {Object.keys(banRkeys).map((did) => (
              <ModerationListItem
                key={did}
                title={did}
                label={bannedHandles[did] ?? did}
                href={`https://pdsls.dev/at/${did}`}
                actionLabel="unban"
                pending={unban.isPending}
                onAction={() => onUnban(did)}
              />
            ))}
          </div>
          <div className="flex gap-2">
            <HandleInput
              name="ban-handle"
              aria-label="Handle or DID to ban"
              readOnly={ban.isPending}
              value={identifier}
              onChange={setIdentifier}
              className="flex-1"
            />
            <Button disabled={ban.isPending} onClick={onBan}>
              ban
            </Button>
          </div>
        </div>

        <div>
          <h2 className="text-neutral-400 mb-3">Hidden posts</h2>
          <div className="space-y-1 mb-3">
            {hidden.map((post) => (
              <ModerationListItem
                key={post.uri}
                title={post.uri}
                label={
                  post.handle
                    ? `${post.handle} — ${post.title || post.body}`
                    : post.uri
                }
                href={`https://pdsls.dev/${post.uri}`}
                actionLabel="unhide"
                pending={unhide.isPending}
                onAction={() => onUnhide(post.uri)}
              />
            ))}
          </div>
          <div className="flex gap-2">
            <input
              name="hide-uri"
              readOnly={hide.isPending}
              type="text"
              value={hideUri}
              onChange={(e) => setHideUri(e.target.value)}
              placeholder="at://did/collection/rkey"
              aria-label="Post URI to hide"
              className="flex-1 bg-neutral-900 border border-neutral-800 rounded px-3 py-2 text-neutral-200 placeholder-neutral-500 focus:outline-none focus:border-neutral-600"
            />
            <Button disabled={hide.isPending} onClick={onHide}>
              hide
            </Button>
          </div>
        </div>
      </div>
    </>
  );
}
