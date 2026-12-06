import { useState } from "react";
import { useParams } from "react-router-dom";
import {
  useQuery,
  useMutation,
  useIsMutating,
  useQueryClient,
} from "@tanstack/react-query";
import { MessageSquare } from "lucide-react";
import { useAuth } from "../../auth/auth";
import { usePageTitle } from "../../../app/browser/usePageTitle";
import { myThreadsQuery } from "../../../features/dashboard/queries";
import { profileQuery } from "../../../features/profile/queries";
import ProfileView from "../components/ProfileView";
import ProfileEditor from "../components/ProfileEditor";
import RecentThreads from "../../dashboard/components/RecentThreads";
import QueryState from "../../../ui/QueryState";
import type { Profile } from "@atbbs/core/profile";

export default function ProfilePage() {
  const { handle } = useParams();
  const query = useQuery(profileQuery(handle!));
  usePageTitle(`${query.data?.name ?? handle} — atbbs`);

  return (
    <QueryState query={query} label="profile">
      {query.data === null && <p>Profile not found.</p>}
      {query.data && (
        <LoadedProfile
          key={JSON.stringify([handle, query.data.did])}
          handle={handle!}
          profile={query.data}
          canEdit={!query.isError}
        />
      )}
    </QueryState>
  );
}

function LoadedProfile({
  handle,
  profile,
  canEdit,
}: {
  handle: string;
  profile: Profile;
  canEdit: boolean;
}) {
  const { user, writer } = useAuth();
  const ownsProfile = user?.did === profile.did && writer !== null;
  const editorKey = JSON.stringify([handle, profile.did]);
  const mutationKey = ["saveProfile", profile.did];
  const saving = useIsMutating({ mutationKey }) > 0;
  const [editing, setEditing] = useState(false);
  const queryClient = useQueryClient();
  const threads = useQuery(myThreadsQuery(profile.pdsUrl, profile.did));

  const saveProfileMutation = useMutation({
    mutationKey,
    mutationFn: async (input: {
      name?: string;
      pronouns?: string;
      bio?: string;
    }) => {
      if (!ownsProfile || !writer || !canEdit)
        throw new Error("Profile editing is unavailable");
      await writer.saveProfile(input);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries(profileQuery(handle));
      setEditing(false);
    },
  });

  if (ownsProfile && editing) {
    return (
      <ProfileEditor
        draftKey={editorKey}
        initialName={profile.name ?? ""}
        initialPronouns={profile.pronouns ?? ""}
        initialBio={profile.bio ?? ""}
        canSave={canEdit && !saving}
        onSave={(name, pronouns, bio) =>
          saveProfileMutation.mutateAsync({ name, pronouns, bio })
        }
        onCancel={() => setEditing(false)}
      />
    );
  }

  return (
    <>
      <ProfileView
        handle={handle}
        profile={profile}
        isOwner={ownsProfile}
        onEdit={
          ownsProfile && canEdit && !saving ? () => setEditing(true) : undefined
        }
      />
      <div className="mt-8">
        <p className="text-xs text-neutral-400 uppercase tracking-wide mb-3 inline-flex items-center gap-1.5">
          <MessageSquare size={12} /> Recent Threads
        </p>
        <QueryState query={threads} label="recent threads">
          {threads.data && <RecentThreads threads={threads.data.slice(0, 5)} />}
        </QueryState>
      </div>
    </>
  );
}
