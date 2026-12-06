import { useState } from "react";
import { CommunityConflictError } from "@atbbs/core";
import { useLoaderData, useNavigate } from "react-router-dom";
import { useAuth } from "../../auth/auth";
import { usePageTitle } from "../../../app/browser/usePageTitle";
import { bbsUrl } from "../../../app/router/urls";
import CommunityEditor, {
  type CommunityDraft,
} from "../components/CommunityEditor";
import type { SysopBBSLoaderData } from "../../../app/router/loaders/account";
import { invalidateCommunityReads } from "../../../features/community/cache";

export default function EditCommunityPage() {
  const data = useLoaderData() as SysopBBSLoaderData;
  return <EditCommunity key={data.bbs.identity.did} {...data} />;
}

function EditCommunity({ user, bbs }: SysopBBSLoaderData) {
  const { writer } = useAuth();
  const navigate = useNavigate();

  // Keep the base revision paired with the draft across loader revalidation.
  const [base] = useState(() => bbs.revision);
  const initialDraft: CommunityDraft = {
    name: bbs.site.name,
    description: bbs.site.description,
    intro: bbs.site.intro,
    boards: bbs.site.boards.map((board) => ({
      slug: board.slug,
      name: board.name,
      description: board.description,
    })),
  };

  usePageTitle("Edit community — atbbs");

  async function save(draft: CommunityDraft) {
    if (!writer) throw new Error("Not signed in");
    if (!base) throw new CommunityConflictError();
    await writer.updateCommunity(draft, base);
    await invalidateCommunityReads(user);
    navigate(bbsUrl(user.handle));
  }

  return (
    <>
      <h1 className="text-lg text-neutral-200 mb-1">Edit community</h1>
      <p className="text-neutral-400 mb-6">Update your community.</p>
      <CommunityEditor
        initialDraft={initialDraft}
        persisted
        submitLabel="save"
        failureMessage="Could not update community."
        onSave={save}
      />
    </>
  );
}
