import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useAuth, type AuthUser } from "../../auth/auth";
import { usePageTitle } from "../../../app/browser/usePageTitle";
import {
  discoveryQuery,
  homeSysopQuery,
  pinsQuery,
} from "../../../features/community/queries";
import {
  activityQuery,
  myThreadsQuery,
} from "../../../features/dashboard/queries";
import { invalidateCommunityReads } from "../../../features/community/cache";
import CommunityPicker from "../../community/components/CommunityPicker";
import { bbsToSuggestion } from "../../community/data/suggestions";
import PinnedCommunities from "../../community/components/PinnedCommunities";
import RecentThreads from "../components/RecentThreads";
import ActivityFeed from "../components/ActivityFeed";
import CommunitySettings from "../../community/components/CommunitySettings";
import QueryState from "../../../ui/QueryState";

type Tab = "inbox" | "threads" | "pinned" | "bbs";

const TAB_STYLE_ACTIVE =
  "py-2 border-b-2 text-neutral-200 border-neutral-200 whitespace-nowrap";
const TAB_STYLE_INACTIVE =
  "py-2 border-b-2 text-neutral-400 hover:text-neutral-300 border-transparent whitespace-nowrap";

interface DashboardPageProps {
  user: AuthUser;
}

export default function DashboardPage({ user }: DashboardPageProps) {
  const { writer } = useAuth();
  const [tab, setTab] = useState<Tab>("inbox");
  usePageTitle("atbbs");

  const sysop = useQuery(homeSysopQuery(user.did));
  const pins = useQuery(pinsQuery(user.pdsUrl, user.did));
  const discovery = useQuery(discoveryQuery());
  const pinnedDids = new Set(pins.data?.map((pin) => pin.did));
  const suggestions = [
    ...(pins.data ?? []).map(bbsToSuggestion),
    ...(discovery.data?.items ?? [])
      .filter((bbs) => !pinnedDids.has(bbs.did))
      .slice(0, 5)
      .map(bbsToSuggestion),
  ];

  const deleteBBSMutation = useMutation({
    mutationFn: async () => {
      if (!writer) throw new Error("Not signed in");
      await writer.deleteCommunity();
    },
    onSuccess: () => invalidateCommunityReads(user),
  });

  function handleDeleteBBS() {
    if (deleteBBSMutation.isPending) return;
    if (
      !confirm(
        "Are you sure? This will delete your site record, all board records, and all news records. Threads and replies from users will remain in their repos.",
      )
    )
      return;
    deleteBBSMutation.mutate();
  }

  const tabs: { key: Tab; label: string }[] = [
    { key: "inbox", label: "Activity" },
    { key: "threads", label: "Threads" },
    { key: "pinned", label: "Pins" },
    { key: "bbs", label: "Community" },
  ];

  return (
    <>
      <div className="border-b border-neutral-800 mb-6 pb-4">
        <CommunityPicker
          discovered={discovery.data?.items}
          suggestions={suggestions}
        />
        <QueryState query={discovery} label="community suggestions">
          {discovery.data?.isPartial && (
            <p role="status">Some community suggestions could not be loaded.</p>
          )}
        </QueryState>
      </div>

      <div
        role="group"
        aria-label="Dashboard views"
        className="flex gap-4 border-b border-neutral-800 mb-6 overflow-x-auto"
      >
        {tabs.map((tabDef) => (
          <button
            key={tabDef.key}
            type="button"
            aria-pressed={tab === tabDef.key}
            onClick={() => setTab(tabDef.key)}
            className={
              tab === tabDef.key ? TAB_STYLE_ACTIVE : TAB_STYLE_INACTIVE
            }
          >
            {tabDef.label}
          </button>
        ))}
      </div>

      {tab === "inbox" && (
        <>
          <p className="text-neutral-400 text-xs mb-4">
            Recent replies from other users.
          </p>
          <ActivityTab user={user} />
        </>
      )}

      {tab === "threads" && (
        <>
          <p className="text-neutral-400 text-xs mb-4">
            Threads you've posted across all communities.
          </p>
          <ThreadsTab user={user} />
        </>
      )}

      {tab === "pinned" && (
        <>
          <p className="text-neutral-400 text-xs mb-4">
            Communities you've pinned for quick access.
          </p>
          <QueryState query={pins} label="pins">
            {pins.data && <PinnedCommunities pins={pins.data} />}
          </QueryState>
        </>
      )}

      {tab === "bbs" && (
        <>
          <p className="text-neutral-400 text-xs mb-4">
            Manage your community.
          </p>
          <QueryState query={sysop} label="community settings">
            {sysop.data && (
              <CommunitySettings
                hasBBS={sysop.data.hasBBS}
                userHandle={user.handle}
                userDid={user.did}
                bbsName={sysop.data.bbsName}
                onDelete={handleDeleteBBS}
                isDeleting={deleteBBSMutation.isPending}
              />
            )}
          </QueryState>
          {deleteBBSMutation.isError && (
            <p role="alert">
              Could not delete your community. {deleteBBSMutation.error.message}
            </p>
          )}
        </>
      )}
    </>
  );
}

function ActivityTab({ user }: DashboardPageProps) {
  const activity = useQuery(activityQuery(user.pdsUrl, user.did));
  return (
    <QueryState query={activity} label="activity">
      {activity.data?.isPartial && (
        <p role="status">Some activity could not be loaded.</p>
      )}
      {activity.data &&
        (!activity.data.isPartial || activity.data.items.length > 0) && (
          <ActivityFeed items={activity.data.items} />
        )}
    </QueryState>
  );
}

function ThreadsTab({ user }: DashboardPageProps) {
  const threads = useQuery(myThreadsQuery(user.pdsUrl, user.did));
  return (
    <QueryState query={threads} label="your threads">
      {threads.data && <RecentThreads threads={threads.data} />}
    </QueryState>
  );
}
