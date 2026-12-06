import { useMutation } from "@tanstack/react-query";
import { useAuth } from "../auth/auth";
import { resolveIdentity } from "@atbbs/core/identity";
import { alertOnError } from "../../app/browser/alerts";
import { invalidateModerationReads } from "../../features/community/cache";

async function removeModerationRecords(
  rkeys: string[],
  remove: (rkey: string) => Promise<void>,
) {
  const results = await Promise.allSettled(rkeys.map(remove));
  const failure = results.find((result) => result.status === "rejected");
  if (failure) throw failure.reason;
}

// Shared ban/unban/hide/unhide mutations
// `ban` accepts either a DID or a handle
export function useModerationMutations() {
  const { user, writer } = useAuth();

  const ban = useMutation({
    mutationFn: async (identifier: string) => {
      if (!writer) throw new Error("Not signed in");
      const did = identifier.startsWith("did:")
        ? identifier
        : (await resolveIdentity(identifier)).did;
      await writer.banActor(did);
    },
    onSettled: () => user && invalidateModerationReads(user.did),
    onError: alertOnError("ban"),
  });

  const unban = useMutation({
    mutationFn: async (rkeys: string[]) => {
      if (!writer) throw new Error("Not signed in");
      await removeModerationRecords(rkeys, (rkey) => writer.unbanActor(rkey));
    },
    onSettled: () => user && invalidateModerationReads(user.did),
    onError: alertOnError("unban"),
  });

  const hide = useMutation({
    mutationFn: async (uri: string) => {
      if (!writer) throw new Error("Not signed in");
      await writer.hidePost(uri);
    },
    onSettled: () => user && invalidateModerationReads(user.did),
    onError: alertOnError("hide"),
  });

  const unhide = useMutation({
    mutationFn: async (rkeys: string[]) => {
      if (!writer) throw new Error("Not signed in");
      await removeModerationRecords(rkeys, (rkey) => writer.unhidePost(rkey));
    },
    onSettled: () => user && invalidateModerationReads(user.did),
    onError: alertOnError("unhide"),
  });

  return { ban, unban, hide, unhide };
}
